import type { Config } from '../config.ts';
import { Paystack } from './paystack.ts';
import { ReloadlyBills } from './reloadly.ts';
import { sandboxProviders } from './sandbox.ts';
import type { Providers } from './types.ts';

interface Log {
  info: (msg: string) => void;
  warn: (obj: unknown, msg: string) => void;
}

/**
 * Picks real providers where credentials are set. In sandbox mode anything
 * without credentials uses the built-in fakes; live mode refuses to start.
 */
export function buildProviders(config: Config, log: Log): Providers {
  const providers = sandboxProviders((msg) => log.info(msg));
  const missing: string[] = [];

  if (config.PAYSTACK_SECRET_KEY) {
    const paystack = new Paystack({
      secretKey: config.PAYSTACK_SECRET_KEY,
      webhookSecret: config.PAYSTACK_WEBHOOK_SECRET,
      preferredBank: config.PAYSTACK_PREFERRED_BANK ?? (config.SANDBOX ? 'test-bank' : 'wema-bank'),
      emailDomain: config.PAYSTACK_CUSTOMER_EMAIL_DOMAIN,
      log,
    });
    providers.payments = paystack;
    providers.kyc = paystack;
    providers.paystack = paystack;
  } else missing.push('Paystack (PAYSTACK_SECRET_KEY)');

  if (config.RELOADLY_CLIENT_ID && config.RELOADLY_CLIENT_SECRET) {
    providers.bills = new ReloadlyBills({
      clientId: config.RELOADLY_CLIENT_ID,
      clientSecret: config.RELOADLY_CLIENT_SECRET,
      live: !config.SANDBOX,
      log,
    });
  } else missing.push('Reloadly (RELOADLY_CLIENT_ID and RELOADLY_CLIENT_SECRET)');

  if (!config.SANDBOX) {
    missing.push('an SMS provider for sign-in codes (none is built yet)');
    throw new Error(`Live mode needs real providers. Missing: ${missing.join('; ')}`);
  }
  return providers;
}
