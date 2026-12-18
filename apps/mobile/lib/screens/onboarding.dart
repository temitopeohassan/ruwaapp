import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:ruwa_ui/ruwa_ui.dart';

import '../state.dart';
import '../widgets/common.dart';

class WelcomeScreen extends ConsumerStatefulWidget {
  const WelcomeScreen({super.key});

  @override
  ConsumerState<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends ConsumerState<WelcomeScreen> {
  bool busy = false;

  Future<void> _demo() async {
    setState(() => busy = true);
    try {
      await ref.read(apiProvider).login('08031234567', DemoRuwaApi.demoPin);
      refreshAll(ref);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final api = ref.watch(apiProvider);
    final c = context.colors;
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 16, 24, 24),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              const RuwaLogo(size: 36),
              const SizedBox(width: 10),
              Text('Ruwa', style: context.text.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
              const Spacer(),
              if (api.isDemo) const Flexible(child: DemoRibbon(isDemo: true)),
            ]),
            const Spacer(),
            const _HeroArt(),
            const Spacer(),
            Text('Your money,\nready when you are.', style: context.text.headlineMedium?.copyWith(fontSize: 32, height: 1.15)),
            const SizedBox(height: 12),
            Text(
              'Add money, send to anyone, and pay for airtime, data, power and TV in seconds. All in naira.',
              style: context.text.bodyLarge?.copyWith(color: c.onSurfaceVariant, height: 1.4),
            ),
            const SizedBox(height: 28),
            FilledButton(onPressed: () => context.push('/phone?mode=signup'), child: const Text('Create an account')),
            const SizedBox(height: 12),
            OutlinedButton(onPressed: () => context.push('/phone?mode=login'), child: const Text('I already have an account')),
            if (api.isDemo) ...[
              const SizedBox(height: 8),
              TextButton(onPressed: busy ? null : _demo, child: Text(busy ? 'Opening…' : 'Explore the demo account')),
            ],
          ]),
        ),
      ),
    );
  }
}

class _HeroArt extends StatelessWidget {
  const _HeroArt();

  @override
  Widget build(BuildContext context) {
    final p = context.ruwa;
    return SizedBox(
      height: 230,
      child: Stack(alignment: Alignment.center, children: [
        Positioned(
          top: 6,
          right: 20,
          child: Container(width: 120, height: 120, decoration: BoxDecoration(color: RuwaColors.darkOrange.withValues(alpha: 0.18), shape: BoxShape.circle)),
        ),
        Transform.rotate(
          angle: -0.08,
          child: Container(
            width: 290,
            height: 176,
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(24),
              gradient: LinearGradient(colors: [p.balanceCardStart, p.balanceCardEnd], begin: Alignment.topLeft, end: Alignment.bottomRight),
              boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.18), blurRadius: 24, offset: const Offset(0, 12))],
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                const Text('Naira wallet', style: TextStyle(color: Colors.white70, fontWeight: FontWeight.w500)),
                const Spacer(),
                const RuwaLogo(size: 26),
              ]),
              const Spacer(),
              const FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: MoneyText(24835000, style: TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(height: 4),
              const Text('Ruwa Partner MFB · 90•• ••88 45', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: Colors.white60, fontSize: 12)),
            ]),
          ),
        ),
        Positioned(
          bottom: 4,
          left: 18,
          child: _Bubble(icon: Icons.bolt_rounded, text: 'Token 4821-0937…', color: p.orangeInk),
        ),
        Positioned(
          top: 18,
          left: 10,
          child: _Bubble(icon: Icons.south_west_rounded, text: '+₦15,000 from Chiamaka', color: p.greenInk),
        ),
      ]),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({required this.icon, required this.text, required this.color});
  final IconData icon;
  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: context.colors.surfaceContainerLow,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: context.colors.outlineVariant),
        boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.08), blurRadius: 12, offset: const Offset(0, 4))],
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 16, color: color),
        const SizedBox(width: 6),
        Text(text, style: context.text.labelMedium?.copyWith(fontWeight: FontWeight.w600)),
      ]),
    );
  }
}

/// Shared layout for onboarding steps.
class _Step extends StatelessWidget {
  const _Step({required this.title, required this.subtitle, required this.children, this.footer});
  final String title;
  final String subtitle;
  final List<Widget> children;
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: Column(children: [
          Expanded(
            child: ListView(padding: const EdgeInsets.fromLTRB(24, 8, 24, 24), children: [
              Text(title, style: context.text.headlineSmall),
              const SizedBox(height: 8),
              Text(subtitle, style: context.text.bodyLarge?.copyWith(color: context.colors.onSurfaceVariant)),
              const SizedBox(height: 28),
              ...children,
            ]),
          ),
          if (footer != null) Padding(padding: const EdgeInsets.fromLTRB(24, 0, 24, 16), child: footer),
        ]),
      ),
    );
  }
}

