// components/DismissKeyboard.tsx
import React from 'react';
import { Keyboard, Platform, TouchableWithoutFeedback } from 'react-native';

/**
 * Tap outside a field to close the on-screen keyboard (phone apps only).
 *
 * In a browser there is no keyboard to close, and the wrapper gets in the
 * way: it makes the whole screen one focusable press target whose click
 * handler blurs the field that was just clicked, which stops typing in
 * Safari. So on web the children are rendered as they are.
 */
export default function DismissKeyboard({ children }: { children: React.ReactElement }) {
  if (Platform.OS === 'web') return children;
  return (
    <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
      {children}
    </TouchableWithoutFeedback>
  );
}
