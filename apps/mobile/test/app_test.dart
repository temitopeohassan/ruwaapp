import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa/app.dart';
import 'package:ruwa/state.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<ProviderContainer> pumpApp(WidgetTester tester) async {
  SharedPreferences.setMockInitialValues({});
  final prefs = await SharedPreferences.getInstance();
  final api = DemoRuwaApi(latency: Duration.zero);
  final session = ValueNotifier<bool>(false);
  api.onTokens = (t) => session.value = t != null;
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  final container = ProviderContainer(
    retry: (_, _) => null,
    overrides: [prefsProvider.overrideWithValue(prefs), apiProvider.overrideWithValue(api), sessionProvider.overrideWithValue(session)],
  );
  addTearDown(container.dispose);
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const RuwaApp()));
  await tester.pumpAndSettle();
  return container;
}

void main() {
  testWidgets('starts signed out on the welcome screen', (tester) async {
    await pumpApp(tester);
    expect(find.text('Create an account'), findsOneWidget);
    expect(find.text('Explore the demo account'), findsOneWidget);
  });

  testWidgets('demo account shows the naira wallet, and the theme switch works', (tester) async {
    final container = await pumpApp(tester);
    await tester.tap(find.text('Explore the demo account'));
    await tester.pumpAndSettle();
    expect(find.text('Naira wallet'), findsOneWidget);
    expect(find.text('Recent activity'), findsOneWidget);

    await tester.tap(find.text('Account'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Dark'));
    await tester.pumpAndSettle();
    expect(container.read(themeModeProvider), ThemeMode.dark);
    expect(Theme.of(tester.element(find.text('Appearance'))).brightness, Brightness.dark);
  });
}
