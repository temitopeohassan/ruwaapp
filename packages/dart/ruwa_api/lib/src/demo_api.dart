import 'dart:math';

import 'package:ruwa_money/ruwa_money.dart';

import 'models.dart';
import 'ruwa_api.dart';

/// Offline, in-memory Ruwa. Mirrors the API's rules (PIN, limits, fees,
/// sandbox magic numbers) so the app behaves the same without a server.
///
/// Demo sign-in: any Nigerian number, OTP 123456, PIN 2580.
class DemoRuwaApi implements RuwaApi {
  DemoRuwaApi({Duration latency = const Duration(milliseconds: 350)}) : _latency = latency {
    _seed();
  }

  static const demoPin = '2580';
  static const demoOtp = '123456';

  final Duration _latency;
  final _rand = Random(7);
  bool _signedIn = false;

  @override
  void Function(AuthTokens? tokens)? onTokens;

  @override
  bool get isDemo => true;

  late _DemoUser _user;
  final List<Txn> _txns = [];
  final List<AppNotification> _notes = [];
  final List<Ticket> _tickets = [];
  final List<Beneficiary> _beneficiaries = [];
  int _balance = 0;
  int _seq = 0;

  Future<void> _wait() => Future.delayed(_latency);
  String _id() => 'demo-${DateTime.now().microsecondsSinceEpoch}-${_seq++}';
  String _ref() {
    const a = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    final d = DateTime.now();
    return 'RW-${d.year}${d.month.toString().padLeft(2, '0')}${d.day.toString().padLeft(2, '0')}-${List.generate(8, (_) => a[_rand.nextInt(a.length)]).join()}';
  }

