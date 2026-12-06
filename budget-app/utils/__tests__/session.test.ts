jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { removeItem: jest.fn(async () => undefined) },
}));

function loadFor(os: 'web' | 'ios') {
  jest.resetModules();
  jest.doMock('react-native', () => ({ Platform: { OS: os } }));
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('../session') as typeof import('../session');
}

describe('sessionToStore', () => {
  const user = { id: 'u1', email: 'a@example.test' };

  it('keeps the token on a phone, where it is the sign-in', () => {
    const { sessionToStore } = loadFor('ios');
    expect(sessionToStore(user, 'tok')).toEqual({ ...user, token: 'tok' });
  });

  it('never stores a token in a browser', () => {
    const { sessionToStore } = loadFor('web');
    expect(sessionToStore(user, 'tok')).toEqual(user);
    // Not even one that arrived inside the user record.
    expect(sessionToStore({ ...user, token: 'old' }, 'tok')).toEqual(user);
    expect(JSON.stringify(sessionToStore({ ...user, token: 'old' }, 'tok'))).not.toContain('tok');
  });

  it('stores no token field when there is none', () => {
    const { sessionToStore } = loadFor('ios');
    expect(sessionToStore(user, undefined)).toEqual(user);
    expect(sessionToStore(user, null)).toEqual(user);
  });
});

describe('signOut', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.clearAllMocks();
  });

  it('in a browser asks the API to drop its cookie, then forgets the user', async () => {
    const { signOut } = loadFor('web');
    const fetchMock = jest.fn(async () => ({ ok: true }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const storage = require('@react-native-async-storage/async-storage').default;

    await signOut('https://api.example.test');

    expect(fetchMock).toHaveBeenCalledWith('https://api.example.test/user/logout', {
      method: 'POST',
      credentials: 'include',
    });
    expect(storage.removeItem).toHaveBeenCalledWith('budgetAppSession');
  });

  it('still forgets the user when the API cannot be reached', async () => {
    const { signOut } = loadFor('web');
    globalThis.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const storage = require('@react-native-async-storage/async-storage').default;

    await expect(signOut('https://api.example.test')).resolves.toBeUndefined();
    expect(storage.removeItem).toHaveBeenCalledWith('budgetAppSession');
  });

  it('on a phone makes no network call', async () => {
    const { signOut } = loadFor('ios');
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const storage = require('@react-native-async-storage/async-storage').default;

    await signOut('https://api.example.test');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(storage.removeItem).toHaveBeenCalledWith('budgetAppSession');
  });
});
