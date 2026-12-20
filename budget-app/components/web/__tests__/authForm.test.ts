import { passwordStrength, registerErrors } from '../authForm';

// Made-up values only: none of these is a real account or password.
describe('registerErrors', () => {
  it('accepts a complete form', () => {
    expect(registerErrors({ fullName: 'Sam Example', email: 'sam@example.com', password: 'made-up-value-1' })).toEqual({});
  });

  it('names each empty field', () => {
    expect(Object.keys(registerErrors({ fullName: ' ', email: '', password: '' })).sort()).toEqual(['email', 'fullName', 'password']);
  });

  it('rejects a malformed email and a short password', () => {
    const errors = registerErrors({ fullName: 'Sam', email: 'sam@example', password: 'short' });
    expect(errors.email).toBe('That does not look like an email address.');
    expect(errors.password).toBe('Use at least 8 characters.');
    expect(errors.fullName).toBeUndefined();
  });
});

describe('passwordStrength', () => {
  it('is level 0 with a hint while empty', () => {
    expect(passwordStrength('').level).toBe(0);
  });

  it('calls anything under 8 characters too short, whatever it contains', () => {
    expect(passwordStrength('aB3$')).toMatchObject({ level: 1, label: 'Too short' });
  });

  it('rises with length and variety', () => {
    expect(passwordStrength('abcdefgh').label).toBe('Weak');
    expect(passwordStrength('abcdefg1').label).toBe('Fair');
    expect(passwordStrength('abcdefghijk1').label).toBe('Good');
    expect(passwordStrength('Abcdefghijk1!').label).toBe('Strong');
  });
});
