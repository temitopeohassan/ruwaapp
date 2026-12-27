import type { Config } from '../config.ts';
import { Paystack } from './paystack.ts';
import { ReloadlyBills } from './reloadly.ts';
import { sandboxProviders } from './sandbox.ts';
import { TwilioSms } from './twilio.ts';
import type { PaymentsProvider, Providers } from './types.ts';

interface Log {
  info: (msg: string) => void;
  warn: (obj: unknown, msg: string) => void;
}

const notConnected = async (): Promise<never> => {
  throw new Error('No payments partner is connected');
};

/** Stands in until a partner for deposits and withdrawals is chosen. Both stay off. */
export const noPayments: PaymentsProvider = {
  name: 'none',
  canReceive: false,
  canPayOut: false,
  listBanks: async () => [],
  resolveAccount: async () => null,
  createVirtualAccount: notConnected,
  initiatePayout: notConnected,
  payoutStatus: notConnected,
};

/**
 * Picks real providers where credentials are set. In sandbox mode anything
 * without credentials uses the built-in fakes; live mode refuses to start.
 */
export function buildProviders(config: Config, log: Log): Providers {
  const providers = sandboxProviders((msg) => log.info(msg));
  if (!config.SANDBOX) providers.payments = noPayments;
  const missing: string[] = [];

  if (config.PAYSTACK_SECRET_KEY) {
    const paystack = new Paystack({
      secretKey: config.PAYSTACK_SECRET_KEY,
      webhookSecret: config.PAYSTACK_WEBHOOK_SECRET,
      preferredBank: config.PAYSTACK_PREFERRED_BANK ?? (config.SANDBOX ? 'test-bank' : 'wema-bank'),
      emailDomain: config.PAYSTACK_CUSTOMER_EMAIL_DOMAIN,
      log,
    });
    if (config.PAYSTACK_DEPOSITS) providers.payments = paystack;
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

  if (config.TWILIO_ACCOUNT_SID && config.TWILIO_API_KEY_SID && config.TWILIO_API_KEY_SECRET && config.TWILIO_SENDER) {
    providers.sms = new TwilioSms({
      accountSid: config.TWILIO_ACCOUNT_SID,
      apiKeySid: config.TWILIO_API_KEY_SID,
      apiKeySecret: config.TWILIO_API_KEY_SECRET,
      sender: config.TWILIO_SENDER,
      log,
    });
  } else missing.push('Twilio for SMS codes (TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET and TWILIO_SENDER)');

  if (!config.SANDBOX && missing.length) {
    throw new Error(`Live mode needs real providers. Missing: ${missing.join('; ')}`);
  }
  return providers;
}
