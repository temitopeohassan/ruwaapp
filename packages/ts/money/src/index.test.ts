import { describe, expect, it } from 'vitest';
import { feeFromBps, formatMinor, parseMajor } from './index.ts';

describe('money', () => {
  it('parses major amounts into kobo', () => {
    expect(parseMajor('1,250.50')).toBe(125050n);
    expect(parseMajor('₦100')).toBe(10000n);
    expect(parseMajor('0.5')).toBe(50n);
    expect(() => parseMajor('1.234')).toThrow();
    expect(() => parseMajor('abc')).toThrow();
  });
  it('formats kobo for display', () => {
    expect(formatMinor(125050n)).toBe('₦1,250.50');
    expect(formatMinor(-5n)).toBe('-₦0.05');
    expect(formatMinor(100000000n, 'USD')).toBe('$1,000,000.00');
  });
  it('computes clamped fees', () => {
    expect(feeFromBps(1000000n, 50)).toBe(5000n);
    expect(feeFromBps(1000n, 50, 1000n)).toBe(1000n);
    expect(feeFromBps(100000000n, 50, 0n, 10000n)).toBe(10000n);
  });
});
