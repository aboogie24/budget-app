import { needsReview } from '../reviewQueue';
import { parsePlanDate, analysisRows } from '../planText';
import { bankLinkErrorMessage } from '../bankLinkError';

describe('needsReview', () => {
  it('leaves out an entry typed in by hand', () => {
    expect(needsReview({ user_verified: false })).toBe(false);
    expect(needsReview({ user_verified: false, match_confidence: null })).toBe(false);
    expect(needsReview({ user_verified: false, match_confidence: '' })).toBe(false);
  });
  it('includes a guessed category until it is confirmed', () => {
    expect(needsReview({ user_verified: false, match_confidence: 'low' })).toBe(true);
    expect(needsReview({ user_verified: false, match_confidence: 'ai' })).toBe(true);
    expect(needsReview({ user_verified: true, match_confidence: 'low' })).toBe(false);
  });
  it('leaves out an exact match', () => {
    expect(needsReview({ user_verified: false, match_confidence: 'exact' })).toBe(false);
  });
});

describe('parsePlanDate', () => {
  it('keeps a calendar date on its own day', () => {
    const d = parsePlanDate('2026-12-19')!;
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 19]);
  });
  it('treats midnight UTC as a calendar date', () => {
    expect(parsePlanDate('2026-12-19T00:00:00Z')!.getDate()).toBe(19);
  });
  it('returns null for nothing or nonsense', () => {
    expect(parsePlanDate('')).toBeNull();
    expect(parsePlanDate(null)).toBeNull();
    expect(parsePlanDate('soon')).toBeNull();
  });
});

describe('analysisRows', () => {
  it('shows nothing for an empty analysis', () => {
    expect(analysisRows('{}')).toEqual([]);
    expect(analysisRows({})).toEqual([]);
    expect(analysisRows('')).toEqual([]);
    expect(analysisRows(null)).toEqual([]);
    expect(analysisRows('{"notes": {}, "tips": []}')).toEqual([]);
  });
  it('reads JSON sent as text', () => {
    expect(analysisRows('{"summary": "On track"}')).toEqual([{ key: 'summary', value: 'On track' }]);
  });
  it('keeps plain text as it is', () => {
    expect(analysisRows('Looks fine')).toEqual([{ key: '', value: 'Looks fine' }]);
  });
});

describe('bankLinkErrorMessage', () => {
  it('blames the connection only when the server was never reached', () => {
    expect(bankLinkErrorMessage(new TypeError('Network request failed'))).toMatch(/connection/);
    expect(bankLinkErrorMessage({ status: 500 })).not.toMatch(/connection/);
    expect(bankLinkErrorMessage({ status: 403 })).toMatch(/plan/);
  });
});
