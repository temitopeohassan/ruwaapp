import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';

class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  @override
  void dispose() {
    // Opening the list counts as reading it.
    final api = ref.read(apiProvider);
    api.markAllRead().then((_) => ref.invalidate(notificationsProvider)).ignore();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final notes = ref.watch(notificationsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Notifications')),
      body: AsyncBody(
        value: notes,
        onRetry: () => ref.invalidate(notificationsProvider),
        builder: (page) => page.items.isEmpty
            ? const EmptyState(icon: Icons.notifications_none_rounded, title: 'You’re all caught up')
            : ListView.separated(
                padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
                itemCount: page.items.length,
                separatorBuilder: (_, _) => const SizedBox(height: 10),
                itemBuilder: (_, i) {
                  final n = page.items[i];
                  final icon = switch (n.category) {
                    'security' => Icons.shield_rounded,
                    'support' => Icons.support_agent_rounded,
                    'account' => Icons.person_rounded,
                    _ => Icons.payments_rounded,
                  };
                  return Panel(
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      IconBadge(icon: icon, size: 40, color: context.ruwa.greenInk, background: context.colors.secondaryContainer),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            Expanded(child: Text(n.title, style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w700))),
                            if (n.readAt == null)
                              Container(width: 8, height: 8, decoration: BoxDecoration(color: context.colors.primary, shape: BoxShape.circle)),
                          ]),
                          const SizedBox(height: 4),
                          Text(n.body, style: context.text.bodyMedium),
                          const SizedBox(height: 6),
                          Text('${friendlyDay(n.createdAt)} · ${timeOf(n.createdAt)}',
                              style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
                        ]),
                      ),
                    ]),
                  );
                },
              ),
      ),
    );
  }
}
