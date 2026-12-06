import { formatDay, formatMoney } from '../format';

describe('formatMoney', () => {
  it('writes dollars and cents with thousands separators', () => {
    expect(formatMoney(1240.5)).toBe('$1,240.50');
    expect(formatMoney(0)).toBe('$0.00');
  });

  it('puts the minus sign before the dollar sign', () => {
    expect(formatMoney(-84.2)).toBe('-$84.20');
  });

  it('marks money in with a plus only when asked', () => {
    expect(formatMoney(3200, { sign: true })).toBe('+$3,200.00');
    expect(formatMoney(-12.5, { sign: true })).toBe('-$12.50');
    expect(formatMoney(0, { sign: true })).toBe('$0.00');
  });

  it('never shows a signed zero for an amount that rounds to nothing', () => {
    expect(formatMoney(-0.001)).toBe('$0.00');
    expect(formatMoney(-0.4, { cents: false })).toBe('$0');
  });

  it('can drop the cents', () => {
    expect(formatMoney(4210.49, { cents: false })).toBe('$4,210');
    expect(formatMoney(-930, { cents: false })).toBe('-$930');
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
