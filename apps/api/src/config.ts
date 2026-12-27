import { z } from 'zod';

/** Treats an empty environment variable as unset. */
const optional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === '' ? undefined : v), s.optional());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().default('postgres://ruwa:ruwa@localhost:5432/ruwa'),
  JWT_SECRET: z.string().min(16).default('dev-only-secret-change-me-please'),
  WEBHOOK_SECRET: z.string().min(8).default('dev-webhook-secret'),
  /** Sandbox mode enables mock providers, a fixed OTP and the /v1/dev endpoints. Never on in production. */
  SANDBOX: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  OTP_DEV_CODE: z.string().default('123456'),
  CORS_ORIGINS: z.string().default('*'),
  COUNTRY: z.string().default('NG'),
  /** Paystack: BVN checks, and optionally account numbers and deposits. Test key in sandbox mode, live key otherwise. */
  PAYSTACK_SECRET_KEY: optional(z.string().regex(/^sk_(test|live)_/, 'must be a Paystack secret key (sk_test_… or sk_live_…)')),
  /** Paystack is used for BVN checks only unless this is true. */
  PAYSTACK_DEPOSITS: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  PAYSTACK_WEBHOOK_SECRET: optional(z.string().startsWith('whsec_')),
  PAYSTACK_PREFERRED_BANK: optional(z.string()),
  PAYSTACK_CUSTOMER_EMAIL_DOMAIN: z.string().default('customers.ruwa.app'),
  /** Reloadly: airtime, data, electricity and TV. Sandbox mode uses Reloadly's sandbox. */
  RELOADLY_CLIENT_ID: optional(z.string()),
  RELOADLY_CLIENT_SECRET: optional(z.string()),
  /** Twilio: sign-in codes by SMS. */
  TWILIO_ACCOUNT_SID: optional(z.string().regex(/^AC[0-9a-fA-F]{32}$/, 'must be a Twilio Account SID (AC…)')),
  TWILIO_API_KEY_SID: optional(z.string().regex(/^SK[0-9a-fA-F]{32}$/, 'must be a Twilio API key SID (SK…)')),
  TWILIO_API_KEY_SECRET: optional(z.string()),
  /** A registered sender name such as "Ruwa", a Twilio number, or a Messaging Service SID. */
  TWILIO_SENDER: optional(
    z.string().regex(/^(MG[0-9a-fA-F]{32}|\+\d{8,15}|(?=.*[A-Za-z])[A-Za-z0-9 ]{1,11})$/, 'must be a sender name of up to 11 letters and digits, a +number or a Messaging Service SID (MG…)'),
  ),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(overrides: Partial<Record<keyof Config, string>> = {}): Config {
  const config = schema.parse({ ...process.env, ...overrides });
  if (config.NODE_ENV === 'production') {
    if (config.SANDBOX) throw new Error('SANDBOX must be false in production');
    if (config.JWT_SECRET.startsWith('dev-')) throw new Error('Set a real JWT_SECRET in production');
  }
  const twilio = ['TWILIO_ACCOUNT_SID', 'TWILIO_API_KEY_SID', 'TWILIO_API_KEY_SECRET', 'TWILIO_SENDER'] as const;
  const unset = twilio.filter((k) => !config[k]);
  if (unset.length && unset.length < twilio.length) throw new Error(`Twilio is only partly set up. Missing: ${unset.join(', ')}`);
  // Sandbox mode has a fixed OTP and free test money, so it must never reach real funds.
  if (config.PAYSTACK_SECRET_KEY && config.PAYSTACK_SECRET_KEY.startsWith('sk_test_') !== config.SANDBOX) {
    throw new Error(config.SANDBOX ? 'Use a Paystack test key while SANDBOX is true' : 'Use a Paystack live key when SANDBOX is false');
  }
  return config;
}
