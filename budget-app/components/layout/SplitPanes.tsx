// components/layout/SplitPanes.tsx
//
// Two panes side by side with a divider the person can drag with a finger to give one side more
// room. Used on a wide screen (an unfolded iPhone Duo, an iPad); see utils/wideLayout.ts.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityActionEvent, GestureResponderEvent, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { colors, radius, themed } from '@/utils/design-system';
import { lightHaptic } from '@/utils/haptics';
import {
  SPLIT_DEFAULT, SPLIT_MAX, SPLIT_MIN, SPLIT_STEP,
  clampSplit, loadSplit, saveSplit, settleSplit, splitAfterDrag,
} from '@/utils/wideLayout';

/** Wide enough to land a finger on; the visible line inside it is much thinner. */
const HANDLE_WIDTH = 28;
const DOUBLE_TAP_MS = 300;

type Props = {
  /** Names this split, so the position is remembered per screen. */
  name: string;
  left: React.ReactNode;
  right: React.ReactNode;
};

export function SplitPanes({ name, left, right }: Props) {
  const [ratio, setRatio] = useState(SPLIT_DEFAULT);
  const [dragging, setDragging] = useState(false);
  const [rowWidth, setRowWidth] = useState(0);

  // Where the drag began: the left pane's share and the finger's x. Only touched inside the handlers.
  const dragStart = useRef({ ratio: SPLIT_DEFAULT, x: 0 });
  const lastTapAt = useRef(0);

  useEffect(() => {
    let live = true;
    loadSplit(name).then((saved) => {
      if (live) setRatio(saved);
    });
    return () => {
      live = false;
    };
  }, [name]);

  const commit = (next: number) => {
    const settled = settleSplit(next);
    setRatio(settled);
    saveSplit(name, settled);
  };

  const dragged = (e: GestureResponderEvent) => e.nativeEvent.pageX - dragStart.current.x;

  const onGrant = (e: GestureResponderEvent) => {
    dragStart.current = { ratio, x: e.nativeEvent.pageX };
    setDragging(true);
  };

  const onMove = (e: GestureResponderEvent) => {
    setRatio(splitAfterDrag(dragStart.current.ratio, dragged(e), rowWidth));
  };

  const onRelease = (e: GestureResponderEvent) => {
    setDragging(false);
    const dx = dragged(e);
    if (Math.abs(dx) > 4) {
      commit(splitAfterDrag(dragStart.current.ratio, dx, rowWidth));
      return;
    }
    // Two taps in a row put the divider back in the middle.
    const now = Date.now();
    if (now - lastTapAt.current < DOUBLE_TAP_MS) {
      lastTapAt.current = 0;
      lightHaptic();
      commit(SPLIT_DEFAULT);
    } else {
      lastTapAt.current = now;
    }
  };

  const onTerminate = () => {
    setDragging(false);
    commit(ratio);
  };

  const onRowLayout = (e: LayoutChangeEvent) => setRowWidth(e.nativeEvent.layout.width);

  const onAccessibilityAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'increment') commit(clampSplit(ratio + SPLIT_STEP));
    if (e.nativeEvent.actionName === 'decrement') commit(clampSplit(ratio - SPLIT_STEP));
    if (e.nativeEvent.actionName === 'activate') commit(SPLIT_DEFAULT);
  };

  const leftPercent = Math.round(ratio * 100);

  return (
    <View style={styles.row} onLayout={onRowLayout}>
      <View style={{ flex: ratio, minWidth: 0 }}>{left}</View>

      <View
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        // Keep the drag even when the finger strays over a scrolling pane.
        onResponderTerminationRequest={() => false}
        onResponderGrant={onGrant}
        onResponderMove={onMove}
        onResponderRelease={onRelease}
        onResponderTerminate={onTerminate}
        style={styles.handle}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Pane divider"
        accessibilityHint="Drag left or right to resize the two panes. Double tap to centre."
        accessibilityValue={{
          min: Math.round(SPLIT_MIN * 100),
          max: Math.round(SPLIT_MAX * 100),
          now: leftPercent,
          text: `Left pane ${leftPercent} percent`,
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
        onAccessibilityAction={onAccessibilityAction}
        testID="split-panes-handle"
      >
        <View style={[styles.line, dragging && styles.lineActive]} />
        <View style={[styles.grip, dragging && styles.gripActive]} />
      </View>

      <View style={{ flex: 1 - ratio, minWidth: 0 }}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  handle: {
    width: HANDLE_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderGlass,
  },
  lineActive: {
    width: 2,
    backgroundColor: themed('#c084fc'),
  },
  grip: {
    width: 5,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: themed('#94a3b8'),
  },
  gripActive: {
    height: 64,
    backgroundColor: themed('#c084fc'),
  },
});
