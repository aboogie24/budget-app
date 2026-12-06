import { goBackOr } from '../navigation';

const makeRouter = (canGoBack: boolean) => ({
  canGoBack: jest.fn(() => canGoBack),
  back: jest.fn(),
  replace: jest.fn(),
});

describe('goBackOr', () => {
  it('goes back when there is history', () => {
    const router = makeRouter(true);
    goBackOr(router, '/transaction/list');
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('replaces with the fallback when the screen was opened directly', () => {
    const router = makeRouter(false);
    goBackOr(router, '/transaction/list');
    expect(router.back).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/transaction/list');
  });
});
