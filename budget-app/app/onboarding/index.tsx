import React from 'react';
import { isWeb } from '@/utils/webLayout';
import WebOnboarding from '@/components/web/WebOnboarding';
import OnboardingWizard from './CoupleFlowWizard';

// A browser gets the web setup page at every width; the phone keeps its wizard. Both run
// on the same steps and handlers (useOnboardingWizard).
export default function OnboardingRoute() {
  return isWeb ? <WebOnboarding /> : <OnboardingWizard />;
}
