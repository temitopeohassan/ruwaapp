import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa/screens/kyc.dart';
import 'package:ruwa/state.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

/// Answers BVN checks later, the way the API does with a real provider.
class _SlowKycApi extends DemoRuwaApi {
  _SlowKycApi() : super(latency: Duration.zero);

  String? status;
  String? reason;
  ({String bvn, String? bankCode, String? accountNumber})? sent;

  @override
  Future<AppConfig> config() async => AppConfig(
        features: const {},
        sandbox: false,
        supportEmail: '',
        supportPhone: '',
        supportHours: '',
        howYourMoneyIsHeld: '',
        kycNeedsBankAccount: true,
      );

  @override
  Future<Me> me() async => Me(
        id: 'u1',
        phone: '+2348031110001',
        firstName: 'Ada',
        lastName: 'Obi',
        kycTier: status == 'verified' ? 1 : 0,
        kycLabel: '',
        status: 'active',
        bvnStatus: status,
        bvnReason: reason,
        limits: Limits(dailyDebit: 0, usedToday: 0),
      );

  @override
  Future<KycResult> verifyBvn(String bvn, String dateOfBirth, {String? bankCode, String? accountNumber}) async {
    sent = (bvn: bvn, bankCode: bankCode, accountNumber: accountNumber);
    status = 'pending';
    return KycResult(status: 'pending');
  }
}

Future<_SlowKycApi> _open(WidgetTester tester, {String? status}) async {
  final api = _SlowKycApi()..status = status;
  tester.view.physicalSize = const Size(1170, 3600);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  final container = ProviderContainer(retry: (_, _) => null, overrides: [apiProvider.overrideWithValue(api)]);
  addTearDown(container.dispose);
  final router = GoRouter(routes: [GoRoute(path: '/', builder: (_, _) => const KycScreen())]);
  await tester.pumpWidget(UncontrolledProviderScope(
    container: container,
    child: MaterialApp.router(theme: RuwaTheme.light(), routerConfig: router),
  ));
  await tester.pumpAndSettle();
  return api;
}

Future<void> _submit(WidgetTester tester) async {
  await tester.tap(find.text('Verify'));
  await tester.pump();
}

Future<void> _answer(WidgetTester tester, _SlowKycApi api, String status, [String? reason]) async {
  api
    ..status = status
    ..reason = reason;
  await tester.pump(const Duration(seconds: 5));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('asks for a linked bank account, waits, then shows the result', (tester) async {
    final api = await _open(tester);
    await tester.enterText(find.widgetWithText(TextField, 'BVN'), '22212345678');
    await tester.tap(find.text('Choose a date'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();

    await _submit(tester);
    expect(api.sent, isNull, reason: 'no bank chosen yet');

    await tester.enterText(find.widgetWithText(TextField, 'Bank'), 'Zenith');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Zenith Bank').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'Account number'), '0123456789');
    await _submit(tester);
    await tester.pumpAndSettle();
    expect(api.sent, (bvn: '22212345678', bankCode: '057', accountNumber: '0123456789'));
    expect(find.text('Checking your BVN'), findsOneWidget);

    await _answer(tester, api, 'rejected', 'Account name or BVN is incorrect');
    expect(find.text('Account name or BVN is incorrect'), findsOneWidget);
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('0123456789'), findsOneWidget, reason: 'keeps what was typed');

    await _submit(tester);
    await tester.pumpAndSettle();
    expect(find.text('Checking your BVN'), findsOneWidget);
    await _answer(tester, api, 'verified');
    expect(find.text('You’re verified'), findsOneWidget);
  });

  testWidgets('coming back during a check shows it is still running', (tester) async {
    final api = await _open(tester, status: 'pending');
    expect(find.text('Checking your BVN'), findsOneWidget);
    await _answer(tester, api, 'verified');
    expect(find.text('You’re verified'), findsOneWidget);
  });
}
