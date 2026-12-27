import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';

class AddMoneyScreen extends ConsumerStatefulWidget {
  const AddMoneyScreen({super.key});

  @override
  ConsumerState<AddMoneyScreen> createState() => _AddMoneyScreenState();
}

class _AddMoneyScreenState extends ConsumerState<AddMoneyScreen> {
  bool busy = false;

  Future<void> _simulate(int naira) async {
    setState(() => busy = true);
    try {
      await ref.read(apiProvider).sandboxFund(naira * 100);
      refreshMoney(ref);
      if (mounted) showInfo(context, '₦$naira added to your wallet');
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final wallet = ref.watch(walletProvider);
    final config = ref.watch(configProvider).value;
    return Scaffold(
      appBar: AppBar(title: const Text('Add money')),
      body: AsyncBody(
        value: wallet,
        onRetry: () => ref.invalidate(walletProvider),
        builder: (w) {
          final va = w.virtualAccount;
          if (!(config?.enabled('funding.bank') ?? true)) {
            return const EmptyState(
              icon: Icons.schedule_rounded,
              title: 'Adding money is not available yet',
              message: 'We’ll let you know as soon as you can add money to your wallet.',
            );
          }
          if (va == null && (ref.watch(meProvider).value?.isVerified ?? false)) {
            return const EmptyState(
              icon: Icons.hourglass_top_rounded,
              title: 'Setting up your account number',
              message: 'You’re verified. Your account number will show here in a few minutes.',
            );
          }
          if (va == null) {
            return EmptyState(
              icon: Icons.verified_user_rounded,
              title: 'Verify your BVN first',
              message: 'Once you are verified you get your own account number. Money sent to it lands in Ruwa straight away.',
              action: FilledButton(onPressed: () => context.pushReplacement('/kyc'), child: const Text('Verify my BVN')),
            );
          }
          return ListView(padding: const EdgeInsets.fromLTRB(20, 4, 20, 24), children: [
            Text('Transfer to your Ruwa account from any bank app. It usually arrives in seconds.',
                style: context.text.bodyLarge?.copyWith(color: context.colors.onSurfaceVariant)),
            const SizedBox(height: 18),
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(22),
                gradient: LinearGradient(colors: [context.ruwa.balanceCardStart, context.ruwa.balanceCardEnd]),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(va.bankName, style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w500)),
                const SizedBox(height: 10),
                Row(children: [
                  Expanded(
                    child: Text(va.accountNumber,
                        style: const TextStyle(color: Colors.white, fontSize: 32, fontWeight: FontWeight.w800, letterSpacing: 2)),
                  ),
                  IconButton.filled(
                    style: IconButton.styleFrom(backgroundColor: RuwaColors.darkOrange, foregroundColor: RuwaColors.onOrange),
                    tooltip: 'Copy account number',
                    onPressed: () => copyText(context, va.accountNumber, 'Account number'),
                    icon: const Icon(Icons.copy_rounded),
                  ),
                ]),
                const SizedBox(height: 6),
                Text(va.accountName, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
              ]),
            ),
            const SizedBox(height: 18),
            Panel(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                for (final (i, s) in [
                  'Open your bank app and choose Transfer.',
                  'Enter the account number above and pick ${va.bankName}.',
                  'Send any amount. We’ll notify you as soon as it lands.',
                ].indexed)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      CircleAvatar(
                        radius: 12,
                        backgroundColor: context.colors.primaryContainer,
                        child: Text('${i + 1}', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: context.colors.onPrimaryContainer)),
                      ),
                      const SizedBox(width: 12),
                      Expanded(child: Text(s)),
                    ]),
                  ),
              ]),
            ),
            if (config?.sandbox ?? false) ...[
              const SizedBox(height: 22),
              SectionTitle(ref.read(apiProvider).isDemo ? 'Demo: simulate a transfer' : 'Sandbox: simulate a transfer'),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final n in [5000, 20000, 50000, 100000])
                  ActionChip(
                    avatar: const Icon(Icons.add_rounded, size: 16),
                    label: Text(naira(n * 100).replaceAll('.00', '')),
                    onPressed: busy ? null : () => _simulate(n),
                  ),
              ]),
            ],
          ]);
        },
      ),
    );
  }
}