  void _seed() {
    _user = _DemoUser(phone: '+2348031234567', firstName: 'Ada', lastName: 'Okafor', email: 'ada@example.com', tag: 'ada', tier: 1);
    final now = DateTime.now();
    Txn t(TxType type, int naira, int daysAgo, int hour, {String? narration, Json cp = const {}, Json meta = const {}, int fee = 0, TxStatus status = TxStatus.successful}) =>
        Txn(
          id: _id(),
          type: type,
          status: status,
          amount: naira * 100,
          fee: fee,
          reference: _ref(),
          narration: narration,
          counterparty: cp,
          metadata: meta,
          createdAt: DateTime(now.year, now.month, now.day - daysAgo, hour, _rand.nextInt(59)),
        );
    _txns.addAll([
      t(TxType.billPayment, 3000, 0, 9, narration: 'MTN Data · 6GB · 30 days', cp: {'biller': 'MTN Data', 'category': 'data', 'customerId': '08031234567'}),
      t(TxType.transferIn, 15000, 0, 8, narration: 'Rent share', cp: {'name': 'Chiamaka Eze', 'tag': 'chiamaka'}),
      t(TxType.billPayment, 10000, 1, 19, narration: 'Ikeja Electric · Prepaid', cp: {'biller': 'Ikeja Electric', 'category': 'electricity', 'customerId': '45012345678', 'name': 'ADA OKAFOR'}, meta: {'token': '4821-0937-5520-1184-6603'}),
      t(TxType.deposit, 250000, 2, 10, narration: 'Bank transfer', cp: {'name': 'Salary · Paystack Ltd', 'bank': 'GTBank'}),
      t(TxType.transferOut, 5000, 2, 13, narration: 'Lunch', cp: {'name': 'Emeka Nwosu', 'tag': 'emeka'}),
      t(TxType.withdrawal, 40000, 3, 16, fee: 2500, narration: 'Withdrawal', cp: {'name': 'ADA OKAFOR', 'bank': 'Guaranty Trust Bank', 'accountNumber': '0123456789'}),
      t(TxType.billPayment, 11000, 4, 20, narration: 'DStv · DStv Confam', cp: {'biller': 'DStv', 'category': 'tv', 'customerId': '7012345678', 'name': 'ADA OKAFOR'}),
      t(TxType.billPayment, 1000, 5, 7, narration: 'MTN Airtime', cp: {'biller': 'MTN Airtime', 'category': 'airtime', 'customerId': '08031234567'}),
      t(TxType.transferOut, 20000, 6, 12, narration: 'Ajo contribution', cp: {'name': 'Fatima Bello', 'tag': 'fatima'}),
      t(TxType.deposit, 75000, 8, 9, narration: 'Bank transfer', cp: {'name': 'Ada Okafor', 'bank': 'Access Bank'}),
      t(TxType.withdrawal, 5000, 9, 11, fee: 1000, status: TxStatus.failed, narration: 'Withdrawal', cp: {'name': 'ADA OKAFOR', 'bank': 'Wema Bank', 'accountNumber': '0234567813'}, meta: {'failureReason': 'Beneficiary bank unavailable', 'refunded': true}),
      t(TxType.billPayment, 1900, 10, 18, narration: 'GOtv · GOtv Smallie', cp: {'biller': 'GOtv', 'category': 'tv', 'customerId': '2012345678', 'name': 'OKAFOR FAMILY'}),
      t(TxType.deposit, 50000, 12, 10, narration: 'Bank transfer', cp: {'name': 'Babatunde Adeyemi', 'bank': 'Zenith Bank'}),
    ]);
    _balance = 0;
    for (final x in _txns) {
      if (x.status != TxStatus.successful) continue;
      _balance += x.isCredit ? x.amount : -(x.amount + x.fee);
    }
    _balance += 4000000; // opening balance
    _beneficiaries.add(Beneficiary(bankCode: '058', bankName: 'Guaranty Trust Bank', accountNumber: '0123456789', accountName: 'ADA OKAFOR'));
    _notes.addAll([
      AppNotification(id: _id(), title: 'Money received', body: 'Chiamaka Eze sent you ₦15,000.00.', category: 'transaction', createdAt: now.subtract(const Duration(hours: 3))),
      AppNotification(id: _id(), title: 'Payment successful', body: 'Ikeja Electric · Prepaid · ₦10,000.00 · Token 4821-0937-5520-1184-6603', category: 'transaction', createdAt: now.subtract(const Duration(days: 1, hours: 2))),
      AppNotification(id: _id(), title: 'Support replied', body: 'New reply on "Electricity token not received"', category: 'support', createdAt: now.subtract(const Duration(days: 1)), readAt: now),
      AppNotification(id: _id(), title: 'BVN verified', body: 'Your account is now Tier 1. You can add money, send money and pay bills.', category: 'account', createdAt: now.subtract(const Duration(days: 14)), readAt: now),
    ]);
    _tickets.add(Ticket(id: _id(), subject: 'Electricity token not received', status: 'pending_customer', messages: [
      TicketMessage(id: _id(), fromStaff: false, body: 'I paid for IKEDC prepaid but the token did not show on my meter.', createdAt: now.subtract(const Duration(days: 1, hours: 1))),
      TicketMessage(
          id: _id(),
          fromStaff: true,
          staffName: 'Joy from Ruwa',
          body: 'Sorry about that, Ada. Your token is on the receipt: open Activity, tap the payment, and you will see it under Token. Enter it on your meter and it will load.',
          createdAt: now.subtract(const Duration(days: 1))),
    ]));
  }

  Never _fail(int status, String code, String message) => throw ApiException(status, code, message);

  void _requireAuth() {
    if (!_signedIn) _fail(401, 'UNAUTHORIZED', 'Sign in again to continue');
  }

  void _checkPin(String pin) {
    if (pin != _user.pin) _fail(401, 'WRONG_PIN', 'That PIN is not correct');
  }

  int get _usedToday {
    final start = DateTime.now().copyWith(hour: 0, minute: 0, second: 0, millisecond: 0, microsecond: 0);
    return _txns
        .where((t) => t.createdAt.isAfter(start) && !t.isCredit && t.status != TxStatus.failed)
        .fold(0, (s, t) => s + t.amount + t.fee);
  }

  static const _tierDaily = {0: 0, 1: 5000000, 2: 20000000, 3: 500000000};
  static const _tierLabel = {0: 'Unverified', 1: 'Tier 1 · BVN verified', 2: 'Tier 2 · ID verified', 3: 'Tier 3 · Address verified'};

