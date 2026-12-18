import { badRequest } from './errors.ts';

/** Normalises Nigerian mobile numbers to E.164 (+234XXXXXXXXXX). */
export function normalizePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, '');
  let local: string | undefined;
  if (/^\+234\d{10}$/.test(digits)) local = digits.slice(4);
  else if (/^234\d{10}$/.test(digits)) local = digits.slice(3);
  else if (/^0\d{10}$/.test(digits)) local = digits.slice(1);
  else if (/^\d{10}$/.test(digits)) local = digits;
  if (!local || !/^[789]\d{9}$/.test(local)) throw badRequest('INVALID_PHONE', 'Enter a valid Nigerian mobile number');
  return `+234${local}`;
}

export const maskPhone = (e164: string) => `${e164.slice(0, 7)}****${e164.slice(-3)}`;
