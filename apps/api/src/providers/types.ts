/**
 * Provider interfaces. Real partners (payments, bills, KYC, SMS) plug in here.
 * ./sandbox.ts has fakes; ./paystack.ts, ./reloadly.ts and ./twilio.ts are real; ./index.ts picks.
 *
 * Every payments and bills provider must accept our own reference, reject
 * duplicates of it, and let us look up status by it.
 */
import type { Paystack } from './paystack.ts';

export type ProviderStatus = 'pending' | 'successful' | 'failed';

export interface Bank {
  code: string;
  name: string;
}

export interface PaymentsProvider {
  name: string;
  /** Whether this provider can open account numbers that receive deposits. */
  canReceive: boolean;
  /** Whether this provider can send withdrawals to bank accounts. */
  canPayOut: boolean;
  listBanks(): Promise<Bank[]>;
  createVirtualAccount(input: {
    userId: string;
    firstName: string;
    lastName: string;
    phone: string;
    /** The user's customer record at the KYC provider, if there is one. */
    customerRef?: string;
  }): Promise<{
    bankName: string;
    accountNumber: string;
    accountName: string;
    providerRef: string;
  }>;
  resolveAccount(bankCode: string, accountNumber: string): Promise<{ accountName: string } | null>;
  initiatePayout(input: {
    reference: string;
    amount: bigint;
    bankCode: string;
    accountNumber: string;
    accountName: string;
    narration: string;
  }): Promise<{ status: ProviderStatus; providerRef: string; reason?: string }>;
  payoutStatus(reference: string): Promise<{ status: ProviderStatus; reason?: string }>;
}

export type BillCategory = 'airtime' | 'data' | 'electricity' | 'tv';

export interface BillProduct {
  id: string;
  name: string;
  /** Fixed price in kobo, or null when the customer chooses the amount. */
  amount: string | null;
}

export interface Biller {
  id: string;
  category: BillCategory;
  name: string;
  shortName: string;
  customerIdLabel: string;
  /** Whether the customer id must be validated before paying (meters, smartcards). */
  requiresValidation: boolean;
  minAmount: string;
  maxAmount: string;
  /** Commission Ruwa earns, in basis points of the amount. */
  commissionBps: number;
  products: BillProduct[];
}

export interface BillsProvider {
  name: string;
  listBillers(): Promise<Biller[]>;
  validateCustomer(billerId: string, customerId: string): Promise<{ customerName: string; address?: string } | null>;
  pay(input: {
    reference: string;
    billerId: string;
    productId?: string;
    customerId: string;
    amount: bigint;
  }): Promise<BillResult & { providerRef: string }>;
  paymentStatus(reference: string, billerId?: string): Promise<BillResult & { /** The provider has no record of this reference. */ notFound?: boolean }>;
}

export interface BillResult {
  status: ProviderStatus;
  token?: string;
  reason?: string;
  /** What the provider charged Ruwa, in kobo. Falls back to the biller's commission rate. */
  cost?: bigint;
}

export interface KycProvider {
  name: string;
  /** Whether a BVN check also needs a bank account linked to that BVN. */
  requiresBankAccount?: boolean;
  /** Banks this provider can match a BVN against. Falls back to the payments provider's list. */
  listBanks?(): Promise<Bank[]>;
  ensureCustomer?(input: { userId: string; firstName: string; lastName: string; phone: string }): Promise<{ customerRef: string }>;
  /** For providers that answer later: has this customer been verified by now? */
  isIdentified?(customerRef: string): Promise<boolean>;
  verifyBvn(input: {
    bvn: string;
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    customerRef?: string;
    bankCode?: string;
    accountNumber?: string;
  }): Promise<{ result: 'match' | 'mismatch' | 'review' | 'pending'; providerRef: string; reason?: string }>;
}

export interface SmsProvider {
  /** Whether codes really reach phones. When false, sandbox mode uses the fixed OTP. */
  delivers: boolean;
  /** Throws an AppError the customer can read if the text was not accepted. */
  sendOtp(phone: string, code: string): Promise<void>;
}

export interface Providers {
  payments: PaymentsProvider;
  bills: BillsProvider;
  kyc: KycProvider;
  sms: SmsProvider;
  /** Set when Paystack is connected; its webhook route uses it. */
  paystack?: Paystack;
}