class PhoneScreen extends ConsumerStatefulWidget {
  const PhoneScreen({super.key, required this.login});
  final bool login;

  @override
  ConsumerState<PhoneScreen> createState() => _PhoneScreenState();
}

class _PhoneScreenState extends ConsumerState<PhoneScreen> {
  final phone = TextEditingController();
  bool busy = false;

  Future<void> _next() async {
    final digits = phone.text.replaceAll(RegExp(r'\D'), '');
    if (digits.length < 10) return showInfo(context, 'Enter your 11-digit phone number');
    final draft = ref.read(draftProvider.notifier);
    draft.update((d) => d.copyWith(phone: digits, purpose: widget.login ? OtpPurpose.login : OtpPurpose.signup));
    if (widget.login) {
      context.push('/login-pin');
      return;
    }
    setState(() => busy = true);
    try {
      await ref.read(apiProvider).requestOtp(digits, OtpPurpose.signup);
      if (mounted) context.push('/otp');
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return _Step(
      title: widget.login ? 'Welcome back' : 'What’s your phone number?',
      subtitle: widget.login ? 'Sign in with the number on your Ruwa account.' : 'We’ll text you a 6-digit code to confirm it’s you.',
      footer: FilledButton(onPressed: busy ? null : _next, child: Text(busy ? 'Sending code…' : 'Continue')),
      children: [
        TextField(
          controller: phone,
          autofocus: true,
          keyboardType: TextInputType.phone,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(11)],
          style: context.text.titleLarge,
          decoration: const InputDecoration(labelText: 'Phone number', hintText: '0803 123 4567', prefixText: '🇳🇬  '),
          onSubmitted: (_) => _next(),
        ),
        if (ref.watch(apiProvider).isDemo) ...[
          const SizedBox(height: 12),
          Text('Demo: any Nigerian number works. The code is 123456 and the PIN is 2580.',
              style: context.text.bodySmall?.copyWith(color: context.colors.onSurfaceVariant)),
        ],
      ],
    );
  }
}

class OtpScreen extends ConsumerStatefulWidget {
  const OtpScreen({super.key});

  @override
  ConsumerState<OtpScreen> createState() => _OtpScreenState();
}

class _OtpScreenState extends ConsumerState<OtpScreen> {
  final code = TextEditingController();
  bool busy = false;

  Future<void> _verify() async {
    if (code.text.length != 6) return;
    final draft = ref.read(draftProvider);
    setState(() => busy = true);
    try {
      final token = await ref.read(apiProvider).verifyOtp(draft.phone, code.text);
      ref.read(draftProvider.notifier).update((d) => d.copyWith(verificationToken: token));
      if (!mounted) return;
      context.push(draft.purpose == OtpPurpose.resetPin ? '/new-pin' : '/profile');
    } catch (e) {
      if (mounted) showError(context, e);
      code.clear();
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final draft = ref.watch(draftProvider);
    return _Step(
      title: 'Enter the code',
      subtitle: 'We sent a 6-digit code to ${draft.phone}.',
      footer: FilledButton(onPressed: busy ? null : _verify, child: Text(busy ? 'Checking…' : 'Verify')),
      children: [
        TextField(
          controller: code,
          autofocus: true,
          keyboardType: TextInputType.number,
          textAlign: TextAlign.center,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
          style: context.text.headlineMedium?.copyWith(letterSpacing: 12),
          decoration: const InputDecoration(hintText: '••••••'),
          onChanged: (v) => v.length == 6 ? _verify() : null,
        ),
        const SizedBox(height: 12),
        TextButton(
          onPressed: () async {
            try {
              await ref.read(apiProvider).requestOtp(draft.phone, draft.purpose);
              if (context.mounted) showInfo(context, 'New code sent');
            } catch (e) {
              if (context.mounted) showError(context, e);
            }
          },
          child: const Text('Send a new code'),
        ),
      ],
    );
  }
}

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  final first = TextEditingController();
  final last = TextEditingController();
  final email = TextEditingController();

  void _next() {
    if (first.text.trim().isEmpty || last.text.trim().isEmpty) return showInfo(context, 'Enter your first and last name');
    ref.read(draftProvider.notifier).update((d) => d.copyWith(
          firstName: first.text.trim(),
          lastName: last.text.trim(),
          email: email.text.trim().isEmpty ? null : email.text.trim(),
        ));
    context.push('/create-pin');
  }

  @override
  Widget build(BuildContext context) {
    return _Step(
      title: 'Tell us about you',
      subtitle: 'Use the name on your BVN so we can verify you quickly.',
      footer: FilledButton(onPressed: _next, child: const Text('Continue')),
      children: [
        TextField(controller: first, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'First name')),
        const SizedBox(height: 14),
        TextField(controller: last, textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Last name')),
        const SizedBox(height: 14),
        TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email (optional)')),
      ],
    );
  }
}

