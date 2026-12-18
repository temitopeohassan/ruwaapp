import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app.dart';
import 'state.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final prefs = await SharedPreferences.getInstance();
  final store = TokenStore(prefs);
  final RuwaApi api = apiBaseUrl.isEmpty ? DemoRuwaApi() : HttpRuwaApi(apiBaseUrl);

  final signedIn = ValueNotifier<bool>(await api.restore(await store.read()));
  api.onTokens = (tokens) {
    store.write(tokens);
    signedIn.value = tokens != null;
  };

  runApp(ProviderScope(
    // Do not retry failed requests automatically; screens offer "Try again".
    retry: (_, _) => null,
    overrides: [
      prefsProvider.overrideWithValue(prefs),
      apiProvider.overrideWithValue(api),
      sessionProvider.overrideWithValue(signedIn),
    ],
    child: const RuwaApp(),
  ));
}
