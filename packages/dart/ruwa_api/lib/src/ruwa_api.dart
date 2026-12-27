import 'models.dart';

/// Everything the app can ask of Ruwa. [HttpRuwaApi] talks to the real API;
/// [DemoRuwaApi] runs fully offline for demos and sideloaded test builds.
abstract class RuwaApi {
  /// True for the offline demo.
  bool get isDemo;

  /// Restores a saved session. Returns false if there is none.
  Future<bool> restore(AuthTokens? tokens);

  /// Called whenever tokens change (sign in, refresh, sign out) so they can be stored.
  void Function(AuthTokens? tokens)? onTokens;

  Future<AppConfig> config();

  // Auth
  Future<void> requestOtp(String phone, OtpPurpose purpose);
  Future<String> verifyOtp(String phone, String code);
  Future<void> signup({required String verificationToken, required String firstName, required String lastName, String? email, required String pin});
  Future<void> login(String phone, String pin);
  Future<void> resetPin(String verificationToken, String pin);
  Future<void> logout();

  // Account
  Future<Me> me();
  Future<KycResult> verifyBvn(String bvn, String dateOfBirth, {String? bankCode, String? accountNumber});

  /// Banks to choose from when the BVN check needs a linked account.
  Future<List<Bank>> kycBanks();
  Future<Wallet> wallet();

  // History
  Future<TxPage> transactions({String? before, int limit = 20});
  Future<Txn> transaction(String id);

  // Banks & withdrawals
  Future<List<Bank>> banks();
  Future<String?> resolveAccount(String bankCode, String accountNumber);
  Future<List<Beneficiary>> beneficiaries();
  Future<FeeQuote> withdrawalFee(int amount);
  Future<Txn> withdraw({required String bankCode, required String accountNumber, required int amount, String? narration, required String pin, bool saveBeneficiary = true});

  // Transfers
  Future<Recipient> lookupRecipient(String recipient);
  Future<Txn> transfer({required String recipient, required int amount, String? narration, required String pin});

  // Bills
  Future<List<Biller>> billers({String? category});
  Future<BillCustomer> validateBill(String billerId, String customerId);
  Future<Txn> payBill({required String billerId, String? productId, required String customerId, int? amount, required String pin});

  // Notifications & support
  Future<NotificationsPage> notifications();
  Future<void> markAllRead();
  Future<List<TicketSummary>> tickets();
  Future<Ticket> ticket(String id);
  Future<Ticket> createTicket({required String subject, required String message, String category = 'general', String? transactionId});
  Future<Ticket> reply(String ticketId, String body);

  /// Sandbox only: simulates a bank transfer into the customer's account.
  Future<Txn> sandboxFund(int amount);
}
