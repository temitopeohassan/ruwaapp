import 'package:ruwa_money/ruwa_money.dart';
import 'package:test/test.dart';

void main() {
  test('formats kobo', () {
    expect(formatMoney(125050), '₦1,250.50');
    expect(formatMoney(0), '₦0.00');
    expect(formatMoney(-5), '-₦0.05');
    expect(formatMoney(100000000, currency: 'USD'), r'$1,000,000.00');
    expect(formatMoney(2500000, showKobo: false), '₦25,000');
  });

  test('compact', () {
    expect(formatMoneyCompact(125000000), '₦1.3m');
    expect(formatMoneyCompact(8500000), '₦85k');
  });

  test('parses input', () {
    expect(parseMoney('1,250.50'), 125050);
    expect(parseMoney('₦300'), 30000);
    expect(parseMoney('0.5'), 50);
    expect(parseMoney('1.234'), isNull);
    expect(parseMoney('abc'), isNull);
    expect(parseMoney(''), isNull);
  });

  test('reads API amounts', () {
    expect(koboFromJson('2500'), 2500);
    expect(koboFromJson(2500), 2500);
  });
}
