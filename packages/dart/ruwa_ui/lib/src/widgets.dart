import 'package:material_ui/material_ui.dart';
import 'package:ruwa_money/ruwa_money.dart';

import 'theme.dart';

/// The Ruwa mark: an "R" on a Dark Orange tile.
class RuwaLogo extends StatelessWidget {
  const RuwaLogo({super.key, this.size = 40});
  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: RuwaColors.darkOrange, borderRadius: BorderRadius.circular(size * 0.28)),
      child: Text(
        'R',
        style: TextStyle(color: RuwaColors.forestDeep, fontSize: size * 0.58, fontWeight: FontWeight.w900, height: 1),
      ),
    );
  }
}

/// Money in naira, with the kobo de-emphasised.
class MoneyText extends StatelessWidget {
  const MoneyText(this.kobo, {super.key, this.style, this.hidden = false, this.sign = false, this.color});
  final int kobo;
  final TextStyle? style;
  final bool hidden;
  final bool sign;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final base = (style ?? DefaultTextStyle.of(context).style).copyWith(
      color: color,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
    if (hidden) return Text('₦ ••••••', style: base);
    final full = formatMoney(kobo.abs());
    final dot = full.lastIndexOf('.');
    final prefix = sign ? (kobo < 0 ? '−' : '+') : (kobo < 0 ? '−' : '');
    return Text.rich(
      TextSpan(children: [
        TextSpan(text: '$prefix${full.substring(0, dot)}'),
        TextSpan(text: full.substring(dot), style: base.copyWith(fontSize: (base.fontSize ?? 14) * 0.62)),
      ]),
      style: base,
    );
  }
}

/// Four dots that fill as the PIN is entered.
class PinDots extends StatelessWidget {
  const PinDots({super.key, required this.length, this.max = 4, this.error = false});
  final int length;
  final int max;
  final bool error;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        for (var i = 0; i < max; i++)
          AnimatedContainer(
            duration: const Duration(milliseconds: 150),
            margin: const EdgeInsets.symmetric(horizontal: 10),
            width: 16,
            height: 16,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: error ? c.error : (i < length ? c.primary : Colors.transparent),
              border: Border.all(color: error ? c.error : (i < length ? c.primary : c.outline), width: 2),
            ),
          ),
      ],
    );
  }
}

/// Numeric keypad for PINs and amounts.
class PinPad extends StatelessWidget {
  const PinPad({super.key, required this.onDigit, required this.onBackspace, this.extra});
  final ValueChanged<String> onDigit;
  final VoidCallback onBackspace;

  /// Optional bottom-left key, such as a decimal point.
  final Widget? extra;

  @override
  Widget build(BuildContext context) {
    Widget key(Widget child, VoidCallback? onTap, {String? label}) => Expanded(
          child: Semantics(
            button: true,
            label: label,
            child: InkWell(
              borderRadius: BorderRadius.circular(40),
              onTap: onTap,
              child: SizedBox(height: 64, child: Center(child: child)),
            ),
          ),
        );
    Widget digit(String d) => key(Text(d, style: context.text.headlineSmall?.copyWith(fontWeight: FontWeight.w500)), () => onDigit(d), label: d);
    return Column(
      children: [
        for (final row in const [
          ['1', '2', '3'],
          ['4', '5', '6'],
          ['7', '8', '9'],
        ])
          Row(children: [for (final d in row) digit(d)]),
        Row(children: [
          extra != null ? Expanded(child: extra!) : const Spacer(),
          digit('0'),
          key(Icon(Icons.backspace_outlined, color: context.colors.onSurfaceVariant), onBackspace, label: 'Delete'),
        ]),
      ],
    );
  }
}

/// Status chip with an icon and a word, never colour alone.
class StatusPill extends StatelessWidget {
  const StatusPill({super.key, required this.label, required this.kind});
  final String label;
  final StatusKind kind;

  @override
  Widget build(BuildContext context) {
    final p = context.ruwa;
    final c = context.colors;
    final (fg, bg, icon) = switch (kind) {
      StatusKind.good => (p.success, c.secondaryContainer.withValues(alpha: 0.7), Icons.check_circle_rounded),
      StatusKind.pending => (p.warning, c.primaryContainer.withValues(alpha: 0.6), Icons.schedule_rounded),
      StatusKind.bad => (c.error, c.errorContainer, Icons.cancel_rounded),
      StatusKind.neutral => (c.onSurfaceVariant, c.surfaceContainerHigh, Icons.info_rounded),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 15, color: fg),
        const SizedBox(width: 5),
        Text(label, style: TextStyle(color: fg, fontWeight: FontWeight.w600, fontSize: 12.5)),
      ]),
    );
  }
}

enum StatusKind { good, pending, bad, neutral }

class SectionTitle extends StatelessWidget {
  const SectionTitle(this.title, {super.key, this.action});
  final String title;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 8, 4, 8),
      child: Row(children: [
        Expanded(child: Text(title, style: context.text.titleMedium)),
        ?action,
      ]),
    );
  }
}

/// Round icon on a tinted circle, used for actions and transaction rows.
class IconBadge extends StatelessWidget {
  const IconBadge({super.key, required this.icon, required this.color, required this.background, this.size = 44});
  final IconData icon;
  final Color color;
  final Color background;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: background, shape: BoxShape.circle),
        child: Icon(icon, color: color, size: size * 0.5),
      );
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.message, this.action});
  final IconData icon;
  final String title;
  final String? message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 40),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        IconBadge(icon: icon, color: context.ruwa.greenInk, background: context.colors.secondaryContainer, size: 64),
        const SizedBox(height: 16),
        Text(title, style: context.text.titleMedium, textAlign: TextAlign.center),
        if (message != null) ...[
          const SizedBox(height: 6),
          Text(message!, style: context.text.bodyMedium?.copyWith(color: context.colors.onSurfaceVariant), textAlign: TextAlign.center),
        ],
        if (action != null) ...[const SizedBox(height: 20), action!],
      ]),
    );
  }
}

/// A rounded panel on the page background.
class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.padding = const EdgeInsets.all(16)});
  final Widget child;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => Card(child: Padding(padding: padding, child: child));
}
