import React from 'react';
import CoupleFlowDashboard from '@/components/dashboard/CoupleFlowDashboard';
import WebOverview from '@/components/web/WebOverview';
import { useIsWideWeb } from '@/utils/webLayout';

/** Home: the ledger overview in a wide browser window, the app's dashboard everywhere else. */
export default function DashboardScreen() {
  return useIsWideWeb() ? <WebOverview /> : <CoupleFlowDashboard />;
}
