/**
 * Provider interfaces. Real partners (payments, bills, KYC, SMS) plug in here.
 * The MVP ships sandbox implementations in ./sandbox.ts.
 *
 * Every payments and bills provider must accept our own reference, reject
 * duplicates of it, and let us look up status by it.
 */
export type ProviderStatus = 'pending' | 'successful' | 'failed';

export interface Bank {
  code: string;
  name: string;
}

export interface PaymentsProvider {
  name: string;
  listBanks(): Promise<Bank[]>;
  createVirtualAccount(input: { userId: string; firstName: string; lastName: string }): Promise<{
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
  }): Promise<{ status: ProviderStatus; providerRef: string; token?: string; reason?: string }>;
  paymentStatus(reference: string): Promise<{ status: ProviderStatus; token?: string; reason?: string }>;
}

export interface KycProvider {
  name: string;
  verifyBvn(input: {
    bvn: string;
    firstName: string;
    lastName: string;
    dateOfBirth: string;
  }): Promise<{ result: 'match' | 'mismatch' | 'review'; providerRef: string; reason?: string }>;
}

export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>;
}

export interface Providers {
  payments: PaymentsProvider;
  bills: BillsProvider;
  kyc: KycProvider;
  sms: SmsProvider;
}