  void _assertCanDebit(int total) {
    if (_user.tier < 1) _fail(403, 'KYC_REQUIRED', 'Verify your BVN to send money and pay bills');
    if (_usedToday + total > _tierDaily[_user.tier]!) _fail(422, 'DAILY_LIMIT', 'This would go over your daily limit. Upgrade your account to raise it.');
    if (total > _balance) _fail(422, 'INSUFFICIENT_FUNDS', 'You do not have enough money in your wallet for this');
  }

  String _normalizePhone(String input) {
    final d = input.replaceAll(RegExp(r'[^\d]'), '');
    final local = d.startsWith('234') ? d.substring(3) : d.startsWith('0') ? d.substring(1) : d;
    if (!RegExp(r'^[789]\d{9}$').hasMatch(local)) _fail(400, 'INVALID_PHONE', 'Enter a valid Nigerian mobile number');
    return '+234$local';
  }

  Txn _record(Txn t) {
    _txns.insert(0, t);
    return t;
  }

  void _notify(String title, String body, [String category = 'transaction']) =>
      _notes.insert(0, AppNotification(id: _id(), title: title, body: body, category: category, createdAt: DateTime.now()));

  // ── Auth ──

  @override
  Future<bool> restore(AuthTokens? tokens) async {
    _signedIn = tokens != null;
    return _signedIn;
  }

  void _issue() {
    _signedIn = true;
    onTokens?.call(AuthTokens(accessToken: 'demo-access', refreshToken: 'demo-refresh'));
  }

  @override
  Future<AppConfig> config() async => AppConfig(
        sandbox: true,
        features: {
          'wallet.ngn': true,
          'funding.bank': true,
          'withdrawals.bank': true,
          'transfers.p2p': true,
          'bills.airtime': true,
          'bills.data': true,
          'bills.electricity': true,
          'bills.tv': true,
          'wallet.usd': false,
          'fx.convert': false,
          'lending.borrow': false,
          'pools.supply': false,
        },
        supportEmail: 'help@ruwa.app',
        supportPhone: '+234 201 000 0000',
        supportHours: 'Every day, 7am – 10pm WAT',
        howYourMoneyIsHeld:
            'Your naira balance is held for you by our licensed banking partner in a customer account kept separate from Ruwa’s own money. Ruwa records every naira you own in a double-entry ledger that is reconciled with the partner every day.',
      );

  @override
  Future<void> requestOtp(String phone, OtpPurpose purpose) async {
    await _wait();
    _normalizePhone(phone);
  }

  @override
  Future<String> verifyOtp(String phone, String code) async {
    await _wait();
    if (code != demoOtp) _fail(400, 'OTP_INVALID', 'That code is not correct. In the demo it is $demoOtp.');
    return 'demo-verification:${_normalizePhone(phone)}';
  }

  @override
  Future<void> signup({required String verificationToken, required String firstName, required String lastName, String? email, required String pin}) async {
    await _wait();
    if (RegExp(r'^(\d)\1{3}$').hasMatch(pin) || ['1234', '4321', '0123', '9876'].contains(pin)) {
      _fail(400, 'WEAK_PIN', 'Choose a PIN that is harder to guess');
    }
    _user = _DemoUser(
      phone: verificationToken.split(':').last,
      firstName: firstName,
      lastName: lastName,
      email: email,
      tag: firstName.toLowerCase().replaceAll(RegExp('[^a-z]'), ''),
      tier: 0,
      pin: pin,
    );
    _txns.clear();
    _notes.clear();
    _tickets.clear();
    _beneficiaries.clear();
    _balance = 0;
    _notify('Welcome to Ruwa', 'Verify your BVN to start adding and sending money.', 'account');
    _issue();
  }

  @override
  Future<void> login(String phone, String pin) async {
    await _wait();
    _normalizePhone(phone);
    if (pin != _user.pin) _fail(401, 'UNAUTHORIZED', 'Phone number or PIN is not correct. In the demo the PIN is $demoPin.');
    _issue();
  }

  @override
  Future<void> resetPin(String verificationToken, String pin) async {
    await _wait();
    _user.pin = pin;
  }

  @override
  Future<void> logout() async {
    _signedIn = false;
    onTokens?.call(null);
  }

