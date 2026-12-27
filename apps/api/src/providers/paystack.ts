/**
 * Paystack: BVN checks and, when PAYSTACK_DEPOSITS is on, account numbers and deposits.
 * Docs: https://paystack.com/docs
 *
 * BVN checks are asynchronous. Paystack accepts the request and later sends
 * customeridentification.success or .failed (see routes/webhooks.ts).
 * Withdrawals are not connected to Paystack, so `canPayOut` is false.
 */
import { z } from 'zod';
import { hmacSha512, safeEqualHex } from '../lib/crypto.ts';
import { ProviderError, requestJson, type FetchFn, type JsonRequest } from './http.ts';
import type { Bank, KycProvider, PaymentsProvider } from './types.ts';

const BANKS_TTL_MS = 24 * 60 * 60 * 1000;
const SIGNATURE_TOLERANCE_SECONDS = 300;

const dedicatedAccount = z.object({
  id: z.number(),
  account_name: z.string(),
  account_number: z.string(),
  bank: z.object({ name: z.string() }),
});

const customerSchema = z.object({
  customer_code: z.string(),
  identified: z.boolean().nullish(),
  dedicated_account: dedicatedAccount.nullish().catch(null),
});

const transactionSchema = z.object({
  status: z.string(),
  reference: z.string(),
  amount: z.number().int().positive(),
  currency: z.string(),
  fees: z.number().int().nonnegative().nullish(),
});

export interface PaystackOptions {
  secretKey: string;
  /** Webhook signing secret (whsec_…). Without it the older secret-key signature is checked. */
  webhookSecret?: string;
  preferredBank: string;
  /** Domain for the per-customer address Paystack requires. */
  emailDomain: string;
  fetch?: FetchFn;
  log?: { warn: (obj: unknown, msg: string) => void };
}

export class Paystack implements PaymentsProvider, KycProvider {
  name = 'paystack';
  canReceive = true;
  canPayOut = false;
  requiresBankAccount = true;
  private banks?: { list: Bank[]; loadedAt: number };

  constructor(private opts: PaystackOptions) {}

  private async call<T extends z.ZodType>(schema: T, path: string, req: Omit<JsonRequest, 'headers'> = {}): Promise<z.infer<T>> {
    const raw = await requestJson(this.opts.fetch ?? fetch, this.name, `https://api.paystack.co${path}`, {
      ...req,
      headers: { authorization: `Bearer ${this.opts.secretKey}` },
    });
    return schema.parse((raw as { data?: unknown }).data);
  }

  // ── Banks ──

