import React from 'react';
import CoupleFlowDashboard from '@/components/dashboard/CoupleFlowDashboard';
import WebOverview from '@/components/web/WebOverview';
import { isWeb } from '@/utils/webLayout';

/** Home: the web Overview in a browser at any width, the app's dashboard on iPhone and Android. */
export default function DashboardScreen() {
  return isWeb ? <WebOverview /> : <CoupleFlowDashboard />;
}
