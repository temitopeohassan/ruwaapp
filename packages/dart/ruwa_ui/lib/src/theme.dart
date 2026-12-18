import 'package:material_ui/material_ui.dart';

/// Ruwa brand colours. Dark Orange (#FF8C00) leads; Dark Green (#006400) anchors.
abstract final class RuwaColors {
  static const darkOrange = Color(0xFFFF8C00);
  static const darkGreen = Color(0xFF006400);

  // Supporting steps chosen per mode so text keeps at least 4.5:1 contrast.
  static const orangeInkLight = Color(0xFFB35900);
  static const orangeInkDark = Color(0xFFFFA733);
  static const greenInkDark = Color(0xFF5CC277);
  static const onOrange = Color(0xFF1C1100);

  static const forestDeep = Color(0xFF003D12);
  static const forestNight = Color(0xFF0A2E14);

  static const success = Color(0xFF1F7A3A);
  static const successDark = Color(0xFF5CC277);
  static const warning = Color(0xFFA15C00);
  static const warningDark = Color(0xFFFFB547);
}

/// Extra semantic colours that ColorScheme does not cover.
@immutable
class RuwaPalette extends ThemeExtension<RuwaPalette> {
  const RuwaPalette({
    required this.orangeInk,
    required this.greenInk,
    required this.success,
    required this.warning,
    required this.balanceCardStart,
    required this.balanceCardEnd,
    required this.credit,
  });

  /// Orange that is legible as text on the page background.
  final Color orangeInk;

  /// Green that is legible as text on the page background.
  final Color greenInk;
  final Color success;
  final Color warning;
  final Color balanceCardStart;
  final Color balanceCardEnd;

  /// Colour for incoming money amounts.
  final Color credit;

  static const light = RuwaPalette(
    orangeInk: RuwaColors.orangeInkLight,
    greenInk: RuwaColors.darkGreen,
    success: RuwaColors.success,
    warning: RuwaColors.warning,
    balanceCardStart: RuwaColors.darkGreen,
    balanceCardEnd: RuwaColors.forestDeep,
    credit: RuwaColors.success,
  );

  static const dark = RuwaPalette(
    orangeInk: RuwaColors.orangeInkDark,
    greenInk: RuwaColors.greenInkDark,
    success: RuwaColors.successDark,
    warning: RuwaColors.warningDark,
    balanceCardStart: Color(0xFF0B5A1F),
    balanceCardEnd: RuwaColors.forestNight,
    credit: RuwaColors.successDark,
  );

  @override
  RuwaPalette copyWith() => this;

  @override
  RuwaPalette lerp(ThemeExtension<RuwaPalette>? other, double t) {
    if (other is! RuwaPalette) return this;
    return RuwaPalette(
      orangeInk: Color.lerp(orangeInk, other.orangeInk, t)!,
      greenInk: Color.lerp(greenInk, other.greenInk, t)!,
      success: Color.lerp(success, other.success, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      balanceCardStart: Color.lerp(balanceCardStart, other.balanceCardStart, t)!,
      balanceCardEnd: Color.lerp(balanceCardEnd, other.balanceCardEnd, t)!,
      credit: Color.lerp(credit, other.credit, t)!,
    );
  }
}

extension RuwaThemeContext on BuildContext {
  RuwaPalette get ruwa => Theme.of(this).extension<RuwaPalette>()!;
  ColorScheme get colors => Theme.of(this).colorScheme;
  TextTheme get text => Theme.of(this).textTheme;
}

abstract final class RuwaTheme {
  static const _lightScheme = ColorScheme(
    brightness: Brightness.light,
    primary: RuwaColors.darkOrange,
    onPrimary: RuwaColors.onOrange,
    primaryContainer: Color(0xFFFFE3BF),
    onPrimaryContainer: Color(0xFF4A2600),
    secondary: RuwaColors.darkGreen,
    onSecondary: Colors.white,
    secondaryContainer: Color(0xFFD6EED6),
    onSecondaryContainer: Color(0xFF002200),
    tertiary: RuwaColors.orangeInkLight,
    onTertiary: Colors.white,
    error: Color(0xFFB42318),
    onError: Colors.white,
    errorContainer: Color(0xFFFDE8E6),
    onErrorContainer: Color(0xFF5C0F09),
    surface: Color(0xFFF6F7F3),
    onSurface: Color(0xFF15201A),
    onSurfaceVariant: Color(0xFF5A665E),
    surfaceContainerLowest: Colors.white,
    surfaceContainerLow: Colors.white,
    surfaceContainer: Color(0xFFF0F2EC),
    surfaceContainerHigh: Color(0xFFE9ECE5),
    surfaceContainerHighest: Color(0xFFE2E6DE),
    outline: Color(0xFFC3CBC0),
    outlineVariant: Color(0xFFE1E5DC),
    inverseSurface: Color(0xFF15201A),
    onInverseSurface: Color(0xFFEFF3EF),
    inversePrimary: RuwaColors.orangeInkLight,
    shadow: Colors.black,
    scrim: Colors.black,
    surfaceTint: Colors.transparent,
  );

