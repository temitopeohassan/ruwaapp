import 'dart:convert';
import 'dart:math';

import 'package:http/http.dart' as http;

import 'models.dart';
import 'ruwa_api.dart';

/// Client for the Ruwa customer API. Refreshes the access token once on 401.
class HttpRuwaApi implements RuwaApi {
  HttpRuwaApi(String baseUrl, {http.Client? client})
      : _base = Uri.parse(baseUrl.endsWith('/') ? baseUrl.substring(0, baseUrl.length - 1) : baseUrl),
        _client = client ?? http.Client();

  final Uri _base;
  final http.Client _client;
  AuthTokens? _tokens;
  final _rand = Random.secure();

  @override
  void Function(AuthTokens? tokens)? onTokens;

  @override
  bool get isDemo => false;

  void _setTokens(AuthTokens? t) {
    _tokens = t;
    onTokens?.call(t);
  }

  /// A fresh key per money request, so a double tap or a retry cannot pay twice.
  String _idempotencyKey() => List.generate(24, (_) => _rand.nextInt(36).toRadixString(36)).join();

  Future<Json> _send(String method, String path, {Object? body, Map<String, String>? query, String? idempotencyKey, bool retry = true}) async {
    final uri = _base.replace(path: '${_base.path}/v1$path', queryParameters: query);
    final req = http.Request(method, uri)
      ..headers.addAll({
        'accept': 'application/json',
        if (body != null) 'content-type': 'application/json',
        if (_tokens != null) 'authorization': 'Bearer ${_tokens!.accessToken}',
        'idempotency-key': ?idempotencyKey,
      });
    if (body != null) req.body = jsonEncode(body);
    late http.Response res;
    try {
      res = await http.Response.fromStream(await _client.send(req).timeout(const Duration(seconds: 30)));
    } catch (_) {
      throw ApiException(0, 'NETWORK', 'We could not reach Ruwa. Check your connection and try again.');
    }
    final decoded = res.body.isEmpty ? null : jsonDecode(res.body);
    if (res.statusCode == 401 && retry && _tokens != null && !path.startsWith('/auth/')) {
      if (await _refresh()) return _send(method, path, body: body, query: query, idempotencyKey: idempotencyKey, retry: false);
    }
    if (res.statusCode >= 400) {
      final err = (decoded is Map ? decoded['error'] : null) as Map?;
      throw ApiException(res.statusCode, err?['code'] as String? ?? 'ERROR', err?['message'] as String? ?? 'Something went wrong', err?['details']);
    }
    if (decoded is List) return {'items': decoded};
    return (decoded as Json?) ?? {};
  }

  Future<List<Json>> _list(String path, {Map<String, String>? query}) async =>
      [for (final i in (await _send('GET', path, query: query))['items'] as List) i as Json];

  Future<bool> _refresh() async {
    final t = _tokens;
    if (t == null) return false;
    try {
      final j = await _send('POST', '/auth/refresh', body: {'refreshToken': t.refreshToken}, retry: false);
      _setTokens(AuthTokens.fromJson(j));
      return true;
    } on ApiException {
      _setTokens(null);
      return false;
    }
  }

  @override
  Future<bool> restore(AuthTokens? tokens) async {
    _tokens = tokens;
    return tokens != null;
  }

  @override
  Future<AppConfig> config() async => AppConfig.fromJson(await _send('GET', '/config'));

  @override
  Future<void> requestOtp(String phone, OtpPurpose purpose) => _send('POST', '/auth/otp', body: {'phone': phone, 'purpose': purpose.wire});

  @override
  Future<String> verifyOtp(String phone, String code) async =>
      (await _send('POST', '/auth/otp/verify', body: {'phone': phone, 'code': code}))['verificationToken'] as String;

  @override
  Future<void> signup({required String verificationToken, required String firstName, required String lastName, String? email, required String pin}) async {
    final j = await _send('POST', '/auth/signup', body: {
      'verificationToken': verificationToken,
      'firstName': firstName,
      'lastName': lastName,
      'email': ?email,
      'pin': pin,
      'deviceName': 'Ruwa app',
    });
    _setTokens(AuthTokens.fromJson(j));
  }

  @override
  Future<void> login(String phone, String pin) async {
    final j = await _send('POST', '/auth/login', body: {'phone': phone, 'pin': pin, 'deviceName': 'Ruwa app'});
    _setTokens(AuthTokens.fromJson(j));
  }

  @override
  Future<void> resetPin(String verificationToken, String pin) =>
      _send('POST', '/auth/reset-pin', body: {'verificationToken': verificationToken, 'pin': pin});

  @override
  Future<void> logout() async {
    final t = _tokens;
    _setTokens(null);
    if (t != null) {
      try {
        await _send('POST', '/auth/logout', body: {'refreshToken': t.refreshToken}, retry: false);
      } on ApiException {
        // Signing out locally is what matters.
      }
    }
  }

