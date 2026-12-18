import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';

(String, StatusKind) ticketStatus(String s) => switch (s) {
      'open' => ('Open', StatusKind.pending),
      'pending_customer' => ('Replied', StatusKind.good),
      'resolved' => ('Resolved', StatusKind.good),
      _ => ('Closed', StatusKind.neutral),
    };

class SupportScreen extends ConsumerWidget {
  const SupportScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tickets = ref.watch(ticketsProvider);
    final config = ref.watch(configProvider).value;
    return Scaffold(
      appBar: AppBar(title: const Text('Help and support')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => context.push('/support/new'),
        icon: const Icon(Icons.edit_rounded),
        label: const Text('New message'),
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 4, 20, 96), children: [
        Panel(
          child: Row(children: [
            IconBadge(icon: Icons.support_agent_rounded, color: context.ruwa.greenInk, background: context.colors.secondaryContainer),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('We’re here to help', style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                Text(config?.supportHours ?? 'Every day', style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
                if (config != null) Text('${config.supportEmail} · ${config.supportPhone}', style: context.text.bodySmall),
              ]),
            ),
          ]),
        ),
        const SizedBox(height: 18),
        const SectionTitle('Your conversations'),
        AsyncBody(
          value: tickets,
          onRetry: () => ref.invalidate(ticketsProvider),
          builder: (list) => list.isEmpty
              ? const EmptyState(icon: Icons.forum_outlined, title: 'No conversations yet', message: 'Send us a message and we’ll reply here.')
              : Column(children: [
                  for (final t in list)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Card(
                        child: ListTile(
                          contentPadding: const EdgeInsets.fromLTRB(16, 8, 12, 8),
                          title: Text(t.subject, style: const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Padding(
                            padding: const EdgeInsets.only(top: 4),
                            child: Text(t.lastMessage ?? '', maxLines: 2, overflow: TextOverflow.ellipsis),
                          ),
                          trailing: StatusPill(label: ticketStatus(t.status).$1, kind: ticketStatus(t.status).$2),
                          onTap: () => context.push('/support/${t.id}'),
                        ),
                      ),
                    ),
                ]),
        ),
      ]),
    );
  }
}

class NewTicketScreen extends ConsumerStatefulWidget {
  const NewTicketScreen({super.key, this.transaction});
  final Txn? transaction;

  @override
  ConsumerState<NewTicketScreen> createState() => _NewTicketScreenState();
}

class _NewTicketScreenState extends ConsumerState<NewTicketScreen> {
  late final subject = TextEditingController(text: widget.transaction == null ? '' : 'Problem with ${widget.transaction!.reference}');
  final message = TextEditingController();
  bool busy = false;

  Future<void> _send() async {
    if (subject.text.trim().length < 3 || message.text.trim().isEmpty) return showInfo(context, 'Add a subject and a message');
    setState(() => busy = true);
    try {
      final t = await ref.read(apiProvider).createTicket(
            subject: subject.text.trim(),
            message: message.text.trim(),
            category: widget.transaction == null ? 'general' : 'payment',
            transactionId: widget.transaction?.id.startsWith('demo') == true ? null : widget.transaction?.id,
          );
      ref.invalidate(ticketsProvider);
      ref.invalidate(notificationsProvider);
      if (mounted) context.pushReplacement('/support/${t.id}');
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('New message')),
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 4, 20, 24), children: [
        TextField(controller: subject, decoration: const InputDecoration(labelText: 'Subject')),
        const SizedBox(height: 14),
        TextField(controller: message, minLines: 5, maxLines: 10, decoration: const InputDecoration(labelText: 'How can we help?', alignLabelWithHint: true)),
        const SizedBox(height: 24),
        FilledButton(onPressed: busy ? null : _send, child: Text(busy ? 'Sending…' : 'Send')),
      ]),
    );
  }
}

class TicketScreen extends ConsumerStatefulWidget {
  const TicketScreen({super.key, required this.id});
  final String id;

  @override
  ConsumerState<TicketScreen> createState() => _TicketScreenState();
}

class _TicketScreenState extends ConsumerState<TicketScreen> {
  final reply = TextEditingController();
  bool busy = false;

  Future<void> _send() async {
    if (reply.text.trim().isEmpty) return;
    setState(() => busy = true);
    try {
      await ref.read(apiProvider).reply(widget.id, reply.text.trim());
      reply.clear();
      ref.invalidate(ticketProvider(widget.id));
      ref.invalidate(ticketsProvider);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ticket = ref.watch(ticketProvider(widget.id));
    return Scaffold(
      appBar: AppBar(title: Text(ticket.value?.subject ?? 'Conversation', maxLines: 1, overflow: TextOverflow.ellipsis)),
      body: Column(children: [
        Expanded(
          child: AsyncBody(
            value: ticket,
            onRetry: () => ref.invalidate(ticketProvider(widget.id)),
            builder: (t) => ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 16), children: [
              for (final m in t.messages)
                Align(
                  alignment: m.fromStaff ? Alignment.centerLeft : Alignment.centerRight,
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.fromLTRB(14, 10, 14, 8),
                    constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.78),
                    decoration: BoxDecoration(
                      color: m.fromStaff ? context.colors.surfaceContainerHigh : context.colors.secondary,
                      borderRadius: BorderRadius.only(
                        topLeft: const Radius.circular(18),
                        topRight: const Radius.circular(18),
                        bottomLeft: Radius.circular(m.fromStaff ? 4 : 18),
                        bottomRight: Radius.circular(m.fromStaff ? 18 : 4),
                      ),
                    ),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      if (m.fromStaff)
                        Text(m.staffName ?? 'Ruwa support', style: context.text.labelMedium?.copyWith(color: context.ruwa.orangeInk, fontWeight: FontWeight.w700)),
                      Text(m.body, style: TextStyle(color: m.fromStaff ? null : context.colors.onSecondary, height: 1.35)),
                      const SizedBox(height: 4),
                      Text(timeOf(m.createdAt),
                          style: context.text.labelSmall?.copyWith(color: m.fromStaff ? context.colors.onSurfaceVariant : context.colors.onSecondary.withValues(alpha: 0.75))),
                    ]),
                  ),
                ),
            ]),
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
            child: Row(children: [
              Expanded(child: TextField(controller: reply, minLines: 1, maxLines: 4, decoration: const InputDecoration(hintText: 'Write a message'))),
              const SizedBox(width: 8),
              IconButton.filled(onPressed: busy ? null : _send, icon: const Icon(Icons.send_rounded), tooltip: 'Send'),
            ]),
          ),
        ),
      ]),
    );
  }
}
