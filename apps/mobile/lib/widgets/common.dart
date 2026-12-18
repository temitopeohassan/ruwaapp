import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:ruwa_money/ruwa_money.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

void showError(BuildContext context, Object error) {
  final message = error is ApiException ? error.message : 'Something went wrong. Try again.';
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message)));
}

void showInfo(BuildContext context, String message) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message)));
}

Future<void> copyText(BuildContext context, String value, String what) async {
  await Clipboard.setData(ClipboardData(text: value));
  if (context.mounted) showInfo(context, '$what copied');
}

String friendlyDay(DateTime d) {
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(d.year, d.month, d.day);
  if (day == today) return 'Today';
  if (day == today.subtract(const Duration(days: 1))) return 'Yesterday';
  return DateFormat('EEE d MMM').format(d);
}

String timeOf(DateTime d) => DateFormat('h:mm a').format(d);
String dateTimeOf(DateTime d) => DateFormat('d MMM yyyy, h:mm a').format(d);

/// Shows loading, error-with-retry, or the data.
class AsyncBody<T> extends StatelessWidget {
  const AsyncBody({super.key, required this.value, required this.builder, this.onRetry});
  final AsyncValue<T> value;
  final Widget Function(T data) builder;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return value.when(
      data: builder,
      loading: () => const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator())),
      error: (e, _) => Center(
        child: EmptyState(
          icon: Icons.wifi_off_rounded,
          title: 'Could not load this',
          message: e is ApiException ? e.message : 'Check your connection and try again.',
          action: onRetry == null ? null : OutlinedButton(onPressed: onRetry, child: const Text('Try again')),
        ),
      ),
    );
  }
}

(IconData, Color, Color) txVisual(BuildContext context, Txn t) {
  final c = context.colors;
  final p = context.ruwa;
  if (t.status == TxStatus.failed) return (Icons.close_rounded, c.error, c.errorContainer);
  return switch (t.type) {
    TxType.deposit || TxType.transferIn => (Icons.south_west_rounded, p.greenInk, c.secondaryContainer),
    TxType.withdrawal => (Icons.account_balance_rounded, p.orangeInk, c.primaryContainer),
    TxType.transferOut => (Icons.north_east_rounded, p.orangeInk, c.primaryContainer),
    TxType.billPayment => (
        switch (t.billCategory) {
          'airtime' => Icons.phone_iphone_rounded,
          'data' => Icons.wifi_rounded,
          'electricity' => Icons.bolt_rounded,
          'tv' => Icons.tv_rounded,
          _ => Icons.receipt_long_rounded,
        },
        p.orangeInk,
        c.primaryContainer
      ),
    TxType.reversal => (Icons.undo_rounded, c.onSurfaceVariant, c.surfaceContainerHigh),
  };
}

(String, StatusKind) txStatus(TxStatus s) => switch (s) {
      TxStatus.successful => ('Successful', StatusKind.good),
      TxStatus.pending => ('Processing', StatusKind.pending),
      TxStatus.failed => ('Failed · refunded', StatusKind.bad),
      TxStatus.reversed => ('Reversed', StatusKind.neutral),
    };

class TxTile extends StatelessWidget {
  const TxTile(this.t, {super.key, this.onTap});
  final Txn t;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final (icon, fg, bg) = txVisual(context, t);
    final muted = context.colors.onSurfaceVariant;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
        child: Row(children: [
          IconBadge(icon: icon, color: fg, background: bg),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(t.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.text.bodyLarge?.copyWith(fontWeight: FontWeight.w600)),
              const SizedBox(height: 2),
              Text(
                '${t.typeLabel} · ${timeOf(t.createdAt)}${t.status == TxStatus.pending ? ' · Processing' : ''}',
                style: context.text.bodySmall?.copyWith(color: muted),
              ),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            MoneyText(
              t.isCredit ? t.amount : -t.amount,
              sign: t.isCredit,
              style: context.text.bodyLarge?.copyWith(
                fontWeight: FontWeight.w600,
                decoration: t.status == TxStatus.failed ? TextDecoration.lineThrough : null,
              ),
              color: t.isCredit ? context.ruwa.credit : null,
            ),
            if (t.status == TxStatus.failed) Text('Refunded', style: context.text.bodySmall?.copyWith(color: context.colors.error)),
          ]),
        ]),
      ),
    );
  }
}

