import 'package:ruwa_money/ruwa_money.dart';

/// Typed models mirroring the Ruwa customer API (apps/api/src/routes/customer.ts).

typedef Json = Map<String, dynamic>;

DateTime _date(Object? v) => DateTime.parse(v as String).toLocal();

Json _map(Object? v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

enum OtpPurpose { signup, login, resetPin }

extension OtpPurposeWire on OtpPurpose {
  String get wire => switch (this) {
        OtpPurpose.signup => 'signup',
        OtpPurpose.login => 'login',
        OtpPurpose.resetPin => 'reset_pin',
      };
}

class ApiException implements Exception {
  ApiException(this.status, this.code, this.message, [this.details]);
  final int status;
  final String code;
  final String message;
  final Object? details;

  bool get isUnauthorized => status == 401 && code == 'UNAUTHORIZED';

  @override
  String toString() => message;
}

class AuthTokens {
  AuthTokens({required this.accessToken, required this.refreshToken});
  factory AuthTokens.fromJson(Json j) => AuthTokens(accessToken: j['accessToken'] as String, refreshToken: j['refreshToken'] as String);
  final String accessToken;
  final String refreshToken;
  Json toJson() => {'accessToken': accessToken, 'refreshToken': refreshToken};
}

class Limits {
  Limits({required this.dailyDebit, required this.usedToday, this.maxBalance});
  factory Limits.fromJson(Json j) => Limits(
        dailyDebit: koboFromJson(j['dailyDebit']),
        usedToday: koboFromJson(j['usedToday']),
        maxBalance: j['maxBalance'] == null ? null : koboFromJson(j['maxBalance']),
      );
  final int dailyDebit;
  final int usedToday;
  final int? maxBalance;
  int get remaining => (dailyDebit - usedToday).clamp(0, dailyDebit);
}

class Me {
  Me({
    required this.id,
    required this.phone,
    required this.firstName,
    required this.lastName,
    required this.kycTier,
    required this.kycLabel,
    required this.status,
    required this.limits,
    this.email,
    this.tag,
    this.bvnStatus,
    this.bvnReason,
  });
  factory Me.fromJson(Json j) {
    final kyc = j['kyc'] as Json;
    final checks = (kyc['checks'] as Json?) ?? {};
    return Me(
      id: j['id'] as String,
      phone: j['phone'] as String,
      email: j['email'] as String?,
      firstName: j['firstName'] as String,
      lastName: j['lastName'] as String,
      tag: j['tag'] as String?,
      status: j['status'] as String,
      kycTier: kyc['tier'] as int,
      kycLabel: kyc['label'] as String,
      bvnStatus: (checks['bvn'] as Json?)?['status'] as String?,
      bvnReason: (checks['bvn'] as Json?)?['reason'] as String?,
      limits: Limits.fromJson(j['limits'] as Json),
    );
  }
  final String id;
  final String phone;
  final String? email;
  final String firstName;
  final String lastName;
  final String? tag;
  final String status;
  final int kycTier;
  final String kycLabel;
  final String? bvnStatus;
  final String? bvnReason;
  final Limits limits;

  String get fullName => '$firstName $lastName';
  String get initials => '${firstName.isEmpty ? '' : firstName[0]}${lastName.isEmpty ? '' : lastName[0]}';
  bool get isVerified => kycTier >= 1;
}

class AppConfig {
  AppConfig({required this.features, required this.sandbox, required this.supportEmail, required this.supportPhone, required this.supportHours, required this.howYourMoneyIsHeld, this.kycNeedsBankAccount = false});
  factory AppConfig.fromJson(Json j) {
    final support = j['support'] as Json;
    return AppConfig(
      features: (j['features'] as Json).map((k, v) => MapEntry(k, v as bool)),
      sandbox: j['sandbox'] as bool? ?? false,
      supportEmail: support['email'] as String,
      supportPhone: support['phone'] as String,
      supportHours: support['hours'] as String,
      howYourMoneyIsHeld: j['howYourMoneyIsHeld'] as String,
      kycNeedsBankAccount: (j['kyc'] as Json?)?['requiresBankAccount'] as bool? ?? false,
    );
  }
  final Map<String, bool> features;
  final bool sandbox;
  final String supportEmail;
  final String supportPhone;
  final String supportHours;
  final String howYourMoneyIsHeld;

  /// Whether the BVN check also needs a bank account linked to that BVN.
  final bool kycNeedsBankAccount;
  bool enabled(String key) => features[key] ?? false;
}

class VirtualAccount {
  VirtualAccount({required this.bankName, required this.accountNumber, required this.accountName});
  factory VirtualAccount.fromJson(Json j) =>
      VirtualAccount(bankName: j['bankName'] as String, accountNumber: j['accountNumber'] as String, accountName: j['accountName'] as String);
  final String bankName;
  final String accountNumber;
  final String accountName;
}

class Wallet {
  Wallet({required this.balances, this.virtualAccount});
  factory Wallet.fromJson(Json j) => Wallet(
        balances: {for (final b in j['balances'] as List) (b as Json)['currency'] as String: koboFromJson(b['available'])},
        virtualAccount: j['virtualAccount'] == null ? null : VirtualAccount.fromJson(j['virtualAccount'] as Json),
      );
  final Map<String, int> balances;
  final VirtualAccount? virtualAccount;
  int get naira => balances['NGN'] ?? 0;
}

enum TxType { deposit, withdrawal, transferIn, transferOut, billPayment, reversal }

enum TxStatus { pending, successful, failed, reversed }

class Txn {
  Txn({
    required this.id,
    required this.type,
    required this.status,
    required this.amount,
    required this.fee,
    required this.reference,
    required this.createdAt,
    this.narration,
    this.counterparty = const {},
    this.metadata = const {},
  });

  factory Txn.fromJson(Json j) => Txn(
        id: j['id'] as String,
        type: switch (j['type']) {
          'deposit' => TxType.deposit,
          'withdrawal' => TxType.withdrawal,
          'transfer_in' => TxType.transferIn,
          'transfer_out' => TxType.transferOut,
          'bill_payment' => TxType.billPayment,
          _ => TxType.reversal,
        },
        status: TxStatus.values.byName(j['status'] as String),
        amount: koboFromJson(j['amount']),
        fee: koboFromJson(j['fee']),
        reference: j['reference'] as String,
        narration: j['narration'] as String?,
        counterparty: _map(j['counterparty']),
        metadata: _map(j['metadata']),
        createdAt: _date(j['createdAt']),
      );

  final String id;
  final TxType type;
  final TxStatus status;
  final int amount;
  final int fee;
  final String reference;
  final String? narration;
  final Json counterparty;
  final Json metadata;
  final DateTime createdAt;

  bool get isCredit => type == TxType.deposit || type == TxType.transferIn;
  String? get token => metadata['token'] as String?;
  String? get failureReason => metadata['failureReason'] as String?;
  String? get billCategory => counterparty['category'] as String?;

  /// One-line title for lists and receipts.
  String get title => switch (type) {
        TxType.deposit => 'From ${counterparty['name'] ?? 'bank transfer'}',
        TxType.withdrawal => 'To ${counterparty['name'] ?? 'bank account'}',
        TxType.transferIn => 'From ${counterparty['name'] ?? 'Ruwa user'}',
        TxType.transferOut => 'To ${counterparty['name'] ?? 'Ruwa user'}',
        TxType.billPayment => narration ?? 'Bill payment',
        TxType.reversal => 'Reversal',
      };

  String get typeLabel => switch (type) {
        TxType.deposit => 'Money added',
        TxType.withdrawal => 'Bank withdrawal',
        TxType.transferIn => 'Money received',
        TxType.transferOut => 'Money sent',
        TxType.billPayment => switch (billCategory) {
            'airtime' => 'Airtime',
            'data' => 'Data',
            'electricity' => 'Electricity',
            'tv' => 'Cable TV',
            _ => 'Bill payment',
          },
        TxType.reversal => 'Reversal',
      };
}

class TxPage {
  TxPage({required this.items, this.nextCursor});
  factory TxPage.fromJson(Json j) => TxPage(
        items: [for (final t in j['items'] as List) Txn.fromJson(t as Json)],
        nextCursor: j['nextCursor'] as String?,
      );
  final List<Txn> items;
  final String? nextCursor;
}

class Bank {
  Bank({required this.code, required this.name});
  factory Bank.fromJson(Json j) => Bank(code: j['code'] as String, name: j['name'] as String);
  final String code;
  final String name;
}

class Beneficiary {
  Beneficiary({required this.bankCode, required this.bankName, required this.accountNumber, required this.accountName});
  factory Beneficiary.fromJson(Json j) => Beneficiary(
        bankCode: j['bankCode'] as String,
        bankName: j['bankName'] as String,
        accountNumber: j['accountNumber'] as String,
        accountName: j['accountName'] as String,
      );
  final String bankCode;
  final String bankName;
  final String accountNumber;
  final String accountName;
}

class FeeQuote {
  FeeQuote({required this.amount, required this.fee, required this.total});
  factory FeeQuote.fromJson(Json j) => FeeQuote(amount: koboFromJson(j['amount']), fee: koboFromJson(j['fee']), total: koboFromJson(j['total']));
  final int amount;
  final int fee;
  final int total;
}

class Recipient {
  Recipient({required this.name, this.tag});
  factory Recipient.fromJson(Json j) => Recipient(name: j['name'] as String, tag: j['tag'] as String?);
  final String name;
  final String? tag;
}

class BillProduct {
  BillProduct({required this.id, required this.name, this.amount});
  factory BillProduct.fromJson(Json j) =>
      BillProduct(id: j['id'] as String, name: j['name'] as String, amount: j['amount'] == null ? null : koboFromJson(j['amount']));
  final String id;
  final String name;
  final int? amount;
}

class Biller {
  Biller({
    required this.id,
    required this.category,
    required this.name,
    required this.shortName,
    required this.customerIdLabel,
    required this.requiresValidation,
    required this.minAmount,
    required this.maxAmount,
    required this.products,
  });
  factory Biller.fromJson(Json j) => Biller(
        id: j['id'] as String,
        category: j['category'] as String,
        name: j['name'] as String,
        shortName: j['shortName'] as String,
        customerIdLabel: j['customerIdLabel'] as String,
        requiresValidation: j['requiresValidation'] as bool,
        minAmount: koboFromJson(j['minAmount']),
        maxAmount: koboFromJson(j['maxAmount']),
        products: [for (final p in j['products'] as List) BillProduct.fromJson(p as Json)],
      );
  final String id;
  final String category;
  final String name;
  final String shortName;
  final String customerIdLabel;
  final bool requiresValidation;
  final int minAmount;
  final int maxAmount;
  final List<BillProduct> products;
}

class BillCustomer {
  BillCustomer({required this.customerName, this.address});
  factory BillCustomer.fromJson(Json j) => BillCustomer(customerName: j['customerName'] as String, address: j['address'] as String?);
  final String customerName;
  final String? address;
}

class AppNotification {
  AppNotification({required this.id, required this.title, required this.body, required this.category, required this.createdAt, this.readAt});
  factory AppNotification.fromJson(Json j) => AppNotification(
        id: j['id'] as String,
        title: j['title'] as String,
        body: j['body'] as String,
        category: j['category'] as String,
        createdAt: _date(j['createdAt']),
        readAt: j['readAt'] == null ? null : _date(j['readAt']),
      );
  final String id;
  final String title;
  final String body;
  final String category;
  final DateTime createdAt;
  final DateTime? readAt;
}

class NotificationsPage {
  NotificationsPage({required this.items, required this.unread});
  factory NotificationsPage.fromJson(Json j) =>
      NotificationsPage(items: [for (final n in j['items'] as List) AppNotification.fromJson(n as Json)], unread: j['unread'] as int);
  final List<AppNotification> items;
  final int unread;
}

class TicketSummary {
  TicketSummary({required this.id, required this.subject, required this.status, required this.updatedAt, this.lastMessage});
  factory TicketSummary.fromJson(Json j) => TicketSummary(
        id: j['id'] as String,
        subject: j['subject'] as String,
        status: j['status'] as String,
        updatedAt: _date(j['updatedAt']),
        lastMessage: j['lastMessage'] as String?,
      );
  final String id;
  final String subject;
  final String status;
  final DateTime updatedAt;
  final String? lastMessage;
}

class TicketMessage {
  TicketMessage({required this.id, required this.fromStaff, required this.body, required this.createdAt, this.staffName});
  factory TicketMessage.fromJson(Json j) => TicketMessage(
        id: j['id'] as String,
        fromStaff: j['author'] == 'staff',
        body: j['body'] as String,
        createdAt: _date(j['createdAt']),
        staffName: j['staffName'] as String?,
      );
  final String id;
  final bool fromStaff;
  final String body;
  final DateTime createdAt;
  final String? staffName;
}

class Ticket {
  Ticket({required this.id, required this.subject, required this.status, required this.messages});
  factory Ticket.fromJson(Json j) => Ticket(
        id: j['id'] as String,
        subject: j['subject'] as String,
        status: j['status'] as String,
        messages: [for (final m in j['messages'] as List) TicketMessage.fromJson(m as Json)],
      );
  final String id;
  final String subject;
  final String status;
  final List<TicketMessage> messages;
}

class KycResult {
  KycResult({required this.status, this.reason, this.virtualAccount});
  factory KycResult.fromJson(Json j) => KycResult(
        status: j['status'] as String,
        reason: j['reason'] as String?,
        virtualAccount: j['virtualAccount'] == null ? null : VirtualAccount.fromJson(j['virtualAccount'] as Json),
      );
  final String status;
  final String? reason;
  final VirtualAccount? virtualAccount;
}
