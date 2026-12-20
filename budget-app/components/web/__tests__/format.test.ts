import { dateParts, formatDay, formatMoney, formatRelativeDay, formatRound, initials } from '../format';

describe('formatMoney', () => {
  it('writes dollars and cents with thousands separators', () => {
    expect(formatMoney(1240.5)).toBe('$1,240.50');
    expect(formatMoney(0)).toBe('$0.00');
  });

  it('puts the minus sign before the dollar sign', () => {
    expect(formatMoney(-84.2)).toBe('\u2212$84.20');
  });

  it('marks money in with a plus only when asked', () => {
    expect(formatMoney(3200, { sign: true })).toBe('+$3,200.00');
    expect(formatMoney(-12.5, { sign: true })).toBe('\u2212$12.50');
    expect(formatMoney(0, { sign: true })).toBe('$0.00');
  });

  it('never shows a signed zero for an amount that rounds to nothing', () => {
    expect(formatMoney(-0.001)).toBe('$0.00');
    expect(formatMoney(-0.4, { cents: false })).toBe('$0');
  });

  it('can drop the cents', () => {
    expect(formatMoney(4210.49, { cents: false })).toBe('$4,210');
    expect(formatMoney(-930, { cents: false })).toBe('\u2212$930');
  });
});

describe('formatDay', () => {
  const now = new Date(2026, 11, 5);

  it('leaves the year off for this year', () => {
    expect(formatDay(new Date(2026, 11, 5, 12).toISOString(), now)).toBe('Dec 5');
  });

  it('adds the year for another year', () => {
    expect(formatDay(new Date(2025, 0, 9, 12).toISOString(), now)).toBe('Jan 9, 2025');
  });

  it('is empty for a missing or bad date', () => {
    expect(formatDay(undefined, now)).toBe('');
    expect(formatDay('nope', now)).toBe('');
  });
});

describe('estimates', () => {
  it('prefixes an expected amount with a tilde', () => {
    expect(formatRound(186, { estimate: true })).toBe('~$186');
    expect(formatMoney(-12.5, { estimate: true })).toBe('~−$12.50');
  });
});

describe('formatRelativeDay', () => {
  const now = new Date(2026, 11, 20, 15, 0);

  it('names today and yesterday, then gives the date', () => {
    expect(formatRelativeDay('2026-12-20', now)).toBe('Today');
    expect(formatRelativeDay('2026-12-19', now)).toBe('Yesterday');
    expect(formatRelativeDay('2026-12-17', now)).toBe('Dec 17');
    expect(formatRelativeDay('2025-12-17', now)).toBe('Dec 17, 2025');
  });

  it('reads a midnight-UTC date as that calendar day', () => {
    expect(formatRelativeDay('2026-12-20T00:00:00Z', now)).toBe('Today');
  });

  it('is empty for a missing or bad date', () => {
    expect(formatRelativeDay(null, now)).toBe('');
    expect(formatRelativeDay('nope', now)).toBe('');
  });
});

describe('dateParts and initials', () => {
  it('splits a date for a date tile', () => {
    expect(dateParts('2026-12-22')).toEqual({ month: 'Dec', day: '22' });
    expect(dateParts(undefined)).toBeNull();
  });

  it('takes up to two initials', () => {
    expect(initials('Sam Rivera')).toBe('SR');
    expect(initials('riley')).toBe('R');
    expect(initials('')).toBe('?');
  });
});
