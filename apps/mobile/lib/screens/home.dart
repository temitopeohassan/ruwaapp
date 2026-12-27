import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';
import 'account.dart';
import 'activity.dart';
import 'bills.dart';

class HomeShell extends ConsumerStatefulWidget {
  const HomeShell({super.key, this.initialTab = 0});
  final int initialTab;

  @override
  ConsumerState<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends ConsumerState<HomeShell> {
  late int index = widget.initialTab;

  @override
  void didUpdateWidget(HomeShell old) {
    super.didUpdateWidget(old);
    if (old.initialTab != widget.initialTab) index = widget.initialTab;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(index: index, children: const [HomeTab(), PaymentsTab(), ActivityTab(), AccountTab()]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: index,
        onDestinationSelected: (i) => setState(() => index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home_rounded), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.payments_outlined), selectedIcon: Icon(Icons.payments_rounded), label: 'Payments'),
          NavigationDestination(icon: Icon(Icons.receipt_long_outlined), selectedIcon: Icon(Icons.receipt_long_rounded), label: 'Activity'),
          NavigationDestination(icon: Icon(Icons.person_outline_rounded), selectedIcon: Icon(Icons.person_rounded), label: 'Account'),
        ],
      ),
    );
  }
}

String _greeting() {
  final h = DateTime.now().hour;
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

class HomeTab extends ConsumerWidget {
  const HomeTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider);
    final notes = ref.watch(notificationsProvider);
    final activity = ref.watch(activityProvider);
    final config = ref.watch(configProvider).value;
    final api = ref.watch(apiProvider);

    return SafeArea(
      child: RefreshIndicator(
        color: context.colors.primary,
        onRefresh: () async {
          refreshMoney(ref);
          await ref.read(walletProvider.future);
        },
        child: ListView(padding: const EdgeInsets.fromLTRB(20, 12, 20, 24), children: [
          Row(children: [
            CircleAvatar(
              radius: 22,
              backgroundColor: context.colors.secondary,
              foregroundColor: context.colors.onSecondary,
              child: Text(me.value?.initials ?? '', style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(_greeting(), style: context.text.bodyMedium?.copyWith(color: context.colors.onSurfaceVariant)),
                Text(me.value?.firstName ?? ' ', style: context.text.titleLarge),
              ]),
            ),
            if (api.isDemo || (config?.sandbox ?? false)) ...[Flexible(child: DemoRibbon(isDemo: api.isDemo)), const SizedBox(width: 4)],
            IconButton(
              tooltip: 'Notifications',
              onPressed: () => context.push('/notifications'),
              icon: Badge(
                isLabelVisible: (notes.value?.unread ?? 0) > 0,
                label: Text('${notes.value?.unread ?? 0}'),
                backgroundColor: context.colors.primary,
                textColor: context.colors.onPrimary,
                child: const Icon(Icons.notifications_outlined),
              ),
            ),
          ]),
          const SizedBox(height: 18),
          if (me.value != null && !me.value!.isVerified) ...[const _VerifyBanner(), const SizedBox(height: 14)],
          const BalanceCard(),
          const SizedBox(height: 22),
          const _QuickActions(),
          if (config != null && !config.enabled('wallet.usd')) ...[const SizedBox(height: 18), const _ComingSoon()],
          const SizedBox(height: 22),
          SectionTitle('Recent activity', action: TextButton(onPressed: () => context.go('/?tab=2'), child: const Text('See all'))),
          AsyncBody(
            value: activity,
            onRetry: () => ref.invalidate(activityProvider),
            builder: (page) => page.items.isEmpty
                ? const EmptyState(icon: Icons.receipt_long_rounded, title: 'No transactions yet', message: 'Add money to get started.')
                : Panel(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                    child: Column(children: [
                      for (final t in page.items.take(5)) TxTile(t, onTap: () => context.push('/tx/${t.id}', extra: t)),
                    ]),
                  ),
          ),
        ]),
      ),
    );
  }
}

