import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:material_ui/material_ui.dart';
import 'package:ruwa_api/ruwa_api.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Set at build time: `--dart-define=API_BASE_URL=https://api.example.com`.
/// When empty the app runs the offline demo, which is what sideloaded test
/// builds use unless a URL is given.
const apiBaseUrl = String.fromEnvironment('API_BASE_URL');

final prefsProvider = Provider<SharedPreferences>((ref) => throw UnimplementedError('overridden in main'));
final apiProvider = Provider<RuwaApi>((ref) => throw UnimplementedError('overridden in main'));

/// True while the customer is signed in. Also drives router redirects.
final sessionProvider = Provider<ValueNotifier<bool>>((ref) => throw UnimplementedError('overridden in main'));

/// Where refresh tokens live: the platform keychain/keystore on phones.
class TokenStore {
  TokenStore(this._prefs);
  final SharedPreferences _prefs;
  static const _key = 'ruwa.tokens';
  final _secure = const FlutterSecureStorage();

  Future<AuthTokens?> read() async {
    final raw = kIsWeb ? _prefs.getString(_key) : await _secure.read(key: _key);
    if (raw == null) return null;
    final parts = raw.split('\n');
    return parts.length == 2 ? AuthTokens(accessToken: parts[0], refreshToken: parts[1]) : null;
  }

  Future<void> write(AuthTokens? t) async {
    final raw = t == null ? null : '${t.accessToken}\n${t.refreshToken}';
    if (kIsWeb) {
      raw == null ? await _prefs.remove(_key) : await _prefs.setString(_key, raw);
    } else {
      raw == null ? await _secure.delete(key: _key) : await _secure.write(key: _key, value: raw);
    }
  }
}

// ── Appearance ──

class ThemeModeNotifier extends Notifier<ThemeMode> {
  static const _key = 'ruwa.theme';

  @override
  ThemeMode build() => switch (ref.read(prefsProvider).getString(_key)) {
        'light' => ThemeMode.light,
        'dark' => ThemeMode.dark,
        _ => ThemeMode.system,
      };

  void set(ThemeMode mode) {
    state = mode;
    ref.read(prefsProvider).setString(_key, mode.name);
  }
}

final themeModeProvider = NotifierProvider<ThemeModeNotifier, ThemeMode>(ThemeModeNotifier.new);

class HideBalanceNotifier extends Notifier<bool> {
  @override
  bool build() => ref.read(prefsProvider).getBool('ruwa.hideBalance') ?? false;
  void toggle() {
    state = !state;
    ref.read(prefsProvider).setBool('ruwa.hideBalance', state);
  }
}

final hideBalanceProvider = NotifierProvider<HideBalanceNotifier, bool>(HideBalanceNotifier.new);

// ── Onboarding draft ──

class Draft {
  const Draft({this.phone = '', this.purpose = OtpPurpose.signup, this.verificationToken, this.firstName = '', this.lastName = '', this.email});
  final String phone;
  final OtpPurpose purpose;
  final String? verificationToken;
  final String firstName;
  final String lastName;
  final String? email;

  Draft copyWith({String? phone, OtpPurpose? purpose, String? verificationToken, String? firstName, String? lastName, String? email}) => Draft(
        phone: phone ?? this.phone,
        purpose: purpose ?? this.purpose,
        verificationToken: verificationToken ?? this.verificationToken,
        firstName: firstName ?? this.firstName,
        lastName: lastName ?? this.lastName,
        email: email ?? this.email,
      );
}

class DraftNotifier extends Notifier<Draft> {
  @override
  Draft build() => const Draft();
  void update(Draft Function(Draft d) f) => state = f(state);
  void reset() => state = const Draft();
}

final draftProvider = NotifierProvider<DraftNotifier, Draft>(DraftNotifier.new);

// ── Server data ──

final configProvider = FutureProvider<AppConfig>((ref) => ref.watch(apiProvider).config());
final meProvider = FutureProvider<Me>((ref) => ref.watch(apiProvider).me());
final walletProvider = FutureProvider<Wallet>((ref) => ref.watch(apiProvider).wallet());
final activityProvider = FutureProvider<TxPage>((ref) => ref.watch(apiProvider).transactions(limit: 50));
final notificationsProvider = FutureProvider<NotificationsPage>((ref) => ref.watch(apiProvider).notifications());
final ticketsProvider = FutureProvider<List<TicketSummary>>((ref) => ref.watch(apiProvider).tickets());
final ticketProvider = FutureProvider.family<Ticket, String>((ref, id) => ref.watch(apiProvider).ticket(id));
final txnProvider = FutureProvider.family<Txn, String>((ref, id) => ref.watch(apiProvider).transaction(id));
final billersProvider = FutureProvider.family<List<Biller>, String>((ref, category) => ref.watch(apiProvider).billers(category: category));
final banksProvider = FutureProvider<List<Bank>>((ref) => ref.watch(apiProvider).banks());
final kycBanksProvider = FutureProvider<List<Bank>>((ref) => ref.watch(apiProvider).kycBanks());
final beneficiariesProvider = FutureProvider<List<Beneficiary>>((ref) => ref.watch(apiProvider).beneficiaries());

/// Call after anything that moves money.
void refreshMoney(WidgetRef ref) {
  ref.invalidate(walletProvider);
  ref.invalidate(meProvider);
  ref.invalidate(activityProvider);
  ref.invalidate(notificationsProvider);
  ref.invalidate(beneficiariesProvider);
}

void refreshAll(WidgetRef ref) {
  refreshMoney(ref);
  ref.invalidate(ticketsProvider);
  ref.invalidate(configProvider);
}