  static const _darkScheme = ColorScheme(
    brightness: Brightness.dark,
    primary: RuwaColors.darkOrange,
    onPrimary: RuwaColors.onOrange,
    primaryContainer: Color(0xFF4A2A00),
    onPrimaryContainer: Color(0xFFFFD9A8),
    secondary: RuwaColors.greenInkDark,
    onSecondary: Color(0xFF00210A),
    secondaryContainer: Color(0xFF123D1E),
    onSecondaryContainer: Color(0xFFBEEBC8),
    tertiary: RuwaColors.orangeInkDark,
    onTertiary: RuwaColors.onOrange,
    error: Color(0xFFFF7B6E),
    onError: Color(0xFF3A0A05),
    errorContainer: Color(0xFF3A1714),
    onErrorContainer: Color(0xFFFFDAD5),
    surface: Color(0xFF0C100D),
    onSurface: Color(0xFFE7EDE8),
    onSurfaceVariant: Color(0xFF9AA89F),
    surfaceContainerLowest: Color(0xFF080B09),
    surfaceContainerLow: Color(0xFF141A16),
    surfaceContainer: Color(0xFF18201A),
    surfaceContainerHigh: Color(0xFF1E2720),
    surfaceContainerHighest: Color(0xFF263028),
    outline: Color(0xFF3F4B42),
    outlineVariant: Color(0xFF27322A),
    inverseSurface: Color(0xFFE7EDE8),
    onInverseSurface: Color(0xFF15201A),
    inversePrimary: RuwaColors.orangeInkLight,
    shadow: Colors.black,
    scrim: Colors.black,
    surfaceTint: Colors.transparent,
  );

  static ThemeData light() => _build(_lightScheme, RuwaPalette.light);
  static ThemeData dark() => _build(_darkScheme, RuwaPalette.dark);

  static ThemeData _build(ColorScheme scheme, RuwaPalette palette) {
    final base = ThemeData(colorScheme: scheme, useMaterial3: true, brightness: scheme.brightness);
    final text = base.textTheme.apply(bodyColor: scheme.onSurface, displayColor: scheme.onSurface);
    final radius = BorderRadius.circular(14);
    return base.copyWith(
      scaffoldBackgroundColor: scheme.surface,
      extensions: [palette],
      textTheme: text.copyWith(
        headlineMedium: text.headlineMedium?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -0.5),
        headlineSmall: text.headlineSmall?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -0.3),
        titleLarge: text.titleLarge?.copyWith(fontWeight: FontWeight.w600),
        titleMedium: text.titleMedium?.copyWith(fontWeight: FontWeight.w600),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: scheme.surface,
        foregroundColor: scheme.onSurface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: text.titleLarge?.copyWith(fontWeight: FontWeight.w600),
      ),
      cardTheme: CardThemeData(
        color: scheme.surfaceContainerLow,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: BorderSide(color: scheme.outlineVariant)),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: scheme.primary,
          foregroundColor: scheme.onPrimary,
          minimumSize: const Size.fromHeight(54),
          shape: RoundedRectangleBorder(borderRadius: radius),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: scheme.onSurface,
          minimumSize: const Size.fromHeight(54),
          side: BorderSide(color: scheme.outline),
          shape: RoundedRectangleBorder(borderRadius: radius),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(foregroundColor: palette.orangeInk, textStyle: const TextStyle(fontWeight: FontWeight.w600)),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: scheme.surfaceContainerLow,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
        border: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: scheme.outlineVariant)),
        enabledBorder: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: scheme.outlineVariant)),
        focusedBorder: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: scheme.primary, width: 2)),
        errorBorder: OutlineInputBorder(borderRadius: radius, borderSide: BorderSide(color: scheme.error)),
        labelStyle: TextStyle(color: scheme.onSurfaceVariant),
        floatingLabelStyle: TextStyle(color: palette.orangeInk),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: scheme.surfaceContainerLow,
        indicatorColor: scheme.secondaryContainer,
        surfaceTintColor: Colors.transparent,
        height: 68,
        labelTextStyle: WidgetStateProperty.resolveWith(
          (s) => TextStyle(fontSize: 12, fontWeight: s.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w500),
        ),
        iconTheme: WidgetStateProperty.resolveWith(
          (s) => IconThemeData(color: s.contains(WidgetState.selected) ? scheme.onSecondaryContainer : scheme.onSurfaceVariant),
        ),
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: SegmentedButton.styleFrom(
          selectedBackgroundColor: scheme.secondary,
          selectedForegroundColor: scheme.onSecondary,
          side: BorderSide(color: scheme.outlineVariant),
        ),
      ),
      switchTheme: SwitchThemeData(
        trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? scheme.secondary : null),
      ),
      dividerTheme: DividerThemeData(color: scheme.outlineVariant, space: 1),
      snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, shape: RoundedRectangleBorder(borderRadius: radius)),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: scheme.surfaceContainerLow,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      ),
      listTileTheme: ListTileThemeData(iconColor: scheme.onSurfaceVariant),
    );
  }
}