  // ── Account ──

  @override
  Future<Me> me() async {
    await _wait();
    _requireAuth();
    return Me(
      id: 'demo-user',
      phone: _user.phone,
      email: _user.email,
      firstName: _user.firstName,
      lastName: _user.lastName,
      tag: _user.tag,
      status: 'active',
      kycTier: _user.tier,
      kycLabel: _tierLabel[_user.tier]!,
      bvnStatus: _user.tier >= 1 ? 'verified' : null,
      limits: Limits(dailyDebit: _tierDaily[_user.tier]!, usedToday: _usedToday),
    );
  }

  VirtualAccount get _va => VirtualAccount(bankName: 'Ruwa Partner MFB', accountNumber: '9012738845', accountName: 'Ruwa / ${_user.firstName} ${_user.lastName}');

  @override
  Future<List<Bank>> kycBanks() => banks();

  @override
  Future<KycResult> verifyBvn(String bvn, String dateOfBirth, {String? bankCode, String? accountNumber}) async {
    await _wait();
    _requireAuth();
    if (!RegExp(r'^\d{11}$').hasMatch(bvn)) _fail(400, 'INVALID_BVN', 'A BVN is 11 digits');
    if (bvn.startsWith('000')) return KycResult(status: 'rejected', reason: 'Details do not match BVN record');
    if (bvn.startsWith('111')) return KycResult(status: 'manual_review', reason: 'Name partially matches');
    _user.tier = 1;
    _notify('BVN verified', 'Your account is now Tier 1. You can add money, send money and pay bills.', 'account');
    return KycResult(status: 'verified', virtualAccount: _va);
  }

  @override
  Future<Wallet> wallet() async {
    await _wait();
    _requireAuth();
    return Wallet(balances: {'NGN': _balance}, virtualAccount: _user.tier >= 1 ? _va : null);
  }

  // ── History ──

  @override
  Future<TxPage> transactions({String? before, int limit = 20}) async {
    await _wait();
    _requireAuth();
    final cutoff = before == null ? null : DateTime.parse(before);
    final items = _txns.where((t) => cutoff == null || t.createdAt.isBefore(cutoff)).take(limit).toList();
    return TxPage(items: items);
  }

  @override
  Future<Txn> transaction(String id) async {
    await _wait();
    return _txns.firstWhere((t) => t.id == id, orElse: () => _fail(404, 'NOT_FOUND', 'Transaction not found'));
  }

  // ── Banks ──

  static final _banks = [
    for (final b in const [
      ['044', 'Access Bank'],
      ['050', 'Ecobank Nigeria'],
      ['070', 'Fidelity Bank'],
      ['011', 'First Bank of Nigeria'],
      ['214', 'First City Monument Bank'],
      ['058', 'Guaranty Trust Bank'],
      ['50211', 'Kuda Microfinance Bank'],
      ['999992', 'OPay'],
      ['999991', 'PalmPay'],
      ['076', 'Polaris Bank'],
      ['221', 'Stanbic IBTC Bank'],
      ['232', 'Sterling Bank'],
      ['033', 'United Bank for Africa'],
      ['035', 'Wema Bank'],
      ['057', 'Zenith Bank'],
    ])
      Bank(code: b[0], name: b[1]),
  ];

  static const _names = ['ADAEZE OKAFOR', 'BABATUNDE ADEYEMI', 'CHIAMAKA EZE', 'EMEKA NWOSU', 'FATIMA BELLO', 'IBRAHIM MUSA', 'KEMI ADEBAYO', 'NGOZI OBI'];

  @override
  Future<List<Bank>> banks() async {
    await _wait();
    return _banks;
  }

  @override
  Future<String?> resolveAccount(String bankCode, String accountNumber) async {
    await _wait();
    if (!RegExp(r'^\d{10}$').hasMatch(accountNumber) || accountNumber == '0000000000') return null;
    return _names[(bankCode + accountNumber).codeUnits.fold(0, (a, b) => a + b) % _names.length];
  }

  @override
  Future<List<Beneficiary>> beneficiaries() async => List.of(_beneficiaries);

  int _fee(int amount) => amount <= 500000 ? 1000 : amount <= 5000000 ? 2500 : 5000;