  async listBanks(): Promise<Bank[]> {
    if (this.banks && Date.now() - this.banks.loadedAt < BANKS_TTL_MS) return this.banks.list;
    const rows = await this.call(z.array(z.object({ code: z.string(), name: z.string() })), '/bank', { query: { currency: 'NGN', perPage: 100 } });
    const list = rows.map(({ code, name }) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
    this.banks = { list, loadedAt: Date.now() };
    return list;
  }

  async resolveAccount(bankCode: string, accountNumber: string) {
    try {
      const r = await this.call(z.object({ account_name: z.string() }), '/bank/resolve', {
        query: { account_number: accountNumber, bank_code: bankCode },
      });
      return { accountName: r.account_name };
    } catch (err) {
      if (err instanceof ProviderError && (err.httpStatus === 400 || err.httpStatus === 404 || err.httpStatus === 422)) return null;
      throw err;
    }
  }

  // ── KYC ──

  /** Creates the Paystack customer. Repeating it with the same user returns the same customer. */
  async ensureCustomer(input: { userId: string; firstName: string; lastName: string; phone: string }) {
    const c = await this.call(customerSchema, '/customer', {
      method: 'POST',
      body: {
        // One address per user. Ruwa emails are optional and not unique, and
        // Paystack would merge two users who share one.
        email: `${input.userId}@${this.opts.emailDomain}`,
        first_name: input.firstName,
        last_name: input.lastName,
        phone: input.phone,
      },
    });
    return { customerRef: c.customer_code };
  }

  async verifyBvn(input: {
    bvn: string;
    firstName: string;
    lastName: string;
    customerRef?: string;
    bankCode?: string;
    accountNumber?: string;
  }) {
    if (!input.customerRef || !input.bankCode || !input.accountNumber) throw new Error('Paystack BVN checks need a customer and a bank account');
    try {
      await requestJson(this.opts.fetch ?? fetch, this.name, `https://api.paystack.co/customer/${encodeURIComponent(input.customerRef)}/identification`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.opts.secretKey}` },
        body: {
          country: 'NG',
          type: 'bank_account',
          bvn: input.bvn,
          bank_code: input.bankCode,
          account_number: input.accountNumber,
          first_name: input.firstName,
          last_name: input.lastName,
        },
      });
    } catch (err) {
      if (!(err instanceof ProviderError)) throw err;
      this.opts.log?.warn({ err }, 'Paystack did not accept a BVN check');
      // Bad details are the customer's to fix. A key, permission or rate-limit problem is ours.
      if (err.httpStatus === 400 || err.httpStatus === 422) {
        return { result: 'mismatch' as const, providerRef: input.customerRef, reason: 'Check your BVN and bank account number and try again' };
      }
      if (err.definite) throw err;
    }
    return { result: 'pending' as const, providerRef: input.customerRef };
  }

  async isIdentified(customerRef: string) {
    return (await this.fetchCustomer(customerRef)).identified === true;
  }

  private fetchCustomer(customerRef: string) {
    return this.call(customerSchema, `/customer/${encodeURIComponent(customerRef)}`);
  }

  // ── Deposits ──

  async createVirtualAccount(input: { userId: string; firstName: string; lastName: string; phone: string; customerRef?: string }) {
    const customerRef = input.customerRef ?? (await this.ensureCustomer(input)).customerRef;
    // A repeat after a lost reply must not open a second account.
    const account =
      (await this.fetchCustomer(customerRef)).dedicated_account ??
      (await this.call(dedicatedAccount, '/dedicated_account', {
        method: 'POST',
        timeoutMs: 30_000,
        body: { customer: customerRef, preferred_bank: this.opts.preferredBank },
      }));
    return {
      bankName: account.bank.name,
      accountNumber: account.account_number,
      accountName: account.account_name,
      providerRef: String(account.id),
    };
  }

  /** Reads a payment back from Paystack, so a deposit is never credited on the webhook's word alone. */
  async verifyTransaction(reference: string) {
    const t = await this.call(transactionSchema, `/transaction/verify/${encodeURIComponent(reference)}`);
    return { successful: t.status === 'success', reference: t.reference, amount: BigInt(t.amount), fee: BigInt(t.fees ?? 0), currency: t.currency };
  }

  // ── Withdrawals (not connected) ──

  async initiatePayout(): Promise<never> {
    throw new Error('Withdrawals are not connected to Paystack');
  }

  async payoutStatus(): Promise<never> {
    throw new Error('Withdrawals are not connected to Paystack');
  }

  // ── Webhooks ──

  verifyWebhook(headers: Record<string, string | string[] | undefined>, raw: string, now = Date.now()): boolean {
    if (!this.opts.webhookSecret) {
      return safeEqualHex(String(headers['x-paystack-signature'] ?? ''), hmacSha512(this.opts.secretKey, raw));
    }
    // Paystack-Signature: t=<unix seconds>,v1=<key id>:<hex>[,v1=…]  (two v1 values while a secret is being rotated)
    const parts = String(headers['paystack-signature'] ?? '')
      .split(',')
      .map((p) => p.trim());
    const t = parts.find((p) => p.startsWith('t='))?.slice(2) ?? '';
    if (!/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > SIGNATURE_TOLERANCE_SECONDS) return false;
    const expected = hmacSha512(this.opts.webhookSecret, `${t}.${raw}`);
    return parts.filter((p) => p.startsWith('v1=')).some((p) => safeEqualHex(p.slice(p.indexOf(':') + 1), expected));
  }
}
