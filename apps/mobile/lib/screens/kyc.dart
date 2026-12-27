import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';

class KycScreen extends ConsumerStatefulWidget {
  const KycScreen({super.key});

  @override
  ConsumerState<KycScreen> createState() => _KycScreenState();
}

class _KycScreenState extends ConsumerState<KycScreen> {
  final bvn = TextEditingController();
  final account = TextEditingController();
  Bank? bank;
  DateTime? dob;
  bool busy = false;
  KycResult? result;

  @override
  void dispose() {
    bvn.dispose();
    account.dispose();
    super.dispose();
  }

  Future<void> _pickDob() async {
    final now = DateTime.now();
    final d = await showDatePicker(
      context: context,
      initialDate: DateTime(now.year - 25),
      firstDate: DateTime(now.year - 100),
      lastDate: DateTime(now.year - 18, now.month, now.day),
    );
    if (d != null) setState(() => dob = d);
  }

  Future<void> _submit({required bool needsAccount}) async {
    if (bvn.text.length != 11) return showInfo(context, 'A BVN is 11 digits');
    if (dob == null) return showInfo(context, 'Add your date of birth');
    if (needsAccount && bank == null) return showInfo(context, 'Choose a bank linked to your BVN');
    if (needsAccount && account.text.length != 10) return showInfo(context, 'An account number is 10 digits');
    setState(() => busy = true);
    try {
      final r = await ref.read(apiProvider).verifyBvn(
            bvn.text,
            DateFormat('yyyy-MM-dd').format(dob!),
            bankCode: needsAccount ? bank!.code : null,
            accountNumber: needsAccount ? account.text : null,
          );
      if (!mounted) return;
      refreshMoney(ref);
      setState(() => result = r);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    // The provider can answer minutes later, so follow the account until it does.
    ref.listen(meProvider, (previous, next) {
      final me = next.value;
      final waiting = result?.status == 'pending' || (result == null && previous?.value?.bvnStatus == 'pending');
      if (!waiting || next.isLoading || me == null || me.bvnStatus == 'pending') return;
      setState(() => result = KycResult(status: me.isVerified ? 'verified' : me.bvnStatus ?? 'rejected', reason: me.bvnReason));
    });
    final r = result;
    if (r?.status == 'pending' || (r == null && ref.watch(meProvider).value?.bvnStatus == 'pending')) return const _CheckingView();
    if (r != null) return _ResultView(result: r, onRetry: () => setState(() => result = null));
    return Scaffold(
      appBar: AppBar(title: const Text('Verify your identity')),
      body: AsyncBody(
        value: ref.watch(configProvider),
        onRetry: () => ref.invalidate(configProvider),
        builder: (config) => _form(context, needsAccount: config.kycNeedsBankAccount),
      ),
    );
  }

  Widget _form(BuildContext context, {required bool needsAccount}) {
    return ListView(padding: const EdgeInsets.fromLTRB(20, 4, 20, 24), children: [
        Text('Enter your Bank Verification Number', style: context.text.titleLarge),
        const SizedBox(height: 8),
        Text('Dial *565*0# on the phone number linked to your bank to see your BVN.',
            style: context.text.bodyMedium?.copyWith(color: context.colors.onSurfaceVariant)),
        const SizedBox(height: 22),
        TextField(
          controller: bvn,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(11)],
          style: context.text.titleLarge?.copyWith(letterSpacing: 2),
          decoration: const InputDecoration(labelText: 'BVN', hintText: '22212345678'),
        ),
        const SizedBox(height: 14),
        InkWell(
          onTap: _pickDob,
          borderRadius: BorderRadius.circular(14),
          child: InputDecorator(
            decoration: const InputDecoration(labelText: 'Date of birth', suffixIcon: Icon(Icons.calendar_today_rounded)),
            child: Text(dob == null ? 'Choose a date' : DateFormat('d MMMM yyyy').format(dob!)),
          ),
        ),
        if (needsAccount) ...[
          const SizedBox(height: 22),
          Text('A bank account linked to this BVN', style: context.text.titleMedium),
          const SizedBox(height: 4),
          Text('We use it to confirm the BVN is yours. We can’t take money from it.',
              style: context.text.bodyMedium?.copyWith(color: context.colors.onSurfaceVariant)),
          const SizedBox(height: 14),
          AsyncBody(
            value: ref.watch(kycBanksProvider),
            onRetry: () => ref.invalidate(kycBanksProvider),
            builder: (banks) => DropdownMenu<String>(
              initialSelection: bank?.code,
              expandedInsets: EdgeInsets.zero,
              enableFilter: true,
              requestFocusOnTap: true,
              label: const Text('Bank'),
              menuHeight: 320,
              dropdownMenuEntries: [for (final b in banks) DropdownMenuEntry(value: b.code, label: b.name)],
              onSelected: (code) => setState(() => bank = banks.where((b) => b.code == code).firstOrNull),
            ),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: account,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(10)],
            decoration: const InputDecoration(labelText: 'Account number'),
          ),
        ],
        const SizedBox(height: 22),
        Panel(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Icon(Icons.shield_rounded, color: context.ruwa.greenInk),
              const SizedBox(width: 10),
              Text('Why we ask', style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
            ]),
            const SizedBox(height: 8),
            Text(
              'Nigerian rules require us to confirm who you are before you can move money. Your BVN does not give us access to your bank account, and we only keep its last four digits.',
              style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant, height: 1.4),
            ),
          ]),
        ),
        const SizedBox(height: 24),
        FilledButton(onPressed: busy ? null : () => _submit(needsAccount: needsAccount), child: Text(busy ? 'Verifying…' : 'Verify')),
      ]);
  }
}