/// Create (and confirm) a PIN, for sign-up or a PIN reset.
class CreatePinScreen extends ConsumerStatefulWidget {
  const CreatePinScreen({super.key, this.reset = false});
  final bool reset;

  @override
  ConsumerState<CreatePinScreen> createState() => _CreatePinScreenState();
}

class _CreatePinScreenState extends ConsumerState<CreatePinScreen> {
  String first = '';
  String pin = '';
  bool error = false;
  bool busy = false;

  Future<void> _digit(String d) async {
    if (pin.length >= 4 || busy) return;
    setState(() {
      pin += d;
      error = false;
    });
    if (pin.length < 4) return;
    await Future<void>.delayed(const Duration(milliseconds: 150));
    if (first.isEmpty) {
      setState(() {
        first = pin;
        pin = '';
      });
      return;
    }
    if (pin != first) {
      setState(() {
        error = true;
        pin = '';
        first = '';
      });
      if (mounted) showInfo(context, 'The PINs did not match. Try again.');
      return;
    }
    await _submit();
  }

  Future<void> _submit() async {
    final draft = ref.read(draftProvider);
    final api = ref.read(apiProvider);
    setState(() => busy = true);
    try {
      if (widget.reset) {
        await api.resetPin(draft.verificationToken!, pin);
        if (!mounted) return;
        showInfo(context, 'PIN changed. Sign in with your new PIN.');
        context.go('/login-pin');
      } else {
        await api.signup(verificationToken: draft.verificationToken!, firstName: draft.firstName, lastName: draft.lastName, email: draft.email, pin: pin);
        ref.read(draftProvider.notifier).reset();
        refreshAll(ref);
      }
    } catch (e) {
      if (mounted) showError(context, e);
      setState(() {
        pin = '';
        first = '';
        error = true;
      });
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final confirming = first.isNotEmpty;
    return Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
          child: Column(children: [
            Text(confirming ? 'Confirm your PIN' : (widget.reset ? 'Choose a new PIN' : 'Create your PIN'), style: context.text.headlineSmall),
            const SizedBox(height: 8),
            Text(
              'You’ll use these 4 digits to sign in and approve every payment. Avoid 1234 or repeated digits.',
              textAlign: TextAlign.center,
              style: context.text.bodyMedium?.copyWith(color: context.colors.onSurfaceVariant),
            ),
            const Spacer(),
            PinDots(length: pin.length, error: error),
            if (busy) const Padding(padding: EdgeInsets.only(top: 16), child: CircularProgressIndicator()),
            const Spacer(),
            PinPad(onDigit: _digit, onBackspace: () => setState(() => pin = pin.isEmpty ? pin : pin.substring(0, pin.length - 1))),
          ]),
        ),
      ),
    );
  }
}

class LoginPinScreen extends ConsumerStatefulWidget {
  const LoginPinScreen({super.key});

  @override
  ConsumerState<LoginPinScreen> createState() => _LoginPinScreenState();
}

class _LoginPinScreenState extends ConsumerState<LoginPinScreen> {
  String pin = '';
  bool error = false;
  bool busy = false;

  Future<void> _digit(String d) async {
    if (pin.length >= 4 || busy) return;
    setState(() {
      pin += d;
      error = false;
    });
    if (pin.length < 4) return;
    setState(() => busy = true);
    try {
      await ref.read(apiProvider).login(ref.read(draftProvider).phone, pin);
      refreshAll(ref);
    } catch (e) {
      if (mounted) showError(context, e);
      setState(() {
        error = true;
        pin = '';
      });
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _forgot() async {
    final phone = ref.read(draftProvider).phone;
    try {
      await ref.read(apiProvider).requestOtp(phone, OtpPurpose.resetPin);
      ref.read(draftProvider.notifier).update((d) => d.copyWith(purpose: OtpPurpose.resetPin));
      if (mounted) context.push('/otp');
    } catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
          child: Column(children: [
            const RuwaLogo(size: 52),
            const SizedBox(height: 18),
            Text('Enter your PIN', style: context.text.headlineSmall),
            const SizedBox(height: 6),
            Text(ref.watch(draftProvider).phone, style: context.text.bodyMedium?.copyWith(color: context.colors.onSurfaceVariant)),
            const Spacer(),
            PinDots(length: pin.length, error: error),
            if (busy) const Padding(padding: EdgeInsets.only(top: 16), child: CircularProgressIndicator()),
            const Spacer(),
            PinPad(onDigit: _digit, onBackspace: () => setState(() => pin = pin.isEmpty ? pin : pin.substring(0, pin.length - 1))),
            TextButton(onPressed: _forgot, child: const Text('Forgot your PIN?')),
          ]),
        ),
      ),
    );
  }
}
