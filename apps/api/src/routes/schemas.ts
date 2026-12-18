import { z } from 'zod';

/** Amounts travel as integer minor units (kobo), as a string or a safe integer. */
export const amount = z
  .union([z.string().regex(/^\d{1,15}$/, 'must be whole kobo'), z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)])
  .transform((v) => BigInt(v))
  .refine((v) => v > 0n, 'must be greater than zero');

export const pin = z.string().regex(/^\d{4}$/, 'must be 4 digits');
export const phone = z.string().min(10).max(16);
export const uuid = z.uuid();
