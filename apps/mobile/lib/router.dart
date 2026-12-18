import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:ruwa_api/ruwa_api.dart';

import 'screens/account.dart';
import 'screens/activity.dart';
import 'screens/add_money.dart';
import 'screens/bills.dart';
import 'screens/home.dart';
import 'screens/kyc.dart';
import 'screens/notifications.dart';
import 'screens/onboarding.dart';
import 'screens/send.dart';
import 'screens/support.dart';
import 'state.dart';

const _public = {'/welcome', '/phone', '/otp', '/profile', '/create-pin', '/login-pin', '/new-pin'};

GoRouter buildRouter(WidgetRef ref) {
  final session = ref.read(sessionProvider);
  return GoRouter(
    initialLocation: '/',
    refreshListenable: session,
    redirect: (context, state) {
      final isPublic = _public.contains(state.matchedLocation);
      if (!session.value && !isPublic) return '/welcome';
      if (session.value && isPublic) return '/';
      return null;
    },
    routes: [
      GoRoute(path: '/welcome', builder: (_, _) => const WelcomeScreen()),
      GoRoute(path: '/phone', builder: (_, s) => PhoneScreen(login: s.uri.queryParameters['mode'] == 'login')),
      GoRoute(path: '/otp', builder: (_, _) => const OtpScreen()),
      GoRoute(path: '/profile', builder: (_, _) => const ProfileScreen()),
      GoRoute(path: '/create-pin', builder: (_, _) => const CreatePinScreen()),
      GoRoute(path: '/new-pin', builder: (_, _) => const CreatePinScreen(reset: true)),
      GoRoute(path: '/login-pin', builder: (_, _) => const LoginPinScreen()),
      GoRoute(path: '/', builder: (_, s) => HomeShell(initialTab: int.tryParse(s.uri.queryParameters['tab'] ?? '') ?? 0)),
      GoRoute(path: '/kyc', builder: (_, _) => const KycScreen()),
      GoRoute(path: '/add-money', builder: (_, _) => const AddMoneyScreen()),
      GoRoute(path: '/send', builder: (_, s) => SendScreen(toBank: s.uri.queryParameters['to'] == 'bank')),
      GoRoute(path: '/bills/:category', builder: (_, s) => BillersScreen(category: s.pathParameters['category']!)),
      GoRoute(path: '/bill/:category/:billerId', builder: (_, s) => PayBillScreen(category: s.pathParameters['category']!, billerId: s.pathParameters['billerId']!)),
      GoRoute(path: '/tx/:id', builder: (_, s) => ReceiptScreen(id: s.pathParameters['id']!, initial: s.extra as Txn?)),
      GoRoute(path: '/notifications', builder: (_, _) => const NotificationsScreen()),
      GoRoute(path: '/support', builder: (_, _) => const SupportScreen()),
      GoRoute(path: '/support/new', builder: (_, s) => NewTicketScreen(transaction: s.extra as Txn?)),
      GoRoute(path: '/support/:id', builder: (_, s) => TicketScreen(id: s.pathParameters['id']!)),
      GoRoute(path: '/money-held', builder: (_, _) => const MoneyHeldScreen()),
    ],
  );
}
