import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:ruwa_money/ruwa_money.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';
import 'home.dart';

const categories = {
  'airtime': ('Airtime', Icons.phone_iphone_rounded, 'Top up any network'),
  'data': ('Data', Icons.wifi_rounded, 'Daily, weekly and monthly bundles'),
  'electricity': ('Electricity', Icons.bolt_rounded, 'Prepaid tokens and postpaid bills'),
  'tv': ('Cable TV', Icons.tv_rounded, 'DStv, GOtv and StarTimes'),
};

class PaymentsTab extends ConsumerWidget {
  const PaymentsTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return SafeArea(
      child: ListView(padding: const EdgeInsets.fromLTRB(20, 16, 20, 24), children: [
        Text('Payments', style: context.text.headlineSmall),
        const SizedBox(height: 18),
        const SectionTitle('Send money'),
        Row(children: [
          Expanded(child: _SendCard(icon: Icons.person_rounded, title: 'To a Ruwa user', subtitle: 'Free and instant', onTap: () => context.push('/send'))),
          const SizedBox(width: 12),
          Expanded(child: _SendCard(icon: Icons.account_balance_rounded, title: 'To a bank', subtitle: 'Any Nigerian bank', onTap: () => context.push('/send?to=bank'))),
        ]),
        const SizedBox(height: 22),
        const SectionTitle('Pay bills'),
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 12,
          crossAxisSpacing: 12,
          childAspectRatio: 1.25,
          children: [
            for (final e in categories.entries)
              Card(
                child: InkWell(
                  borderRadius: BorderRadius.circular(18),
                  onTap: () => context.push('/bills/${e.key}'),
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      IconBadge(icon: e.value.$2, color: context.ruwa.orangeInk, background: context.colors.primaryContainer),
                      const Spacer(),
                      Text(e.value.$1, style: context.text.titleMedium),
                      Text(e.value.$3, maxLines: 2, style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
                    ]),
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 22),
        Panel(
          child: Row(children: [
            Icon(Icons.lock_rounded, color: context.ruwa.greenInk),
            const SizedBox(width: 12),
            Expanded(
              child: Text('Every payment needs your PIN, and if a biller fails we refund you straight away.',
                  style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
            ),
          ]),
        ),
      ]),
    );
  }
}

class _SendCard extends StatelessWidget {
  const _SendCard({required this.icon, required this.title, required this.subtitle, required this.onTap});
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      color: context.colors.secondaryContainer,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(icon, color: context.colors.onSecondaryContainer),
            const SizedBox(height: 18),
            Text(title, style: context.text.titleSmall?.copyWith(color: context.colors.onSecondaryContainer, fontWeight: FontWeight.w700)),
            Text(subtitle, style: context.text.bodySmall?.copyWith(color: context.colors.onSecondaryContainer)),
          ]),
        ),
      ),
    );
  }
}

class BillersScreen extends ConsumerWidget {
  const BillersScreen({super.key, required this.category});
  final String category;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final billers = ref.watch(billersProvider(category));
    return Scaffold(
      appBar: AppBar(title: Text(categories[category]?.$1 ?? 'Pay bills')),
      body: AsyncBody(
        value: billers,
        onRetry: () => ref.invalidate(billersProvider(category)),
        builder: (list) => ListView.separated(
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
          itemCount: list.length,
          separatorBuilder: (_, _) => const SizedBox(height: 10),
          itemBuilder: (_, i) {
            final b = list[i];
            return Card(
              child: ListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                leading: CircleAvatar(
                  backgroundColor: context.colors.primaryContainer,
                  foregroundColor: context.colors.onPrimaryContainer,
                  child: Text(b.shortName.substring(0, b.shortName.length.clamp(0, 2)).toUpperCase(), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
                ),
                title: Text(b.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                subtitle: Text(b.products.isNotEmpty ? '${b.products.length} options' : '${formatMoney(b.minAmount, showKobo: false)} – ${formatMoney(b.maxAmount, showKobo: false)}'),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => context.push('/bill/$category/${b.id}'),
              ),
            );
          },
        ),
      ),
    );
  }
}

class PayBillScreen extends ConsumerStatefulWidget {
  const PayBillScreen({super.key, required this.category, required this.billerId});
  final String category;
  final String billerId;

  @override
  ConsumerState<PayBillScreen> createState() => _PayBillScreenState();
}

class _PayBillScreenState extends ConsumerState<PayBillScreen> {
  final customer = TextEditingController();
  final amount = TextEditingController();
  BillProduct? product;
  BillCustomer? verified;
  bool busy = false;
  bool prefilled = false;

  bool get _phoneBased => widget.category == 'airtime' || widget.category == 'data';

