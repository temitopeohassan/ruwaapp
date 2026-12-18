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
  DateTime? dob;
  bool busy = false;
  KycResult? result;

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

  Future<void> _submit() async {
    if (bvn.text.length != 11) return showInfo(context, 'A BVN is 11 digits');
    if (dob == null) return showInfo(context, 'Add your date of birth');
    setState(() => busy = true);
    try {
      final r = await ref.read(apiProvider).verifyBvn(bvn.text, DateFormat('yyyy-MM-dd').format(dob!));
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
    final r = result;
    if (r != null) return _ResultView(result: r);
    return Scaffold(
      appBar: AppBar(title: const Text('Verify your identity')),
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 4, 20, 24), children: [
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
        FilledButton(onPressed: busy ? null : _submit, child: Text(busy ? 'Verifying…' : 'Verify')),
      ]),
    );
  }
}

class _ResultView extends StatelessWidget {
  const _ResultView({required this.result});
  final KycResult result;

  @override
  Widget build(BuildContext context) {
    final (icon, title, body, kind) = switch (result.status) {
      'verified' => (
          Icons.verified_rounded,
          'You’re verified',
          'Your account is now Tier 1. Here is your Ruwa account number for adding money.',
          StatusKind.good
        ),
      'manual_review' => (
          Icons.hourglass_top_rounded,
          'We’re checking your details',
          'Our team will finish within one working day. We’ll send you a notification.',
          StatusKind.pending
        ),
      _ => (Icons.error_outline_rounded, 'We couldn’t verify you', result.reason ?? 'Check your BVN and date of birth and try again.', StatusKind.bad),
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
          if (result.virtualAccount != null) ...[
            const SizedBox(height: 20),
            Panel(
              child: Column(children: [
                InfoRow('Bank', result.virtualAccount!.bankName),
                InfoRow('Account number', result.virtualAccount!.accountNumber,
                    onCopy: () => copyText(context, result.virtualAccount!.accountNumber, 'Account number')),
                InfoRow('Name', result.virtualAccount!.accountName),
              ]),
            ),
          ],
          const Spacer(),
          FilledButton(onPressed: () => context.go('/'), child: const Text('Done')),
        ]),
      ),
    );
  }
}
