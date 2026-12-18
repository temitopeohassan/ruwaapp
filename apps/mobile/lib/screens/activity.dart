import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';

enum _Filter { all, moneyIn, moneyOut, bills }

class ActivityTab extends ConsumerStatefulWidget {
  const ActivityTab({super.key});

  @override
  ConsumerState<ActivityTab> createState() => _ActivityTabState();
}

class _ActivityTabState extends ConsumerState<ActivityTab> {
  _Filter filter = _Filter.all;

  bool _keep(Txn t) => switch (filter) {
        _Filter.all => true,
        _Filter.moneyIn => t.isCredit,
        _Filter.moneyOut => !t.isCredit && t.type != TxType.billPayment,
        _Filter.bills => t.type == TxType.billPayment,
      };

  @override
  Widget build(BuildContext context) {
    final activity = ref.watch(activityProvider);
    return SafeArea(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(padding: const EdgeInsets.fromLTRB(20, 16, 20, 8), child: Text('Activity', style: context.text.headlineSmall)),
        SizedBox(
          height: 44,
          child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 20), children: [
            for (final (f, label) in [(_Filter.all, 'All'), (_Filter.moneyIn, 'Money in'), (_Filter.moneyOut, 'Money out'), (_Filter.bills, 'Bills')])
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(label),
                  selected: filter == f,
                  onSelected: (_) => setState(() => filter = f),
                  selectedColor: context.colors.secondary,
                  labelStyle: TextStyle(color: filter == f ? context.colors.onSecondary : null, fontWeight: FontWeight.w600),
                  showCheckmark: false,
                ),
              ),
          ]),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: () async => ref.refresh(activityProvider.future),
            child: AsyncBody(
              value: activity,
              onRetry: () => ref.invalidate(activityProvider),
              builder: (page) {
                final items = page.items.where(_keep).toList();
                if (items.isEmpty) {
                  return ListView(children: const [EmptyState(icon: Icons.receipt_long_rounded, title: 'Nothing here yet')]);
                }
                final groups = <String, List<Txn>>{};
                for (final t in items) {
                  groups.putIfAbsent(friendlyDay(t.createdAt), () => []).add(t);
                }
                return ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 24), children: [
                  for (final e in groups.entries) ...[
                    Padding(
                      padding: const EdgeInsets.fromLTRB(4, 12, 4, 6),
                      child: Text(e.key, style: context.text.labelLarge?.copyWith(color: context.colors.onSurfaceVariant)),
                    ),
                    Panel(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                      child: Column(children: [for (final t in e.value) TxTile(t, onTap: () => context.push('/tx/${t.id}', extra: t))]),
                    ),
                  ],
                ]);
              },
            ),
          ),
        ),
      ]),
    );
  }
}

class ReceiptScreen extends ConsumerWidget {
  const ReceiptScreen({super.key, required this.id, this.initial});
  final String id;
  final Txn? initial;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final value = initial != null ? AsyncValue.data(initial!) : ref.watch(txnProvider(id));
    return Scaffold(
      appBar: AppBar(title: const Text('Receipt')),
      body: AsyncBody(
        value: value,
        onRetry: () => ref.invalidate(txnProvider(id)),
        builder: (t) {
          final (icon, fg, bg) = txVisual(context, t);
          final (statusLabel, statusKind) = txStatus(t.status);
          final cp = t.counterparty;
          return ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 24), children: [
            Panel(
              padding: const EdgeInsets.fromLTRB(20, 24, 20, 20),
              child: Column(children: [
                IconBadge(icon: icon, color: fg, background: bg, size: 64),
                const SizedBox(height: 14),
                Text(t.typeLabel, style: context.text.bodyMedium?.copyWith(color: context.colors.onSurfaceVariant)),
                const SizedBox(height: 4),
                MoneyText(t.isCredit ? t.amount : -t.amount, sign: t.isCredit, style: context.text.headlineMedium?.copyWith(fontSize: 34)),
                const SizedBox(height: 10),
                StatusPill(label: statusLabel, kind: statusKind),
                if (t.failureReason != null) ...[
                  const SizedBox(height: 10),
                  Text('${t.failureReason}. The money is back in your wallet.', textAlign: TextAlign.center, style: context.text.bodySmall),
                ],
              ]),
            ),
            if (t.token != null) ...[
              const SizedBox(height: 14),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(color: context.colors.primaryContainer, borderRadius: BorderRadius.circular(18)),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Electricity token', style: context.text.labelLarge?.copyWith(color: context.colors.onPrimaryContainer)),
                  const SizedBox(height: 6),
                  Row(children: [
                    Expanded(
                      child: Text(t.token!,
                          style: context.text.titleLarge?.copyWith(color: context.colors.onPrimaryContainer, fontWeight: FontWeight.w800, letterSpacing: 1)),
                    ),
                    IconButton(
                      tooltip: 'Copy token',
                      onPressed: () => copyText(context, t.token!, 'Token'),
                      icon: Icon(Icons.copy_rounded, color: context.colors.onPrimaryContainer),
                    ),
                  ]),
                ]),
              ),
            ],
            const SizedBox(height: 14),
            Panel(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Column(children: [
                if (t.type == TxType.billPayment) ...[
                  InfoRow('Biller', '${cp['biller'] ?? t.narration}'),
                  InfoRow('Customer', '${cp['customerId']}${cp['name'] != null ? '\n${cp['name']}' : ''}'),
                ] else if (cp['name'] != null)
                  InfoRow(t.isCredit ? 'From' : 'To', '${cp['name']}'),
                if (cp['bank'] != null) InfoRow('Bank', '${cp['bank']}'),
                if (cp['accountNumber'] != null) InfoRow('Account', '${cp['accountNumber']}'),
                if (cp['tag'] != null) InfoRow('Ruwa tag', '@${cp['tag']}'),
                if (t.narration != null && t.type != TxType.billPayment) InfoRow('Note', t.narration!),
                if (t.fee > 0) InfoRow('Fee', naira(t.fee)),
                if (t.fee > 0) InfoRow('Total', naira(t.amount + t.fee), bold: true),
                InfoRow('Date', dateTimeOf(t.createdAt)),
                InfoRow('Reference', t.reference, onCopy: () => copyText(context, t.reference, 'Reference')),
              ]),
            ),
            const SizedBox(height: 20),
            OutlinedButton.icon(
              onPressed: () => context.push('/support/new', extra: t),
              icon: const Icon(Icons.support_agent_rounded),
              label: const Text('Report a problem'),
            ),
          ]);
        },
      ),
    );
  }
}