  @override
  Future<FeeQuote> withdrawalFee(int amount) async => FeeQuote(amount: amount, fee: _fee(amount), total: amount + _fee(amount));

  @override
  Future<Txn> withdraw({required String bankCode, required String accountNumber, required int amount, String? narration, required String pin, bool saveBeneficiary = true}) async {
    await _wait();
    _requireAuth();
    if (amount < 10000) _fail(400, 'AMOUNT_TOO_SMALL', 'The minimum is ₦100.00');
    _checkPin(pin);
    final name = await resolveAccount(bankCode, accountNumber);
    if (name == null) _fail(400, 'ACCOUNT_NOT_FOUND', 'We could not find that account. Check the number and bank.');
    final fee = _fee(amount);
    _assertCanDebit(amount + fee);
    final bank = _banks.firstWhere((b) => b.code == bankCode);
    final failed = accountNumber.endsWith('13');
    if (!failed) _balance -= amount + fee;
    if (saveBeneficiary && !_beneficiaries.any((b) => b.accountNumber == accountNumber && b.bankCode == bankCode)) {
      _beneficiaries.insert(0, Beneficiary(bankCode: bankCode, bankName: bank.name, accountNumber: accountNumber, accountName: name));
    }
    failed
        ? _notify('Transaction failed', '${narration ?? 'Withdrawal'} did not go through. ${formatMoney(amount + fee)} is back in your wallet.')
        : _notify('Withdrawal sent', '${formatMoney(amount)} is on its way to $name.');
    return _record(Txn(
      id: _id(),
      type: TxType.withdrawal,
      status: failed ? TxStatus.failed : TxStatus.successful,
      amount: amount,
      fee: fee,
      reference: _ref(),
      narration: narration?.isNotEmpty == true ? narration : 'Withdrawal',
      counterparty: {'name': name, 'bank': bank.name, 'bankCode': bankCode, 'accountNumber': accountNumber},
      metadata: failed ? {'failureReason': 'Beneficiary bank unavailable', 'refunded': true} : {},
      createdAt: DateTime.now(),
    ));
  }

  // ── Transfers ──

  static const _ruwaUsers = {'chiamaka': 'Chiamaka E.', 'emeka': 'Emeka N.', 'fatima': 'Fatima B.', 'tunde': 'Tunde L.'};

  @override
  Future<Recipient> lookupRecipient(String recipient) async {
    await _wait();
    final v = recipient.trim();
    if (v.startsWith('@')) {
      final name = _ruwaUsers[v.substring(1).toLowerCase()];
      if (name == null) _fail(404, 'NOT_FOUND', 'Ruwa user not found');
      return Recipient(name: name, tag: v.substring(1).toLowerCase());
    }
    final phone = _normalizePhone(v);
    if (phone == _user.phone) _fail(400, 'SELF_TRANSFER', 'You cannot send money to yourself');
    final names = _ruwaUsers.entries.toList();
    final e = names[int.parse(phone.substring(phone.length - 2)) % names.length];
    return Recipient(name: e.value, tag: e.key);
  }

  @override
  Future<Txn> transfer({required String recipient, required int amount, String? narration, required String pin}) async {
    final r = await lookupRecipient(recipient);
    _requireAuth();
    if (amount < 10000) _fail(400, 'AMOUNT_TOO_SMALL', 'The minimum is ₦100.00');
    _checkPin(pin);
    _assertCanDebit(amount);
    _balance -= amount;
    _notify('Money sent', 'You sent ${formatMoney(amount)} to ${r.name}.');
    return _record(Txn(
      id: _id(),
      type: TxType.transferOut,
      status: TxStatus.successful,
      amount: amount,
      fee: 0,
      reference: _ref(),
      narration: narration?.isNotEmpty == true ? narration : 'Ruwa transfer',
      counterparty: {'name': r.name, 'tag': r.tag},
      createdAt: DateTime.now(),
    ));
  }

  // ── Bills ──