/// Shown while the provider is still checking. Asks for news every few seconds.
class _CheckingView extends ConsumerStatefulWidget {
  const _CheckingView();

  @override
  ConsumerState<_CheckingView> createState() => _CheckingViewState();
}

class _CheckingViewState extends ConsumerState<_CheckingView> {
  late final Timer timer;

  @override
  void initState() {
    super.initState();
    timer = Timer.periodic(const Duration(seconds: 5), (_) => ref.invalidate(meProvider));
  }

  @override
  void dispose() {
    timer.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => const _ResultView(result: null);
}

class _ResultView extends StatelessWidget {
  const _ResultView({required this.result, this.onRetry});

  /// Null while the check is still running.
  final KycResult? result;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final (icon, title, body, kind) = switch (result?.status) {
      null => (
          Icons.hourglass_top_rounded,
          'Checking your BVN',
          'This usually takes a few minutes. You can leave this screen. We’ll send you a notification.',
          StatusKind.pending
        ),
      'verified' => (
          Icons.verified_rounded,
          'You’re verified',
          result?.virtualAccount == null
              ? 'Your account is now Tier 1.'
              : 'Your account is now Tier 1. Here is your Ruwa account number for adding money.',
          StatusKind.good
        ),
      'manual_review' => (
          Icons.hourglass_top_rounded,
          'We’re checking your details',
          'Our team will finish within one working day. We’ll send you a notification.',
          StatusKind.pending
        ),
      _ => (Icons.error_outline_rounded, 'We couldn’t verify you', result?.reason ?? 'Check your details and try again.', StatusKind.bad),
    };
    final c = context.colors;
    return Scaffold(
      appBar: AppBar(),
      body: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(children: [
          const Spacer(),
          IconBadge(
            icon: icon,
            size: 84,
            color: kind == StatusKind.good ? context.ruwa.greenInk : kind == StatusKind.pending ? context.ruwa.orangeInk : c.error,
            background: kind == StatusKind.good ? c.secondaryContainer : kind == StatusKind.pending ? c.primaryContainer : c.errorContainer,
          ),
          const SizedBox(height: 20),
          Text(title, style: context.text.headlineSmall, textAlign: TextAlign.center),
          const SizedBox(height: 8),
          Text(body, style: context.text.bodyLarge?.copyWith(color: c.onSurfaceVariant), textAlign: TextAlign.center),
          if (result?.virtualAccount != null) ...[
            const SizedBox(height: 20),
            Panel(
              child: Column(children: [
                InfoRow('Bank', result!.virtualAccount!.bankName),
                InfoRow('Account number', result!.virtualAccount!.accountNumber,
                    onCopy: () => copyText(context, result!.virtualAccount!.accountNumber, 'Account number')),
                InfoRow('Name', result!.virtualAccount!.accountName),
              ]),
            ),
          ],
          const Spacer(),
          if (kind == StatusKind.bad && onRetry != null) ...[
            FilledButton(onPressed: onRetry, child: const Text('Try again')),
            const SizedBox(height: 10),
            OutlinedButton(onPressed: () => context.go('/'), child: const Text('Not now')),
          ] else
            FilledButton(onPressed: () => context.go('/'), child: const Text('Done')),
        ]),
      ),
    );
  }
}
