import { z } from 'zod';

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
});

export type Config = z.infer<typeof schema>;

export function loadConfig(overrides: Partial<Record<keyof Config, string>> = {}): Config {
  const config = schema.parse({ ...process.env, ...overrides });
  if (config.NODE_ENV === 'production') {
    if (config.SANDBOX) throw new Error('SANDBOX must be false in production');
    if (config.JWT_SECRET.startsWith('dev-')) throw new Error('Set a real JWT_SECRET in production');
  }
  return config;
}
