/// Money helpers for Ruwa. Amounts are always whole kobo (minor units) held
/// in an [int]; doubles are never used for money.
library;

const _symbols = {'NGN': '₦', 'USD': r'$'};

/// Formats kobo for display: `125050` → `₦1,250.50`.
String formatMoney(int minor, {String currency = 'NGN', bool showKobo = true}) {
  final symbol = _symbols[currency] ?? '$currency ';
  final negative = minor < 0;
  final abs = minor.abs();
  final whole = _group((abs ~/ 100).toString());
  final kobo = (abs % 100).toString().padLeft(2, '0');
  return '${negative ? '-' : ''}$symbol$whole${showKobo ? '.$kobo' : ''}';
}

/// Short form for tight spaces: ₦1.2m, ₦850k, ₦450.
String formatMoneyCompact(int minor, {String currency = 'NGN'}) {
  final symbol = _symbols[currency] ?? '$currency ';
  final major = minor / 100;
  if (major.abs() >= 1e9) return '$symbol${(major / 1e9).toStringAsFixed(1)}bn';
  if (major.abs() >= 1e6) return '$symbol${(major / 1e6).toStringAsFixed(1)}m';
  if (major.abs() >= 1e3) return '$symbol${(major / 1e3).round()}k';
  return '$symbol${major.round()}';
}

/// Parses user input such as `1,250.50` or `₦300` into kobo.
/// Returns null if the text is not a valid amount.
int? parseMoney(String input) {
  final cleaned = input.replaceAll(RegExp(r'[,\s₦$]'), '');
  final match = RegExp(r'^(\d{1,13})(?:\.(\d{1,2}))?$').firstMatch(cleaned);
  if (match == null) return null;
  final whole = int.parse(match.group(1)!);
  final frac = (match.group(2) ?? '').padRight(2, '0');
  return whole * 100 + int.parse(frac);
}

/// Parses an API amount (a string or number of kobo).
int koboFromJson(Object? value) => switch (value) {
      int v => v,
      String v => int.parse(v),
      num v => v.toInt(),
      _ => 0,
    };

String _group(String digits) {
  final buf = StringBuffer();
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) buf.write(',');
    buf.write(digits[i]);
  }
  return buf.toString();
}
