/**
 * Sandbox providers with predictable behaviour, used in development, tests,
 * the demo build of the app and until partner sandbox credentials arrive.
 *
 * Magic values
 *  - Bank account ending in 13: payout fails.  Ending in 99: payout stays pending
 *    until the worker polls it, then succeeds.  "0000000000": cannot be resolved.
 *  - Meter / smartcard "0000000000": cannot be validated.  Customer id ending in 13: payment fails.
 *  - BVN starting 000: mismatch.  Starting 111: manual review.  Anything else: match.
 */
import { createHash } from 'node:crypto';
import type { Bank, Biller, BillsProvider, KycProvider, PaymentsProvider, Providers, SmsProvider } from './types.ts';

const BANKS: Bank[] = [
  { code: '044', name: 'Access Bank' },
  { code: '023', name: 'Citibank Nigeria' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '214', name: 'First City Monument Bank' },
  { code: '058', name: 'Guaranty Trust Bank' },
  { code: '030', name: 'Heritage Bank' },
  { code: '082', name: 'Keystone Bank' },
  { code: '50211', name: 'Kuda Microfinance Bank' },
  { code: '999992', name: 'OPay' },
  { code: '999991', name: 'PalmPay' },
  { code: '076', name: 'Polaris Bank' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa' },
  { code: '215', name: 'Unity Bank' },
  { code: '035', name: 'Wema Bank' },
  { code: '057', name: 'Zenith Bank' },
];

const NAMES = [
  'Adaeze Okafor',
  'Babatunde Adeyemi',
  'Chiamaka Eze',
  'Emeka Nwosu',
  'Fatima Bello',
  'Ibrahim Musa',
  'Kemi Adebayo',
  'Ngozi Obi',
  'Oluwaseun Afolabi',
  'Yusuf Abdullahi',
];

const hashInt = (s: string) => parseInt(createHash('sha256').update(s).digest('hex').slice(0, 8), 16);

const naira = (n: number) => String(n * 100);

const BILLERS: Biller[] = [
  ...(['MTN', 'Airtel', 'Glo', '9mobile'] as const).map<Biller>((name) => ({
    id: `airtime-${name.toLowerCase()}`,
    category: 'airtime',
    name: `${name} Airtime`,
    shortName: name,
    customerIdLabel: 'Phone number',
    requiresValidation: false,
    minAmount: naira(50),
    maxAmount: naira(50000),
    commissionBps: 250,
    products: [],
  })),
  ...(['MTN', 'Airtel', 'Glo', '9mobile'] as const).map<Biller>((name) => ({
    id: `data-${name.toLowerCase()}`,
    category: 'data',
    name: `${name} Data`,
    shortName: name,
    customerIdLabel: 'Phone number',
    requiresValidation: false,
    minAmount: naira(100),
    maxAmount: naira(50000),
    commissionBps: 300,
    products: [
      { id: '1gb-1d', name: '1GB · 1 day', amount: naira(350) },
      { id: '2gb-7d', name: '2GB · 7 days', amount: naira(1000) },
      { id: '6gb-30d', name: '6GB · 30 days', amount: naira(3000) },
      { id: '20gb-30d', name: '20GB · 30 days', amount: naira(7500) },
      { id: '75gb-30d', name: '75GB · 30 days', amount: naira(20000) },
    ],
  })),
  ...[
    ['ikedc', 'Ikeja Electric', 'IKEDC'],
    ['ekedc', 'Eko Electricity', 'EKEDC'],
    ['aedc', 'Abuja Electricity', 'AEDC'],
    ['phed', 'Port Harcourt Electricity', 'PHED'],
  ].map<Biller>(([id, name, short]) => ({
    id: `electricity-${id}`,
    category: 'electricity',
    name: name!,
    shortName: short!,
    customerIdLabel: 'Meter number',
    requiresValidation: true,
    minAmount: naira(1000),
    maxAmount: naira(500000),
    commissionBps: 100,
    products: [
      { id: 'prepaid', name: 'Prepaid', amount: null },
      { id: 'postpaid', name: 'Postpaid', amount: null },
    ],
  })),
  {
    id: 'tv-dstv',
    category: 'tv',
    name: 'DStv',
    shortName: 'DStv',
    customerIdLabel: 'Smartcard number',
    requiresValidation: true,
    minAmount: naira(1000),
    maxAmount: naira(100000),
    commissionBps: 150,
    products: [
      { id: 'padi', name: 'DStv Padi', amount: naira(4400) },
      { id: 'yanga', name: 'DStv Yanga', amount: naira(6000) },
      { id: 'confam', name: 'DStv Confam', amount: naira(11000) },
      { id: 'compact', name: 'DStv Compact', amount: naira(19000) },
      { id: 'premium', name: 'DStv Premium', amount: naira(44500) },
    ],
  },
  {
    id: 'tv-gotv',
    category: 'tv',
    name: 'GOtv',
    shortName: 'GOtv',
    customerIdLabel: 'IUC number',
    requiresValidation: true,
    minAmount: naira(1000),
    maxAmount: naira(50000),
    commissionBps: 150,
    products: [
      { id: 'smallie', name: 'GOtv Smallie', amount: naira(1900) },
      { id: 'jinja', name: 'GOtv Jinja', amount: naira(3900) },
      { id: 'jolli', name: 'GOtv Jolli', amount: naira(5800) },
      { id: 'max', name: 'GOtv Max', amount: naira(8500) },
    ],
  },
  {
    id: 'tv-startimes',
    category: 'tv',
    name: 'StarTimes',
    shortName: 'StarTimes',
    customerIdLabel: 'Smartcard number',
    requiresValidation: true,
    minAmount: naira(1000),
    maxAmount: naira(50000),
    commissionBps: 150,
    products: [
      { id: 'nova', name: 'Nova', amount: naira(1900) },
      { id: 'basic', name: 'Basic', amount: naira(3700) },
      { id: 'classic', name: 'Classic', amount: naira(5500) },
    ],
  },
];

export class SandboxPayments implements PaymentsProvider {
  name = 'sandbox-payments';
  canReceive = true;
  canPayOut = true;
  private payouts = new Map<string, { status: 'pending' | 'successful' | 'failed'; polls: number }>();

  async listBanks() {
    return BANKS;
  }

  async createVirtualAccount(input: { userId: string; firstName: string; lastName: string }) {
    const n = String(hashInt(input.userId)).padStart(10, '0').slice(-9);
    return {
      bankName: 'Ruwa Partner MFB (Sandbox)',
      accountNumber: `9${n}`,
      accountName: `Ruwa / ${input.firstName} ${input.lastName}`,
      providerRef: `va_${input.userId.slice(0, 8)}`,
    };
  }

  async resolveAccount(bankCode: string, accountNumber: string) {
    if (!/^\d{10}$/.test(accountNumber) || accountNumber === '0000000000') return null;
    if (!BANKS.some((b) => b.code === bankCode)) return null;
    return { accountName: NAMES[hashInt(bankCode + accountNumber) % NAMES.length]!.toUpperCase() };
  }

  async initiatePayout(input: { reference: string; accountNumber: string }) {
    const existing = this.payouts.get(input.reference);
    if (existing) return { status: existing.status, providerRef: `po_${input.reference}` };
    const status = input.accountNumber.endsWith('13')
      ? 'failed'
      : input.accountNumber.endsWith('99')
        ? 'pending'
        : 'successful';
    this.payouts.set(input.reference, { status, polls: 0 });
    return {
      status,
      providerRef: `po_${input.reference}`,
      reason: status === 'failed' ? 'Beneficiary bank unavailable' : undefined,
    } as const;
  }

  async payoutStatus(reference: string) {
    const p = this.payouts.get(reference);
    // Unknown to this process (e.g. after a restart): the sandbox treats it as settled.
    if (!p) return { status: 'successful' as const };
    if (p.status === 'pending' && ++p.polls >= 1) p.status = 'successful';
    return { status: p.status };
  }
}

export class SandboxBills implements BillsProvider {
  name = 'sandbox-bills';
  private payments = new Map<string, { status: 'successful' | 'failed'; token?: string }>();

  async listBillers() {
    return BILLERS;
  }

  async validateCustomer(billerId: string, customerId: string) {
    if (!/^\d{10,13}$/.test(customerId) || customerId === '0000000000') return null;
    const name = NAMES[hashInt(billerId + customerId) % NAMES.length]!.toUpperCase();
    return billerId.startsWith('electricity')
      ? { customerName: name, address: `${(hashInt(customerId) % 90) + 1} Admiralty Way, Lekki, Lagos` }
      : { customerName: name };
  }

  async pay(input: { reference: string; billerId: string; customerId: string }) {
    const existing = this.payments.get(input.reference);
    if (existing) return { ...existing, providerRef: `bp_${input.reference}` };
    const failed = input.customerId.endsWith('13');
    const token = input.billerId.startsWith('electricity') && !failed
      ? Array.from({ length: 5 }, (_, i) => String(hashInt(input.reference + i) % 10000).padStart(4, '0')).join('-')
      : undefined;
    const result = { status: failed ? ('failed' as const) : ('successful' as const), token };
    this.payments.set(input.reference, result);
    return { ...result, providerRef: `bp_${input.reference}`, reason: failed ? 'Biller declined the payment' : undefined };
  }

  async paymentStatus(reference: string) {
    return this.payments.get(reference) ?? { status: 'successful' as const };
  }
}

export class SandboxKyc implements KycProvider {
  name = 'sandbox-kyc';
  async verifyBvn(input: { bvn: string }) {
    const providerRef = `kyc_${input.bvn.slice(-4)}_${Date.now()}`;
    if (input.bvn.startsWith('000')) return { result: 'mismatch' as const, providerRef, reason: 'Details do not match BVN record' };
    if (input.bvn.startsWith('111')) return { result: 'review' as const, providerRef, reason: 'Name partially matches' };
    return { result: 'match' as const, providerRef };
  }
}

export class LogSms implements SmsProvider {
  delivers = false;
  constructor(private log: (msg: string) => void = () => undefined) {}
  async sendOtp(phone: string, code: string) {
    this.log(`[sandbox sms] OTP for ${phone}: ${code}`);
  }
}

export function sandboxProviders(log?: (msg: string) => void): Providers {
  return { payments: new SandboxPayments(), bills: new SandboxBills(), kyc: new SandboxKyc(), sms: new LogSms(log) };
}
