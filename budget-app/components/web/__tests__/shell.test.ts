jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@/utils/api', () => ({ fetchAccountBalances: jest.fn(async () => []) }));

import { hasWebPage, showsSidebar } from '../WebShell';

describe('showsSidebar', () => {
  it('is off for signed-out and first-run pages, and for the root', () => {
    for (const p of ['/', '/intro', '/login', '/register', '/onboarding', '/onboarding/step', '/household-setup', '/welcome', '', null, undefined]) {
      expect(showsSidebar(p)).toBe(false);
    }
  });

  it('is on for every signed-in page', () => {
    for (const p of ['/dashboard', '/transaction/list', '/transaction/abc', '/budget', '/bills', '/settings', '/add-transaction']) {
      expect(showsSidebar(p)).toBe(true);
    }
  });
});

describe('hasWebPage', () => {
  it('is true only for pages with a wide layout of their own', () => {
    for (const p of ['/dashboard', '/transaction/list', '/budget', '/accounts', '/bills', '/goals']) expect(hasWebPage(p)).toBe(true);
    for (const p of ['/transaction/abc', '/budget/add-budget', '/settings', '/calendar', '/ai-chat', '/add-transaction', null]) {
      expect(hasWebPage(p)).toBe(false);
    }
  });
});
