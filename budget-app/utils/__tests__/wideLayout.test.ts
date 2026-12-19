import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  SPLIT_DEFAULT, SPLIT_MAX, SPLIT_MIN, WIDE_PHONE_MIN_WIDTH,
  clampSplit, isWidePhone, loadSplit, saveSplit, settleSplit, splitAfterDrag, usesSideStripNav,
} from '../wideLayout';

describe('isWidePhone', () => {
  it('is false on every ordinary iPhone width, and on a closed folding phone', () => {
    for (const width of [320, 375, 393, 430, 440, WIDE_PHONE_MIN_WIDTH - 1]) {
      expect(isWidePhone('ios', width)).toBe(false);
    }
  });

  it('is true from the wide width up: an unfolded phone, an iPad', () => {
    for (const width of [WIDE_PHONE_MIN_WIDTH, 820, 1198, 1314]) {
      expect(isWidePhone('ios', width)).toBe(true);
    }
  });

  it('leaves the browser to its own wide layout', () => {
    expect(isWidePhone('web', 1440)).toBe(false);
  });
});

describe('usesSideStripNav', () => {
  it('is true on a wide screen that keeps a strip beside it', () => {
    expect(usesSideStripNav('ios', 1314, 116)).toBe(true);
  });

  it('keeps the bottom bar on a wide screen with no strip, such as an iPad', () => {
    expect(usesSideStripNav('ios', 1024, 0)).toBe(false);
  });

  it('keeps the bottom bar on a narrow screen, whatever its insets', () => {
    expect(usesSideStripNav('ios', 440, 116)).toBe(false);
  });

  it('keeps the bottom bar in a browser', () => {
    expect(usesSideStripNav('web', 1440, 116)).toBe(false);
  });
});

describe('clampSplit', () => {
  it('keeps a share inside the limits', () => {
    expect(clampSplit(0.5)).toBe(0.5);
    expect(clampSplit(0)).toBe(SPLIT_MIN);
    expect(clampSplit(1)).toBe(SPLIT_MAX);
  });

  it('falls back to the middle for a value that is not a number', () => {
    expect(clampSplit(NaN)).toBe(SPLIT_DEFAULT);
    expect(clampSplit(Infinity)).toBe(SPLIT_DEFAULT);
  });
});

describe('splitAfterDrag', () => {
  it('moves the divider by the share of the row the finger travelled', () => {
    expect(splitAfterDrag(0.5, 100, 1000)).toBeCloseTo(0.6);
    expect(splitAfterDrag(0.5, -100, 1000)).toBeCloseTo(0.4);
  });

  it('stops at the limits however far the finger goes', () => {
    expect(splitAfterDrag(0.5, 900, 1000)).toBe(SPLIT_MAX);
    expect(splitAfterDrag(0.5, -900, 1000)).toBe(SPLIT_MIN);
  });

  it('stays put before the row has been measured', () => {
    expect(splitAfterDrag(0.4, 50, 0)).toBe(0.4);
  });
});

describe('settleSplit', () => {
  it('rests on the middle when left close to it', () => {
    expect(settleSplit(0.51)).toBe(SPLIT_DEFAULT);
    expect(settleSplit(0.485)).toBe(SPLIT_DEFAULT);
  });

  it('stays where it was put otherwise', () => {
    expect(settleSplit(0.6)).toBe(0.6);
    expect(settleSplit(0.9)).toBe(SPLIT_MAX);
  });
});

describe('remembering the divider', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('starts in the middle when nothing was saved', async () => {
    expect(await loadSplit('dashboard')).toBe(SPLIT_DEFAULT);
  });

  it('gives back what was saved, per screen', async () => {
    await saveSplit('dashboard', 0.4);
    expect(await loadSplit('dashboard')).toBe(0.4);
    expect(await loadSplit('other')).toBe(SPLIT_DEFAULT);
  });

  it('never gives back a share outside the limits, whatever is in storage', async () => {
    await AsyncStorage.setItem('splitPanes:dashboard', '0.99');
    expect(await loadSplit('dashboard')).toBe(SPLIT_MAX);
    await AsyncStorage.setItem('splitPanes:dashboard', 'not a number');
    expect(await loadSplit('dashboard')).toBe(SPLIT_DEFAULT);
  });
});