class BalanceCard extends ConsumerWidget {
  const BalanceCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final wallet = ref.watch(walletProvider);
    final hidden = ref.watch(hideBalanceProvider);
    final p = context.ruwa;
    final va = wallet.value?.virtualAccount;
    final verified = ref.watch(meProvider).value?.isVerified ?? false;
    final canAdd = ref.watch(configProvider).value?.enabled('funding.bank') ?? true;
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: LinearGradient(colors: [p.balanceCardStart, p.balanceCardEnd], begin: Alignment.topLeft, end: Alignment.bottomRight),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(24),
        child: Stack(children: [
          Positioned(
            right: -40,
            top: -50,
            child: Container(width: 160, height: 160, decoration: BoxDecoration(shape: BoxShape.circle, color: RuwaColors.darkOrange.withValues(alpha: 0.22))),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                const Text('Naira wallet', style: TextStyle(color: Colors.white70, fontWeight: FontWeight.w500)),
                const SizedBox(width: 4),
                IconButton(
                  visualDensity: VisualDensity.compact,
                  tooltip: hidden ? 'Show balance' : 'Hide balance',
                  onPressed: () => ref.read(hideBalanceProvider.notifier).toggle(),
                  icon: Icon(hidden ? Icons.visibility_off_rounded : Icons.visibility_rounded, color: Colors.white70, size: 20),
                ),
              ]),
              wallet.when(
                data: (w) => MoneyText(w.naira, hidden: hidden, style: const TextStyle(color: Colors.white, fontSize: 36, fontWeight: FontWeight.w800, letterSpacing: -1)),
                loading: () => const SizedBox(height: 44, child: Align(alignment: Alignment.centerLeft, child: CircularProgressIndicator(color: Colors.white))),
                error: (e, _) => const Text('Balance unavailable', style: TextStyle(color: Colors.white, fontSize: 20)),
              ),
              const SizedBox(height: 6),
              if (va != null)
                InkWell(
                  onTap: () => copyText(context, va.accountNumber, 'Account number'),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Flexible(
                      child: Text('${va.bankName} · ${va.accountNumber}',
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white70, fontSize: 13)),
                    ),
                    const SizedBox(width: 6),
                    const Icon(Icons.copy_rounded, color: Colors.white70, size: 14),
                  ]),
                )
              else
                Text(
                    !canAdd
                        ? 'Adding money is not available yet'
                        : verified
                            ? 'Your account number is being set up'
                            : 'Verify your BVN to get an account number',
                    style: const TextStyle(color: Colors.white70, fontSize: 13)),
              const SizedBox(height: 18),
              Row(children: [
                Expanded(
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(46)),
                    onPressed: () => context.push('/add-money'),
                    icon: const Icon(Icons.add_rounded),
                    label: const Text('Add money'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(46),
                      foregroundColor: Colors.white,
                      side: const BorderSide(color: Colors.white54),
                    ),
                    onPressed: () => context.push('/send'),
                    icon: const Icon(Icons.north_east_rounded),
                    label: const Text('Send'),
                  ),
                ),
              ]),
            ]),
          ),
        ]),
      ),
    );
  }
}

class _VerifyBanner extends ConsumerWidget {
  const _VerifyBanner();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final checking = ref.watch(meProvider).value?.bvnStatus == 'pending';
    return Material(
      color: context.colors.primaryContainer,
      borderRadius: BorderRadius.circular(18),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: () => context.push('/kyc'),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(children: [
            Icon(Icons.verified_user_rounded, color: context.colors.onPrimaryContainer),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(checking ? 'Checking your BVN' : 'Verify your BVN', style: context.text.titleSmall?.copyWith(color: context.colors.onPrimaryContainer, fontWeight: FontWeight.w700)),
                Text(checking ? 'This usually takes a few minutes.' : 'It takes a minute and unlocks transfers and bills.',
                    style: context.text.bodySmall?.copyWith(color: context.colors.onPrimaryContainer)),
              ]),
            ),
            Icon(Icons.chevron_right_rounded, color: context.colors.onPrimaryContainer),
          ]),
        ),
      ),
    );
  }
}

class _QuickActions extends ConsumerWidget {
  const _QuickActions();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final toBank = ref.watch(configProvider).value?.enabled('withdrawals.bank') ?? true;
    final items = [
      (Icons.phone_iphone_rounded, 'Airtime', '/bills/airtime'),
      (Icons.wifi_rounded, 'Data', '/bills/data'),
      (Icons.bolt_rounded, 'Electricity', '/bills/electricity'),
      (Icons.tv_rounded, 'Cable TV', '/bills/tv'),
      if (toBank) (Icons.account_balance_rounded, 'To bank', '/send?to=bank'),
    ];
    return Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
      for (final (icon, label, path) in items)
        InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: () => context.push(path),
          child: SizedBox(
            width: 64,
            child: Column(children: [
              Container(
                width: 54,
                height: 54,
                decoration: BoxDecoration(color: context.colors.surfaceContainerLow, borderRadius: BorderRadius.circular(16), border: Border.all(color: context.colors.outlineVariant)),
                child: Icon(icon, color: context.ruwa.orangeInk),
              ),
              const SizedBox(height: 6),
              Text(label, style: context.text.labelMedium, maxLines: 1, overflow: TextOverflow.visible, softWrap: false),
            ]),
          ),
        ),
    ]);
  }
}

class _ComingSoon extends StatelessWidget {
  const _ComingSoon();

  @override
  Widget build(BuildContext context) {
    return Panel(
      child: Row(children: [
        IconBadge(icon: Icons.savings_rounded, color: context.ruwa.greenInk, background: context.colors.secondaryContainer),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Dollar savings', style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
            Text('Keep savings in US dollars and borrow naira against them. Coming soon.',
                style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
          ]),
        ),
      ]),
    );
  }
}

/// Opens a receipt after a money action and refreshes balances.
void openReceipt(BuildContext context, WidgetRef ref, Txn t) {
  refreshMoney(ref);
  context.pushReplacement('/tx/${t.id}', extra: t);
}
