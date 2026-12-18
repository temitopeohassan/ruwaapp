import 'package:ruwa_api/ruwa_api.dart';
import 'package:test/test.dart';

void main() {
  late DemoRuwaApi api;
  setUp(() async {
    api = DemoRuwaApi(latency: Duration.zero);
    await api.login('08031234567', DemoRuwaApi.demoPin);
  });

  test('rejects a wrong PIN on sign-in', () async {
    await api.logout();
    expect(() => api.login('08031234567', '0000'), throwsA(isA<ApiException>()));
  });

  test('transfer reduces balance and appears first in history', () async {
    final before = (await api.wallet()).naira;
    final t = await api.transfer(recipient: '@emeka', amount: 250000, pin: DemoRuwaApi.demoPin);
    expect(t.status, TxStatus.successful);
    expect((await api.wallet()).naira, before - 250000);
    expect((await api.transactions()).items.first.id, t.id);
  });

  test('wrong transaction PIN is refused and nothing moves', () async {
    final before = (await api.wallet()).naira;
    await expectLater(api.transfer(recipient: '@emeka', amount: 10000, pin: '1111'), throwsA(isA<ApiException>().having((e) => e.code, 'code', 'WRONG_PIN')));
    expect((await api.wallet()).naira, before);
  });

  test('withdrawal charges the fee; a failing account refunds', () async {
    final before = (await api.wallet()).naira;
    final ok = await api.withdraw(bankCode: '058', accountNumber: '0123456789', amount: 1000000, pin: DemoRuwaApi.demoPin);
    expect(ok.fee, 2500);
    expect((await api.wallet()).naira, before - 1002500);
    final failed = await api.withdraw(bankCode: '058', accountNumber: '0123456713', amount: 100000, pin: DemoRuwaApi.demoPin);
    expect(failed.status, TxStatus.failed);
    expect((await api.wallet()).naira, before - 1002500);
  });

  test('electricity payments return a token', () async {
    final t = await api.payBill(billerId: 'electricity-ikedc', productId: 'prepaid', customerId: '45012345678', amount: 500000, pin: DemoRuwaApi.demoPin);
    expect(t.token, matches(RegExp(r'^\d{4}(-\d{4}){4}$')));
  });

  test('model parsing matches the API wire format', () {
    final t = Txn.fromJson({
      'id': 'x',
      'type': 'bill_payment',
      'status': 'successful',
      'amount': '100000',
      'fee': '0',
      'reference': 'RW-1',
      'narration': 'MTN Data',
      'counterparty': {'category': 'data'},
      'metadata': {},
      'createdAt': '2026-12-18T09:00:00.000Z',
    });
    expect(t.amount, 100000);
    expect(t.typeLabel, 'Data');
  });
}
