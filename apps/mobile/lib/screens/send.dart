import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:ruwa_money/ruwa_money.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';
import 'home.dart';

class SendScreen extends ConsumerStatefulWidget {
  const SendScreen({super.key, this.toBank = false});
  final bool toBank;

  @override
  ConsumerState<SendScreen> createState() => _SendScreenState();
}

class _SendScreenState extends ConsumerState<SendScreen> {
  late bool toBank = widget.toBank;

  @override
  Widget build(BuildContext context) {
    final wallet = ref.watch(walletProvider).value;
    final canUseBank = ref.watch(configProvider).value?.enabled('withdrawals.bank') ?? true;
    return Scaffold(
      appBar: AppBar(title: const Text('Send money')),
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 4, 20, 24), children: [
        if (canUseBank)
          SegmentedButton<bool>(
          segments: const [
            ButtonSegment(value: false, label: Text('Ruwa user'), icon: Icon(Icons.person_rounded)),
            ButtonSegment(value: true, label: Text('Bank account'), icon: Icon(Icons.account_balance_rounded)),
          ],
          selected: {toBank},
          onSelectionChanged: (s) => setState(() => toBank = s.first),
        ),
        const SizedBox(height: 10),
        if (wallet != null)
          Text('Available: ${formatMoney(wallet.naira)}', style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
        const SizedBox(height: 18),
        toBank && canUseBank ? const _BankForm() : const _RuwaForm(),
      ]),
    );
  }
}

class _RuwaForm extends ConsumerStatefulWidget {
  const _RuwaForm();

  @override
  ConsumerState<_RuwaForm> createState() => _RuwaFormState();
}

class _RuwaFormState extends ConsumerState<_RuwaForm> {
  final recipient = TextEditingController();
  final amount = TextEditingController();
  final note = TextEditingController();
  Recipient? found;
  bool busy = false;

  Future<void> _lookup() async {
    if (recipient.text.trim().length < 3) return;
    setState(() => busy = true);
    try {
      final r = await ref.read(apiProvider).lookupRecipient(recipient.text.trim());
      setState(() => found = r);
    } catch (e) {
      setState(() => found = null);
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _send() async {
    if (found == null) await _lookup();
    if (found == null || !mounted) return;
    final kobo = parseMoney(amount.text);
    if (kobo == null || kobo < 10000) return showInfo(context, 'Enter at least ₦100');
    final pin = await askPin(context,
        title: 'Send ${formatMoney(kobo)}',
        summary: Column(children: [
          InfoRow('To', found!.name),
          if (found!.tag != null) InfoRow('Ruwa tag', '@${found!.tag}'),
          const InfoRow('Fee', 'Free'),
        ]));
    if (pin == null) return;
    setState(() => busy = true);
    try {
      final t = await ref.read(apiProvider).transfer(recipient: recipient.text.trim(), amount: kobo, narration: note.text.trim(), pin: pin);
      if (mounted) openReceipt(context, ref, t);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextField(
        controller: recipient,
        decoration: InputDecoration(
          labelText: 'Phone number or @tag',
          hintText: '0803 123 4567 or @emeka',
          suffixIcon: TextButton(onPressed: busy ? null : _lookup, child: const Text('Check')),
        ),
        onChanged: (_) => setState(() => found = null),
        onSubmitted: (_) => _lookup(),
      ),
      if (found != null) ...[
        const SizedBox(height: 10),
        Card(
          color: context.colors.secondaryContainer,
          child: ListTile(
            leading: CircleAvatar(backgroundColor: context.colors.secondary, foregroundColor: context.colors.onSecondary, child: Text(found!.name[0])),
            title: Text(found!.name, style: TextStyle(fontWeight: FontWeight.w700, color: context.colors.onSecondaryContainer)),
            subtitle: Text(found!.tag != null ? '@${found!.tag} · Ruwa user' : 'Ruwa user', style: TextStyle(color: context.colors.onSecondaryContainer)),
            trailing: Icon(Icons.verified_rounded, color: context.colors.onSecondaryContainer),
          ),
        ),
      ],
      const SizedBox(height: 18),
      AmountField(controller: amount, helper: 'Free between Ruwa users'),
      const SizedBox(height: 14),
      TextField(controller: note, maxLength: 60, decoration: const InputDecoration(labelText: 'Note (optional)', counterText: '')),
      const SizedBox(height: 24),
      FilledButton(onPressed: busy ? null : _send, child: Text(busy ? 'Please wait…' : 'Continue')),
    ]);
  }
}

class _BankForm extends ConsumerStatefulWidget {
  const _BankForm();

  @override
  ConsumerState<_BankForm> createState() => _BankFormState();
}

class _BankFormState extends ConsumerState<_BankForm> {
  final account = TextEditingController();
  final amount = TextEditingController();
  final note = TextEditingController();
  Bank? bank;
  String? accountName;
  bool resolving = false;
  bool busy = false;
  FeeQuote? quote;