/// Asks for the 4-digit transaction PIN. Returns null if dismissed.
Future<String?> askPin(BuildContext context, {required String title, Widget? summary}) {
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => _PinSheet(title: title, summary: summary),
  );
}

class _PinSheet extends StatefulWidget {
  const _PinSheet({required this.title, this.summary});
  final String title;
  final Widget? summary;

  @override
  State<_PinSheet> createState() => _PinSheetState();
}

class _PinSheetState extends State<_PinSheet> {
  String pin = '';

  void _digit(String d) {
    if (pin.length >= 4) return;
    setState(() => pin += d);
    if (pin.length == 4) Future.delayed(const Duration(milliseconds: 120), () => mounted ? Navigator.pop(context, pin) : null);
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Text(widget.title, style: context.text.titleLarge, textAlign: TextAlign.center),
        if (widget.summary != null) ...[const SizedBox(height: 16), widget.summary!],
        const SizedBox(height: 20),
        Text('Enter your 4-digit PIN', style: context.text.bodyMedium?.copyWith(color: context.colors.onSurfaceVariant)),
        const SizedBox(height: 16),
        PinDots(length: pin.length),
        const SizedBox(height: 16),
        PinPad(onDigit: _digit, onBackspace: () => setState(() => pin = pin.isEmpty ? pin : pin.substring(0, pin.length - 1))),
      ]),
    );
  }
}

/// Label/value row for summaries and receipts.
class InfoRow extends StatelessWidget {
  const InfoRow(this.label, this.value, {super.key, this.onCopy, this.bold = false});
  final String label;
  final String value;
  final VoidCallback? onCopy;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 120, child: Text(label, style: context.text.bodyMedium?.copyWith(color: context.colors.onSurfaceVariant))),
        Expanded(
          child: Text(value, textAlign: TextAlign.right, style: context.text.bodyMedium?.copyWith(fontWeight: bold ? FontWeight.w700 : FontWeight.w500)),
        ),
        if (onCopy != null)
          Padding(
            padding: const EdgeInsets.only(left: 6),
            child: InkWell(onTap: onCopy, child: Icon(Icons.copy_rounded, size: 18, color: context.ruwa.orangeInk)),
          ),
      ]),
    );
  }
}

/// Naira amount input.
class AmountField extends StatelessWidget {
  const AmountField({super.key, required this.controller, this.label = 'Amount', this.helper, this.onChanged, this.enabled = true});
  final TextEditingController controller;
  final String label;
  final String? helper;
  final ValueChanged<String>? onChanged;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: controller,
      enabled: enabled,
      onChanged: onChanged,
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d.,]'))],
      style: context.text.headlineSmall?.copyWith(fontWeight: FontWeight.w700),
      decoration: InputDecoration(labelText: label, prefixText: '₦ ', helperText: helper),
    );
  }
}

String naira(int kobo) => formatMoney(kobo);

/// A small strip that marks demo/sandbox builds so no one mistakes them for real money.
class DemoRibbon extends ConsumerWidget {
  const DemoRibbon({super.key, required this.isDemo});
  final bool isDemo;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: context.colors.primaryContainer, borderRadius: BorderRadius.circular(20)),
      child: Text(
        isDemo ? 'Demo · no real money' : 'Sandbox',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: context.text.labelSmall?.copyWith(color: context.colors.onPrimaryContainer, fontWeight: FontWeight.w700),
      ),
    );
  }
}
