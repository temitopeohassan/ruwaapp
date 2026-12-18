import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_money/ruwa_money.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';

class AccountTab extends ConsumerWidget {
  const AccountTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider);
    final mode = ref.watch(themeModeProvider);
    final api = ref.watch(apiProvider);
    return SafeArea(
      child: AsyncBody(
        value: me,
        onRetry: () => ref.invalidate(meProvider),
        builder: (m) {
          final limits = m.limits;
          final used = limits.dailyDebit == 0 ? 0.0 : (limits.usedToday / limits.dailyDebit).clamp(0.0, 1.0);
          return ListView(padding: const EdgeInsets.fromLTRB(20, 16, 20, 24), children: [
            Text('Account', style: context.text.headlineSmall),
            const SizedBox(height: 18),
            Panel(
              child: Row(children: [
                CircleAvatar(
                  radius: 30,
                  backgroundColor: context.colors.secondary,
                  foregroundColor: context.colors.onSecondary,
                  child: Text(m.initials, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(m.fullName, style: context.text.titleLarge),
                    if (m.tag != null) Text('@${m.tag}', style: context.text.bodyMedium?.copyWith(color: context.ruwa.orangeInk, fontWeight: FontWeight.w600)),
                    Text(m.phone, style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
                  ]),
                ),
              ]),
            ),
            const SizedBox(height: 14),
            Panel(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text('Verification', style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w700))),
                  StatusPill(label: m.kycLabel, kind: m.isVerified ? StatusKind.good : StatusKind.pending),
                ]),
                if (m.isVerified) ...[
                  const SizedBox(height: 14),
                  Text('Daily spending limit', style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
                  const SizedBox(height: 6),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: LinearProgressIndicator(
                      value: used,
                      minHeight: 8,
                      color: context.colors.primary,
                      backgroundColor: context.colors.surfaceContainerHigh,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text('${formatMoney(limits.usedToday)} used of ${formatMoney(limits.dailyDebit)} today', style: context.text.bodySmall),
                ] else ...[
                  const SizedBox(height: 10),
                  FilledButton(onPressed: () => context.push('/kyc'), child: const Text('Verify my BVN')),
                ],
              ]),
            ),
            const SizedBox(height: 22),
            const SectionTitle('Appearance'),
            Panel(
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                SegmentedButton<ThemeMode>(
                  segments: const [
                    ButtonSegment(value: ThemeMode.light, label: Text('Light'), icon: Icon(Icons.light_mode_rounded)),
                    ButtonSegment(value: ThemeMode.dark, label: Text('Dark'), icon: Icon(Icons.dark_mode_rounded)),
                    ButtonSegment(value: ThemeMode.system, label: Text('Auto'), icon: Icon(Icons.brightness_auto_rounded)),
                  ],
                  selected: {mode},
                  showSelectedIcon: false,
                  onSelectionChanged: (s) => ref.read(themeModeProvider.notifier).set(s.first),
                ),
                const SizedBox(height: 8),
                Text('Auto follows your phone’s setting.', style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
              ]),
            ),
            const SizedBox(height: 22),
            const SectionTitle('More'),
            Panel(
              padding: EdgeInsets.zero,
              child: Column(children: [
                _Item(icon: Icons.notifications_outlined, label: 'Notifications', onTap: () => context.push('/notifications')),
                const Divider(indent: 56),
                _Item(icon: Icons.support_agent_rounded, label: 'Help and support', onTap: () => context.push('/support')),
                const Divider(indent: 56),
                _Item(icon: Icons.account_balance_outlined, label: 'How your money is held', onTap: () => context.push('/money-held')),
              ]),
            ),
            const SizedBox(height: 22),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(foregroundColor: context.colors.error),
              onPressed: () async {
                await api.logout();
              },
              icon: const Icon(Icons.logout_rounded),
              label: const Text('Sign out'),
            ),
            const SizedBox(height: 16),
            Center(
              child: Text(api.isDemo ? 'Ruwa 0.1.0 · offline demo' : 'Ruwa 0.1.0',
                  style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
            ),
          ]);
        },
      ),
    );
  }
}

class _Item extends StatelessWidget {
  const _Item({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      leading: Icon(icon, color: context.ruwa.greenInk),
      title: Text(label, style: const TextStyle(fontWeight: FontWeight.w500)),
      trailing: const Icon(Icons.chevron_right_rounded),
      onTap: onTap,
    );
  }
}

class MoneyHeldScreen extends ConsumerWidget {
  const MoneyHeldScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final config = ref.watch(configProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('How your money is held')),
      body: AsyncBody(
        value: config,
        builder: (c) => ListView(padding: const EdgeInsets.fromLTRB(20, 4, 20, 24), children: [
          IconBadge(icon: Icons.account_balance_rounded, color: context.ruwa.greenInk, background: context.colors.secondaryContainer, size: 64),
          const SizedBox(height: 18),
          Text(c.howYourMoneyIsHeld, style: context.text.bodyLarge?.copyWith(height: 1.5)),
          const SizedBox(height: 22),
          Panel(
            child: Column(children: [
              InfoRow('Support', c.supportEmail),
              InfoRow('Phone', c.supportPhone),
              InfoRow('Hours', c.supportHours),
            ]),
          ),
        ]),
      ),
    );
  }
}
