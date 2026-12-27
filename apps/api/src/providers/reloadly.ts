/**
 * Bill payments through Reloadly: airtime and data (Airtime API), electricity
 * and TV (Utility Payments API). Docs: https://docs.reloadly.com
 *
 * Ruwa's Reloadly wallet must be in naira. Customers pay in naira and the ledger
 * settles in naira, so a dollar wallet would leave an exchange-rate gap.
 */
import { formatMinor } from '@ruwa/money';
import { z } from 'zod';
import { nairaToKobo, ProviderError, requestJson, type FetchFn } from './http.ts';
import type { BillCategory, BillProduct, Biller, BillsProvider, ProviderStatus } from './types.ts';

type Api = 'topups' | 'utilities';

const num = z.number().nullish();

const operatorSchema = z.object({
  operatorId: z.number(),
  name: z.string(),
  bundle: z.boolean().nullish(),
  data: z.boolean().nullish(),
  pin: z.boolean().nullish(),
  comboProduct: z.boolean().nullish(),
  denominationType: z.string(),
  minAmount: num,
  maxAmount: num,
  localDiscount: num,
  fixedAmounts: z.array(z.number()).nullish(),
  // Documented as a list, but also seen as a map of amount to description.
  fixedAmountsDescriptions: z.union([z.array(z.string()), z.record(z.string(), z.string())]).nullish(),
});

const billerSchema = z.object({
  id: z.number(),
  name: z.string(),
  type: z.string(),
  denominationType: z.string().nullish(),
  localAmountSupported: z.boolean().nullish(),
  localTransactionCurrencyCode: z.string().nullish(),
  minLocalTransactionAmount: num,
  maxLocalTransactionAmount: num,
  localDiscountPercentage: num,
  localFixedAmounts: z.array(z.object({ id: z.number(), amount: z.number(), description: z.string().nullish() })).nullish(),
  requiresInvoice: z.boolean().nullish(),
});

const topupSchema = z.object({
  transactionId: z.number(),
  status: z.string(),
  customIdentifier: z.string().nullish(),
  requestedAmount: num,
  requestedAmountCurrencyCode: z.string().nullish(),
  discount: num,
  fee: num,
});

const utilityTxSchema = z.object({
  message: z.string().nullish(),
  transaction: z.object({
    id: z.number(),
    status: z.string(),
    referenceId: z.string().nullish(),
    balanceInfo: z.object({ cost: num, currencyCode: z.string().nullish() }).nullish(),
    billDetails: z.object({ pinDetails: z.object({ token: z.string().nullish() }).nullish() }).nullish(),
  }),
});

/** Reloadly lists come back either as a bare array or as a page with `content`. */
const listOf = <T extends z.ZodType>(item: T) =>
  z.union([z.array(item), z.object({ content: z.array(item) }).transform((p) => p.content)]);

function toStatus(status: string): ProviderStatus {
  if (status === 'SUCCESSFUL') return 'successful';
  if (status === 'FAILED' || status === 'REFUNDED') return 'failed';
  return 'pending';
}

const UTILITY_CATEGORIES: Record<string, { category: BillCategory; label: string }> = {
  ELECTRICITY_BILL_PAYMENT: { category: 'electricity', label: 'Meter number' },
  TV_BILL_PAYMENT: { category: 'tv', label: 'Smartcard number' },
};

const DECLINED = 'The biller could not complete this payment';
const CATALOGUE_TTL_MS = 60 * 60 * 1000;

const bps = (percent: number | null | undefined) => Math.round((percent ?? 0) * 100);