  static List<Biller> get _billers {
    Biller b(String id, String cat, String name, String short, String label, bool validate, int min, int max, [List<BillProduct> products = const []]) =>
        Biller(id: id, category: cat, name: name, shortName: short, customerIdLabel: label, requiresValidation: validate, minAmount: min * 100, maxAmount: max * 100, products: products);
    BillProduct p(String id, String name, [int? naira]) => BillProduct(id: id, name: name, amount: naira == null ? null : naira * 100);
    final data = [p('1gb-1d', '1GB · 1 day', 350), p('2gb-7d', '2GB · 7 days', 1000), p('6gb-30d', '6GB · 30 days', 3000), p('20gb-30d', '20GB · 30 days', 7500), p('75gb-30d', '75GB · 30 days', 20000)];
    final power = [p('prepaid', 'Prepaid'), p('postpaid', 'Postpaid')];
    return [
      for (final n in ['MTN', 'Airtel', 'Glo', '9mobile']) b('airtime-${n.toLowerCase()}', 'airtime', '$n Airtime', n, 'Phone number', false, 50, 50000),
      for (final n in ['MTN', 'Airtel', 'Glo', '9mobile']) b('data-${n.toLowerCase()}', 'data', '$n Data', n, 'Phone number', false, 100, 50000, data),
      b('electricity-ikedc', 'electricity', 'Ikeja Electric', 'IKEDC', 'Meter number', true, 1000, 500000, power),
      b('electricity-ekedc', 'electricity', 'Eko Electricity', 'EKEDC', 'Meter number', true, 1000, 500000, power),
      b('electricity-aedc', 'electricity', 'Abuja Electricity', 'AEDC', 'Meter number', true, 1000, 500000, power),
      b('electricity-phed', 'electricity', 'Port Harcourt Electricity', 'PHED', 'Meter number', true, 1000, 500000, power),
      b('tv-dstv', 'tv', 'DStv', 'DStv', 'Smartcard number', true, 1000, 100000,
          [p('padi', 'DStv Padi', 4400), p('yanga', 'DStv Yanga', 6000), p('confam', 'DStv Confam', 11000), p('compact', 'DStv Compact', 19000), p('premium', 'DStv Premium', 44500)]),
      b('tv-gotv', 'tv', 'GOtv', 'GOtv', 'IUC number', true, 1000, 50000,
          [p('smallie', 'GOtv Smallie', 1900), p('jinja', 'GOtv Jinja', 3900), p('jolli', 'GOtv Jolli', 5800), p('max', 'GOtv Max', 8500)]),
      b('tv-startimes', 'tv', 'StarTimes', 'StarTimes', 'Smartcard number', true, 1000, 50000, [p('nova', 'Nova', 1900), p('basic', 'Basic', 3700), p('classic', 'Classic', 5500)]),
    ];
  }

  @override
  Future<List<Biller>> billers({String? category}) async {
    await _wait();
    return _billers.where((b) => category == null || b.category == category).toList();
  }

  @override
  Future<BillCustomer> validateBill(String billerId, String customerId) async {
    await _wait();
    if (!RegExp(r'^\d{10,13}$').hasMatch(customerId) || customerId == '0000000000') {
      _fail(400, 'CUSTOMER_NOT_FOUND', 'We could not find that number with this biller');
    }
    return BillCustomer(
      customerName: _names[customerId.codeUnits.fold(0, (a, b) => a + b) % _names.length],
      address: billerId.startsWith('electricity') ? '14 Admiralty Way, Lekki, Lagos' : null,
    );
  }