  @override
  Future<Me> me() async => Me.fromJson(await _send('GET', '/me'));

  @override
  Future<KycResult> verifyBvn(String bvn, String dateOfBirth, {String? bankCode, String? accountNumber}) async => KycResult.fromJson(
      await _send('POST', '/kyc/bvn', body: {'bvn': bvn, 'dateOfBirth': dateOfBirth, 'bankCode': ?bankCode, 'accountNumber': ?accountNumber}));

  @override
  Future<List<Bank>> kycBanks() async => [for (final b in await _list('/kyc/banks')) Bank.fromJson(b)];

  @override
  Future<Wallet> wallet() async => Wallet.fromJson(await _send('GET', '/wallet'));

  @override
  Future<TxPage> transactions({String? before, int limit = 20}) async =>
      TxPage.fromJson(await _send('GET', '/transactions', query: {'limit': '$limit', 'before': ?before}));

  @override
  Future<Txn> transaction(String id) async => Txn.fromJson(await _send('GET', '/transactions/$id'));

  @override
  Future<List<Bank>> banks() async => [for (final b in await _list('/banks')) Bank.fromJson(b)];

  @override
  Future<String?> resolveAccount(String bankCode, String accountNumber) async {
    final j = await _send('POST', '/banks/resolve', body: {'bankCode': bankCode, 'accountNumber': accountNumber});
    return j['found'] == true ? j['accountName'] as String : null;
  }

  @override
  Future<List<Beneficiary>> beneficiaries() async => [for (final b in await _list('/beneficiaries')) Beneficiary.fromJson(b)];

  @override
  Future<FeeQuote> withdrawalFee(int amount) async => FeeQuote.fromJson(await _send('GET', '/fees/withdrawal', query: {'amount': '$amount'}));

  @override
  Future<Txn> withdraw({required String bankCode, required String accountNumber, required int amount, String? narration, required String pin, bool saveBeneficiary = true}) async =>
      Txn.fromJson(await _send('POST', '/withdrawals',
          idempotencyKey: _idempotencyKey(),
          body: {
            'bankCode': bankCode,
            'accountNumber': accountNumber,
            'amount': '$amount',
            if (narration != null && narration.isNotEmpty) 'narration': narration,
            'pin': pin,
            'saveBeneficiary': saveBeneficiary,
          }));

  @override
  Future<Recipient> lookupRecipient(String recipient) async => Recipient.fromJson(await _send('POST', '/transfers/lookup', body: {'recipient': recipient}));

  @override
  Future<Txn> transfer({required String recipient, required int amount, String? narration, required String pin}) async =>
      Txn.fromJson(await _send('POST', '/transfers', idempotencyKey: _idempotencyKey(), body: {
        'recipient': recipient,
        'amount': '$amount',
        if (narration != null && narration.isNotEmpty) 'narration': narration,
        'pin': pin,
      }));

  @override
  Future<List<Biller>> billers({String? category}) async =>
      [for (final b in await _list('/bills/billers', query: {'category': ?category})) Biller.fromJson(b)];

  @override
  Future<BillCustomer> validateBill(String billerId, String customerId) async =>
      BillCustomer.fromJson(await _send('POST', '/bills/validate', body: {'billerId': billerId, 'customerId': customerId}));

  @override
  Future<Txn> payBill({required String billerId, String? productId, required String customerId, int? amount, required String pin}) async =>
      Txn.fromJson(await _send('POST', '/bills/pay', idempotencyKey: _idempotencyKey(), body: {
        'billerId': billerId,
        'productId': ?productId,
        'customerId': customerId,
        if (amount != null) 'amount': '$amount',
        'pin': pin,
      }));

  @override
  Future<NotificationsPage> notifications() async => NotificationsPage.fromJson(await _send('GET', '/notifications'));

  @override
  Future<void> markAllRead() => _send('POST', '/notifications/read-all');

  @override
  Future<List<TicketSummary>> tickets() async => [for (final t in await _list('/support/tickets')) TicketSummary.fromJson(t)];

  @override
  Future<Ticket> ticket(String id) async => Ticket.fromJson(await _send('GET', '/support/tickets/$id'));

  @override
  Future<Ticket> createTicket({required String subject, required String message, String category = 'general', String? transactionId}) async =>
      Ticket.fromJson(await _send('POST', '/support/tickets',
          body: {'subject': subject, 'message': message, 'category': category, 'transactionId': ?transactionId}));

  @override
  Future<Ticket> reply(String ticketId, String body) async => Ticket.fromJson(await _send('POST', '/support/tickets/$ticketId/messages', body: {'body': body}));

  @override
  Future<Txn> sandboxFund(int amount) async => Txn.fromJson((await _send('POST', '/dev/fund', body: {'amount': '$amount'}))['transaction'] as Json);
}
