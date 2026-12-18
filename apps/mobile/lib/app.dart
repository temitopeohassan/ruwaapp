import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import 'router.dart';
import 'state.dart';

class RuwaApp extends ConsumerStatefulWidget {
  const RuwaApp({super.key});

  @override
  ConsumerState<RuwaApp> createState() => _RuwaAppState();
}

class _RuwaAppState extends ConsumerState<RuwaApp> {
  late final router = buildRouter(ref);

  @override
  Widget build(BuildContext context) {
    return MaterialApp.router(
      title: 'Ruwa',
      debugShowCheckedModeBanner: false,
      theme: RuwaTheme.light(),
      darkTheme: RuwaTheme.dark(),
      themeMode: ref.watch(themeModeProvider),
      routerConfig: router,
    );
  }
}
