/**
 * Money helpers. All amounts are integers in the currency's minor unit
 * (kobo for NGN, cents for USD) and carried as bigint so they never lose
 * precision. Floats are never used for money.
 */
export type Currency = 'NGN' | 'USD';

export const CURRENCIES: Record<Currency, { symbol: string; minorUnits: number; name: string }> = {
  NGN: { symbol: '₦', minorUnits: 2, name: 'Nigerian naira' },
  USD: { symbol: '$', minorUnits: 2, name: 'US dollar' },
};

export function isCurrency(value: string): value is Currency {
  return value === 'NGN' || value === 'USD';
}

/** Parses a user-entered major amount such as "1,250.50" into minor units. */
export function parseMajor(input: string, currency: Currency = 'NGN'): bigint {
  const cleaned = input.replace(/[,\s₦$]/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) throw new Error(`Invalid amount: ${input}`);
  const digits = CURRENCIES[currency].minorUnits;
  const [whole = '0', frac = ''] = cleaned.split('.');
  if (frac.length > digits) throw new Error(`Too many decimal places: ${input}`);
  return BigInt(whole) * 10n ** BigInt(digits) + BigInt(frac.padEnd(digits, '0') || '0');
}

/** Formats minor units for display, e.g. 125050n -> "₦1,250.50". */
export function formatMinor(minor: bigint | number | string, currency: Currency = 'NGN'): string {
  const value = BigInt(minor);
  const { symbol, minorUnits } = CURRENCIES[currency];
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const base = 10n ** BigInt(minorUnits);
  const whole = (abs / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = (abs % base).toString().padStart(minorUnits, '0');
  return `${negative ? '-' : ''}${symbol}${whole}.${frac}`;
}

/** Percentage fee in basis points, rounded half-up to the nearest minor unit, clamped to [min, max]. */
export function feeFromBps(amount: bigint, bps: number, min = 0n, max?: bigint): bigint {
  let fee = (amount * BigInt(bps) + 5000n) / 10000n;
  if (fee < min) fee = min;
  if (max !== undefined && fee > max) fee = max;
  return fee;
}
