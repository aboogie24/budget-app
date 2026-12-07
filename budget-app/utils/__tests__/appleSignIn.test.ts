import { Platform } from 'react-native';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));
jest.mock('expo-apple-authentication', () => ({
  __esModule: true,
  isAvailableAsync: jest.fn(async () => true),
  signInAsync: jest.fn(),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));

const mockExtra: Record<string, string> = jest.requireMock('expo-constants').default.expoConfig.extra;
const mockNative: { signInAsync: jest.Mock } = jest.requireMock('expo-apple-authentication');

import {
  APPLE_CANCELED,
  appleSignInSupported,
  isAppleSignInAvailable,
  joinName,
  signInWithApple,
} from '../appleSignIn';

const realOS = Platform.OS;
function setOS(os: string) {
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });
}

afterEach(() => {
  setOS(realOS);
  delete mockExtra.APPLE_WEB_CLIENT_ID;
  delete (globalThis as any).AppleID;
  jest.clearAllMocks();
});

describe('appleSignInSupported', () => {
  it('is on for iOS and off for Android', () => {
    setOS('ios');
    expect(appleSignInSupported()).toBe(true);
    setOS('android');
    expect(appleSignInSupported()).toBe(false);
  });

  it('is off on web until a Services ID is configured', async () => {
    setOS('web');
    expect(appleSignInSupported()).toBe(false);
    expect(await isAppleSignInAvailable()).toBe(false);
    mockExtra.APPLE_WEB_CLIENT_ID = '  com.example.coupleflow.web ';
    expect(appleSignInSupported()).toBe(true);
    expect(await isAppleSignInAvailable()).toBe(true);
  });
});

describe('joinName', () => {
  it('skips missing parts', () => {
    expect(joinName('Sam', null, 'Rivera')).toBe('Sam Rivera');
    expect(joinName(undefined, '')).toBe('');
  });
});

describe('signInWithApple on iOS', () => {
  it('maps the native credential', async () => {
    setOS('ios');
    mockNative.signInAsync.mockResolvedValueOnce({
      identityToken: 'made-up-token',
      email: null,
      fullName: { givenName: 'Sam', familyName: 'Rivera' },
    });
    await expect(signInWithApple()).resolves.toEqual({
      identityToken: 'made-up-token',
      email: '',
      fullName: 'Sam Rivera',
    });
  });
});

describe('signInWithApple on web', () => {
  function fakeApple(signIn: jest.Mock) {
    const init = jest.fn();
    (globalThis as any).AppleID = { auth: { init, signIn } };
    (globalThis as any).window = { location: { origin: 'https://app.example.com' } };
    return init;
  }

  beforeEach(() => {
    setOS('web');
    mockExtra.APPLE_WEB_CLIENT_ID = 'com.example.coupleflow.web';
  });

  it('opens the popup with the Services ID and maps the result', async () => {
    const init = fakeApple(
      jest.fn(async () => ({
        authorization: { id_token: 'made-up-web-token' },
        user: { email: 'sam@example.com', name: { firstName: 'Sam', lastName: 'Rivera' } },
      })),
    );
    await expect(signInWithApple()).resolves.toEqual({
      identityToken: 'made-up-web-token',
      email: 'sam@example.com',
      fullName: 'Sam Rivera',
    });
    expect(init).toHaveBeenCalledWith({
      clientId: 'com.example.coupleflow.web',
      scope: 'name email',
      redirectURI: 'https://app.example.com',
      usePopup: true,
    });
    expect(mockNative.signInAsync).not.toHaveBeenCalled();
  });

  it('reports a closed popup as a cancel', async () => {
    fakeApple(jest.fn(async () => Promise.reject({ error: 'popup_closed_by_user' })));
    await expect(signInWithApple()).rejects.toMatchObject({ code: APPLE_CANCELED });
  });

  it('fails without a token and without a Services ID', async () => {
    fakeApple(jest.fn(async () => ({ authorization: {} })));
    await expect(signInWithApple()).rejects.toThrow('no identity token');
    delete mockExtra.APPLE_WEB_CLIENT_ID;
    await expect(signInWithApple()).rejects.toThrow('not set up');
  });
});