  Future<void> _resolve() async {
    if (bank == null || account.text.length != 10) return;
    setState(() {
      resolving = true;
      accountName = null;
    });
    try {
      final name = await ref.read(apiProvider).resolveAccount(bank!.code, account.text);
      if (!mounted) return;
      setState(() => accountName = name);
      if (name == null) showInfo(context, 'We could not find that account. Check the number and bank.');
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => resolving = false);
    }
  }

  Future<void> _quote() async {
    final kobo = parseMoney(amount.text);
    if (kobo == null || kobo <= 0) return setState(() => quote = null);
    final q = await ref.read(apiProvider).withdrawalFee(kobo);
    if (mounted) setState(() => quote = q);
  }

  Future<void> _send() async {
    final kobo = parseMoney(amount.text);
    if (bank == null || accountName == null) return showInfo(context, 'Choose a bank and enter a valid account number');
    if (kobo == null || kobo < 10000) return showInfo(context, 'Enter at least ₦100');
    final q = await ref.read(apiProvider).withdrawalFee(kobo);
    if (!mounted) return;
    final pin = await askPin(context,
        title: 'Send ${formatMoney(kobo)}',
        summary: Column(children: [
          InfoRow('To', accountName!),
          InfoRow('Bank', bank!.name),
          InfoRow('Account', account.text),
          InfoRow('Fee', formatMoney(q.fee)),
          InfoRow('Total', formatMoney(q.total), bold: true),
        ]));
    if (pin == null) return;
    setState(() => busy = true);
    try {
      final t = await ref.read(apiProvider).withdraw(bankCode: bank!.code, accountNumber: account.text, amount: kobo, narration: note.text.trim(), pin: pin);
      if (mounted) openReceipt(context, ref, t);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final banks = ref.watch(banksProvider).value ?? const <Bank>[];
    final saved = ref.watch(beneficiariesProvider).value ?? const <Beneficiary>[];
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (saved.isNotEmpty) ...[
        Text('Saved', style: context.text.titleSmall),
        const SizedBox(height: 8),
        SizedBox(
          height: 44,
          child: ListView(scrollDirection: Axis.horizontal, children: [
            for (final s in saved)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ActionChip(
                  avatar: const Icon(Icons.account_balance_rounded, size: 16),
                  label: Text('${s.accountName.split(' ').first} · ${s.bankName.split(' ').first}'),
                  onPressed: () => setState(() {
                    bank = banks.where((b) => b.code == s.bankCode).firstOrNull ?? Bank(code: s.bankCode, name: s.bankName);
                    account.text = s.accountNumber;
                    accountName = s.accountName;
                  }),
                ),
              ),
          ]),
        ),
        const SizedBox(height: 16),
      ],
      DropdownMenu<String>(
        key: ValueKey(bank?.code),
        initialSelection: bank?.code,
        expandedInsets: EdgeInsets.zero,
        enableFilter: true,
        requestFocusOnTap: true,
        label: const Text('Bank'),
        menuHeight: 320,
        dropdownMenuEntries: [for (final b in banks) DropdownMenuEntry(value: b.code, label: b.name)],
        onSelected: (code) {
          setState(() => bank = banks.firstWhere((b) => b.code == code));
          _resolve();
        },
      ),
      const SizedBox(height: 14),
      TextField(
        controller: account,
        keyboardType: TextInputType.number,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(10)],
        decoration: InputDecoration(
          labelText: 'Account number',
          suffixIcon: resolving ? const Padding(padding: EdgeInsets.all(14), child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))) : null,
        ),
        onChanged: (v) {
          setState(() => accountName = null);
          if (v.length == 10) _resolve();
        },
      ),
      if (accountName != null) ...[
        const SizedBox(height: 8),
        Row(children: [
          Icon(Icons.check_circle_rounded, size: 18, color: context.ruwa.greenInk),
          const SizedBox(width: 6),
          Text(accountName!, style: TextStyle(color: context.ruwa.greenInk, fontWeight: FontWeight.w700)),
        ]),
      ],
      const SizedBox(height: 18),
      AmountField(
        controller: amount,
        onChanged: (_) => _quote(),
        helper: quote == null ? 'Fee from ₦10' : 'Fee ${formatMoney(quote!.fee)} · total ${formatMoney(quote!.total)}',
      ),
      const SizedBox(height: 14),
      TextField(controller: note, maxLength: 60, decoration: const InputDecoration(labelText: 'Note (optional)', counterText: '')),
      const SizedBox(height: 24),
      FilledButton(onPressed: busy ? null : _send, child: Text(busy ? 'Please wait…' : 'Continue')),
    ]);
  }
}