  @override
  Future<Txn> payBill({required String billerId, String? productId, required String customerId, int? amount, required String pin}) async {
    await _wait();
    _requireAuth();
    final biller = _billers.firstWhere((b) => b.id == billerId);
    final product = productId == null ? null : biller.products.firstWhere((p) => p.id == productId);
    final total = product?.amount ?? amount;
    if (total == null) _fail(400, 'AMOUNT_REQUIRED', 'Enter an amount');
    if (total < biller.minAmount || total > biller.maxAmount) {
      _fail(400, 'AMOUNT_OUT_OF_RANGE', 'Enter between ${formatMoney(biller.minAmount)} and ${formatMoney(biller.maxAmount)}');
    }
    String? name;
    if (biller.requiresValidation) name = (await validateBill(billerId, customerId)).customerName;
    _checkPin(pin);
    _assertCanDebit(total);
    final failed = customerId.endsWith('13');
    final token = biller.category == 'electricity' && !failed
        ? List.generate(5, (_) => _rand.nextInt(10000).toString().padLeft(4, '0')).join('-')
        : null;
    final narration = product != null && product.amount != null ? '${biller.name} · ${product.name}' : product != null ? '${biller.name} · ${product.name}' : biller.name;
    if (!failed) _balance -= total;
    failed
        ? _notify('Transaction failed', '$narration did not go through. ${formatMoney(total)} is back in your wallet.')
        : _notify('Payment successful', '$narration · ${formatMoney(total)}${token != null ? ' · Token $token' : ''}');
    return _record(Txn(
      id: _id(),
      type: TxType.billPayment,
      status: failed ? TxStatus.failed : TxStatus.successful,
      amount: total,
      fee: 0,
      reference: _ref(),
      narration: narration,
      counterparty: {'biller': biller.name, 'billerId': biller.id, 'category': biller.category, 'customerId': customerId, 'name': name},
      metadata: {'token': ?token, if (failed) 'failureReason': 'Biller declined the payment'},
      createdAt: DateTime.now(),
    ));
  }

  // ── Notifications & support ──

  @override
  Future<NotificationsPage> notifications() async {
    await _wait();
    return NotificationsPage(items: List.of(_notes), unread: _notes.where((n) => n.readAt == null).length);
  }

  @override
  Future<void> markAllRead() async {
    for (var i = 0; i < _notes.length; i++) {
      final n = _notes[i];
      if (n.readAt == null) {
        _notes[i] = AppNotification(id: n.id, title: n.title, body: n.body, category: n.category, createdAt: n.createdAt, readAt: DateTime.now());
      }
    }
  }

  @override
  Future<List<TicketSummary>> tickets() async {
    await _wait();
    return [
      for (final t in _tickets) TicketSummary(id: t.id, subject: t.subject, status: t.status, updatedAt: t.messages.last.createdAt, lastMessage: t.messages.last.body),
    ];
  }

  @override
  Future<Ticket> ticket(String id) async {
    await _wait();
    return _tickets.firstWhere((t) => t.id == id);
  }

  @override
  Future<Ticket> createTicket({required String subject, required String message, String category = 'general', String? transactionId}) async {
    await _wait();
    final t = Ticket(id: _id(), subject: subject, status: 'open', messages: [TicketMessage(id: _id(), fromStaff: false, body: message, createdAt: DateTime.now())]);
    _tickets.insert(0, t);
    _notify('We got your message', 'A member of our team will reply soon. You will get a notification.', 'support');
    return t;
  }

  @override
  Future<Ticket> reply(String ticketId, String body) async {
    await _wait();
    final i = _tickets.indexWhere((t) => t.id == ticketId);
    final t = _tickets[i];
    final updated = Ticket(id: t.id, subject: t.subject, status: 'open', messages: [...t.messages, TicketMessage(id: _id(), fromStaff: false, body: body, createdAt: DateTime.now())]);
    _tickets[i] = updated;
    return updated;
  }

  @override
  Future<Txn> sandboxFund(int amount) async {
    await _wait();
    _requireAuth();
    if (_user.tier < 1) _fail(403, 'KYC_REQUIRED', 'Verify your BVN first to get an account number');
    _balance += amount;
    _notify('Money received', '${formatMoney(amount)} from a bank transfer is in your wallet.');
    return _record(Txn(
      id: _id(),
      type: TxType.deposit,
      status: TxStatus.successful,
      amount: amount,
      fee: 0,
      reference: _ref(),
      narration: 'Bank transfer',
      counterparty: {'name': 'Demo Bank Transfer', 'bank': 'Demo Bank'},
      createdAt: DateTime.now(),
    ));
  }
}

class _DemoUser {
  _DemoUser({required this.phone, required this.firstName, required this.lastName, this.email, this.tag, required this.tier, this.pin = DemoRuwaApi.demoPin});
  final String phone;
  final String firstName;
  final String lastName;
  final String? email;
  final String? tag;
  int tier;
  String pin;
}
