import { resolvePaperScheme } from '../paperScheme';

describe('resolvePaperScheme', () => {
  it('uses the saved choice over the system setting', () => {
    expect(resolvePaperScheme('dark', false)).toBe('dark');
    expect(resolvePaperScheme('light', true)).toBe('light');
  });

  it('follows the system setting when nothing valid is saved', () => {
    expect(resolvePaperScheme(null, true)).toBe('dark');
    expect(resolvePaperScheme(undefined, false)).toBe('light');
    expect(resolvePaperScheme('sepia', true)).toBe('dark');
  });
});