  Future<void> _validate(Biller b) async {
    setState(() => busy = true);
    try {
      final r = await ref.read(apiProvider).validateBill(b.id, customer.text.trim());
      setState(() => verified = r);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _pay(Biller b) async {
    if (b.products.isNotEmpty && product == null) return showInfo(context, 'Choose an option');
    final fixed = product?.amount;
    final kobo = fixed ?? parseMoney(amount.text);
    if (kobo == null || kobo <= 0) return showInfo(context, 'Enter an amount');
    if (customer.text.trim().length < 10) return showInfo(context, 'Enter a valid ${b.customerIdLabel.toLowerCase()}');
    if (b.requiresValidation && verified == null) {
      await _validate(b);
      if (verified == null) return;
    }
    if (!mounted) return;
    final pin = await askPin(
      context,
      title: 'Pay ${formatMoney(kobo)}',
      summary: Column(children: [
        InfoRow('Biller', b.name),
        if (product != null) InfoRow('Plan', product!.name),
        InfoRow(b.customerIdLabel, customer.text.trim()),
        if (verified != null) InfoRow('Name', verified!.customerName),
      ]),
    );
    if (pin == null) return;
    setState(() => busy = true);
    try {
      final t = await ref.read(apiProvider).payBill(billerId: b.id, productId: product?.id, customerId: customer.text.trim(), amount: fixed == null ? kobo : null, pin: pin);
      if (mounted) openReceipt(context, ref, t);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final billers = ref.watch(billersProvider(widget.category));
    final me = ref.watch(meProvider).value;
    if (_phoneBased && !prefilled && me != null) {
      prefilled = true;
      customer.text = '0${me.phone.substring(4)}';
    }
    return Scaffold(
      appBar: AppBar(title: Text(categories[widget.category]?.$1 ?? 'Pay')),
      body: AsyncBody(
        value: billers,
        builder: (list) {
          final b = list.firstWhere((x) => x.id == widget.billerId);
          final fixed = product?.amount != null;
          return Column(children: [
            Expanded(
              child: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 24), children: [
                Row(children: [
                  CircleAvatar(
                    radius: 24,
                    backgroundColor: context.colors.primaryContainer,
                    foregroundColor: context.colors.onPrimaryContainer,
                    child: Text(b.shortName.substring(0, b.shortName.length.clamp(0, 2)).toUpperCase(), style: const TextStyle(fontWeight: FontWeight.w800)),
                  ),
                  const SizedBox(width: 12),
                  Text(b.name, style: context.text.titleLarge),
                ]),
                const SizedBox(height: 22),
                TextField(
                  controller: customer,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(13)],
                  onChanged: (_) => setState(() => verified = null),
                  decoration: InputDecoration(
                    labelText: b.customerIdLabel,
                    suffixIcon: b.requiresValidation
                        ? TextButton(onPressed: busy ? null : () => _validate(b), child: const Text('Check'))
                        : null,
                  ),
                ),
                if (verified != null) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: context.colors.secondaryContainer, borderRadius: BorderRadius.circular(12)),
                    child: Row(children: [
                      Icon(Icons.check_circle_rounded, color: context.colors.onSecondaryContainer, size: 20),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text('${verified!.customerName}${verified!.address != null ? '\n${verified!.address}' : ''}',
                            style: TextStyle(color: context.colors.onSecondaryContainer, fontWeight: FontWeight.w600)),
                      ),
                    ]),
                  ),
                ],
                if (b.products.isNotEmpty) ...[
                  const SizedBox(height: 22),
                  Text(widget.category == 'electricity' ? 'Meter type' : 'Choose a plan', style: context.text.titleSmall),
                  const SizedBox(height: 10),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    for (final p in b.products)
                      ChoiceChip(
                        showCheckmark: false,
                        selected: product?.id == p.id,
                        selectedColor: context.colors.secondary,
                        labelStyle: TextStyle(color: product?.id == p.id ? context.colors.onSecondary : null, fontWeight: FontWeight.w600),
                        label: Text(p.amount == null ? p.name : '${p.name} · ${formatMoney(p.amount!, showKobo: false)}'),
                        onSelected: (_) => setState(() => product = p),
                      ),
                  ]),
                ],
                if (!fixed) ...[
                  const SizedBox(height: 22),
                  AmountField(controller: amount, helper: 'Between ${formatMoney(b.minAmount, showKobo: false)} and ${formatMoney(b.maxAmount, showKobo: false)}'),
                  if (widget.category == 'airtime') ...[
                    const SizedBox(height: 10),
                    Wrap(spacing: 8, children: [
                      for (final v in [100, 200, 500, 1000, 2000])
                        ActionChip(label: Text('₦$v'), onPressed: () => setState(() => amount.text = '$v')),
                    ]),
                  ],
                ],
              ]),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
              child: SafeArea(
                top: false,
                child: FilledButton(
                  onPressed: busy ? null : () => _pay(b),
                  child: Text(busy ? 'Please wait…' : fixed ? 'Pay ${formatMoney(product!.amount!)}' : 'Continue'),
                ),
              ),
            ),
          ]);
        },
      ),
    );
  }
}