/** Builds the price limits and options shared by airtime operators and utility billers. */
function pricing(fixed: boolean, products: (BillProduct & { amount: string })[], min?: number | null, max?: number | null) {
  if (fixed) {
    if (!products.length) return null;
    const sorted = products.map((p) => BigInt(p.amount)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return { products, minAmount: sorted[0]!.toString(), maxAmount: sorted[sorted.length - 1]!.toString() };
  }
  if (!min || !max) return null;
  return { products: [], minAmount: nairaToKobo(min).toString(), maxAmount: nairaToKobo(max).toString() };
}

export interface ReloadlyOptions {
  clientId: string;
  clientSecret: string;
  live: boolean;
  fetch?: FetchFn;
  log?: { warn: (obj: unknown, msg: string) => void };
}

export class ReloadlyBills implements BillsProvider {
  name = 'reloadly';
  private tokens = new Map<Api, { value: string; expiresAt: number }>();
  private catalogue?: { billers: Biller[]; loadedAt: number };
  private loading?: Promise<Biller[]>;

  constructor(private opts: ReloadlyOptions) {}

  private baseUrl(api: Api) {
    return `https://${api}${this.opts.live ? '' : '-sandbox'}.reloadly.com`;
  }

  private async token(api: Api): Promise<string> {
    const cached = this.tokens.get(api);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    let raw: unknown;
    try {
      raw = await requestJson(this.opts.fetch ?? fetch, this.name, 'https://auth.reloadly.com/oauth/token', {
        method: 'POST',
        body: {
          client_id: this.opts.clientId,
          client_secret: this.opts.clientSecret,
          grant_type: 'client_credentials',
          audience: this.baseUrl(api),
        },
      });
    } catch (err) {
      // Without a token the real request is never sent, so its outcome is certain.
      throw new ProviderError(this.name, (err as ProviderError).httpStatus ?? null, true, `could not sign in: ${(err as Error).message}`);
    }
    const t = z.object({ access_token: z.string(), expires_in: z.number() }).parse(raw);
    this.tokens.set(api, { value: t.access_token, expiresAt: Date.now() + (t.expires_in - 300) * 1000 });
    return t.access_token;
  }

  private async call(
    api: Api,
    path: string,
    opts: { method?: 'GET' | 'POST'; query?: Record<string, string | number | boolean>; body?: unknown; timeoutMs?: number } = {},
  ): Promise<unknown> {
    const send = async () =>
      requestJson(this.opts.fetch ?? fetch, this.name, `${this.baseUrl(api)}${path}`, {
        ...opts,
        headers: { authorization: `Bearer ${await this.token(api)}`, accept: `application/com.reloadly.${api}-v1+json` },
      });
    try {
      return await send();
    } catch (err) {
      // A rejected token means the request was not processed, so one retry is safe.
      if (!(err instanceof ProviderError) || err.httpStatus !== 401 || !this.tokens.has(api)) throw err;
      this.tokens.delete(api);
      return send();
    }
  }

  async listBillers(): Promise<Biller[]> {
    if (this.catalogue && Date.now() - this.catalogue.loadedAt < CATALOGUE_TTL_MS) return this.catalogue.billers;
    this.loading ??= this.loadCatalogue().finally(() => (this.loading = undefined));
    try {
      return await this.loading;
    } catch (err) {
      if (!this.catalogue) throw err;
      this.opts.log?.warn({ err }, 'could not refresh Reloadly billers; using the last list');
      return this.catalogue.billers;
    }
  }

  private async loadCatalogue(): Promise<Biller[]> {
    const balance = z.object({ currencyCode: z.string() }).parse(await this.call('topups', '/accounts/balance'));
    if (balance.currencyCode !== 'NGN') {
      throw new Error(`The Reloadly wallet must be in NGN, but this account uses ${balance.currencyCode}`);
    }
    const [operators, utilities] = await Promise.all([
      this.call('topups', '/operators/countries/NG', { query: { includeData: true, includeBundles: true, includePin: false } }),
      this.call('utilities', '/billers', { query: { countryISOCode: 'NG', size: 200 } }),
    ]);
    const billers = [
      ...listOf(operatorSchema).parse(operators).flatMap((o) => this.fromOperator(o)),
      ...listOf(billerSchema).parse(utilities).flatMap((b) => this.fromUtility(b)),
    ];
    this.catalogue = { billers, loadedAt: Date.now() };
    return billers;
  }

  private fromOperator(o: z.infer<typeof operatorSchema>): Biller[] {
    if (o.pin || o.comboProduct) return [];
    const category: BillCategory = o.data || o.bundle ? 'data' : 'airtime';
    const described = o.fixedAmountsDescriptions;
    const products = (o.fixedAmounts ?? []).map((amount, i) => {
      const kobo = nairaToKobo(amount).toString();
      const text = Array.isArray(described)
        ? described[i]
        : Object.entries(described ?? {}).find(([key]) => Number(key) === amount)?.[1];
      return { id: `amount-${kobo}`, name: text || formatMinor(kobo), amount: kobo };
    });
    const price = pricing(o.denominationType === 'FIXED', products, o.minAmount, o.maxAmount);
    if (!price) return [];
    const shortName = o.name.replace(/\bNigeria\b/i, '').replace(/\s+/g, ' ').trim();
    const suffix = category === 'airtime' ? 'Airtime' : 'Data';
    return [
      {
        id: `${category}-${o.operatorId}`,
        category,
        name: new RegExp(suffix, 'i').test(shortName) ? shortName : `${shortName} ${suffix}`,
        shortName,
        customerIdLabel: 'Phone number',
        requiresValidation: false,
        commissionBps: bps(o.localDiscount),
        ...price,
      },
    ];
  }

  private fromUtility(b: z.infer<typeof billerSchema>): Biller[] {
    const kind = UTILITY_CATEGORIES[b.type];
    // Billers that need an invoice number are left out: the app does not collect one.
    if (!kind || b.requiresInvoice || !b.localAmountSupported || b.localTransactionCurrencyCode !== 'NGN') return [];
    const products = (b.localFixedAmounts ?? []).map((f) => {
      const kobo = nairaToKobo(f.amount).toString();
      return { id: `plan-${f.id}`, name: f.description || formatMinor(kobo), amount: kobo };
    });
    const price = pricing(b.denominationType === 'FIXED', products, b.minLocalTransactionAmount, b.maxLocalTransactionAmount);
    if (!price) return [];
    return [
      {
        id: `${kind.category}-${b.id}`,
        category: kind.category,
        name: b.name,
        shortName: b.name,
        customerIdLabel: kind.label,
        // Reloadly has no lookup for the name on a meter or smartcard.
        requiresValidation: false,
        commissionBps: bps(b.localDiscountPercentage),
        ...price,
      },
    ];
  }

  async validateCustomer() {
    return null;
  }

  async pay(input: { reference: string; billerId: string; productId?: string; customerId: string; amount: bigint }) {
    const [category, id] = input.billerId.split('-');
    const naira = Number(input.amount) / 100;
    try {
      if (category === 'airtime' || category === 'data') {
        const raw = await this.call('topups', '/topups', {
          method: 'POST',
          timeoutMs: 60_000,
          body: {
            operatorId: id,
            amount: String(naira),
            useLocalAmount: false,
            customIdentifier: input.reference,
            recipientPhone: { countryCode: 'NG', number: input.customerId.replace(/^0/, '234') },
          },
        });
        const t = topupSchema.parse(raw);
        return { ...this.topupResult(t), providerRef: String(t.transactionId) };
      }
      const raw = await this.call('utilities', '/pay', {
        method: 'POST',
        timeoutMs: 60_000,
        body: {
          subscriberAccountNumber: input.customerId,
          amount: naira,
          ...(input.productId ? { amountId: Number(input.productId.replace('plan-', '')) } : {}),
          billerId: Number(id),
          useLocalAmount: true,
          referenceId: input.reference,
        },
      });
      const p = z.object({ id: z.number(), status: z.string() }).parse(raw);
      const status = toStatus(p.status);
      // The meter token and final cost only come with the transaction lookup, so
      // a payment that is already successful is still confirmed that way.
      return { status: status === 'failed' ? status : ('pending' as const), providerRef: String(p.id), reason: status === 'failed' ? DECLINED : undefined };
    } catch (err) {
      if (!(err instanceof ProviderError) || !err.definite) throw err;
      this.opts.log?.warn({ err, reference: input.reference }, 'Reloadly rejected a payment');
      return { status: 'failed' as const, providerRef: input.reference, reason: DECLINED };
    }
  }

  async paymentStatus(reference: string, billerId = '') {
    if (/^(airtime|data)-/.test(billerId)) {
      const raw = await this.call('topups', '/topups/reports/transactions', { query: { customIdentifier: reference } });
      const t = listOf(topupSchema).parse(raw).find((x) => x.customIdentifier === reference);
      return t ? this.topupResult(t) : { status: 'pending' as const, notFound: true };
    }
    const raw = await this.call('utilities', '/transactions', { query: { referenceId: reference } });
    const found = listOf(utilityTxSchema).parse(raw).find((x) => x.transaction.referenceId === reference)?.transaction;
    if (!found) return { status: 'pending' as const, notFound: true };
    const status = toStatus(found.status);
    const { cost, currencyCode } = found.balanceInfo ?? {};
    return {
      status,
      token: found.billDetails?.pinDetails?.token ?? undefined,
      cost: status === 'successful' && cost && currencyCode === 'NGN' ? nairaToKobo(cost) : undefined,
      reason: status === 'failed' ? DECLINED : undefined,
    };
  }

  private topupResult(t: z.infer<typeof topupSchema>) {
    const status = toStatus(t.status);
    const cost =
      status === 'successful' && t.requestedAmount && t.requestedAmountCurrencyCode === 'NGN'
        ? nairaToKobo(t.requestedAmount - (t.discount ?? 0) + (t.fee ?? 0))
        : undefined;
    return { status, cost, reason: status === 'failed' ? DECLINED : undefined };
  }
}
