// app/more.tsx
//
// "More": the last tab of the phone-width web layout. The iPhone and Android apps have no such
// page (their tab bar has Settings instead), so there it goes to Settings.
import React from 'react';
import { Platform } from 'react-native';
import { Redirect } from 'expo-router';
import WebMore from '@/components/web/WebMore';

export default function MoreScreen() {
  if (Platform.OS !== 'web') return <Redirect href="/(tabs)/settings" />;
  return <WebMore />;
}
