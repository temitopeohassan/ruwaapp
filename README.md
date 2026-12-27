# Ruwa

Ruwa is an everyday money app for Nigeria. Customers hold naira, add and withdraw money, pay bills, send money to other Ruwa users and to any bank, and talk to support. They only ever see naira (and later US dollars). Tokens, networks, wallet addresses and gas are never shown.

This repo holds the MVP: sign-up and KYC, a naira wallet, adding and withdrawing money, bill payments, transfers, notifications, support, and a staff console. Dollar balances, conversion and borrowing exist as feature flags and are switched off.

| Light | Dark |
|---|---|
| ![Home, light](screenshots/app/app-02-home-light.png) | ![Home, dark](screenshots/app/app-02-home-dark.png) |

More screenshots: [`screenshots/app`](screenshots/app) (the phone app) and [`screenshots/console`](screenshots/console) (the staff dashboard), each in light and dark.

## What's in the repo

```
apps/
  mobile/        Flutter app (Riverpod, go_router) for Android and iOS
  console/       Next.js staff console
  website/       React + Vite landing page
  api/           Fastify API, reconciliation worker, payment webhooks (PostgreSQL)
packages/
  dart/
    ruwa_money/  Naira formatting and parsing in kobo
    ruwa_api/    Typed API client, plus an offline demo backend
    ruwa_ui/     Theme (Dark Orange + Dark Green, light and dark) and shared widgets
  ts/
    money/       @ruwa/money: kobo maths shared by the API and console
screenshots/     App and console screenshots
.github/workflows/
  ci.yml         API tests against Postgres, console and website builds, Dart analyze and tests
  android.yml    Builds the release APK
  ios.yml        Builds an unsigned IPA for sideloading
```

TypeScript packages use pnpm workspaces and Turborepo. Dart packages use a pub workspace (root `pubspec.yaml`).

## How money works

- **Ledger first.** Every balance comes from a double-entry, append-only ledger (`apps/api/src/ledger`). Each journal entry must balance per currency; the database enforces this with a deferred constraint trigger, and postings cannot be updated or deleted. Mistakes are fixed by posting the exact reverse entry.
- **Integers only.** Amounts are kobo, stored as `bigint`. No floats anywhere.
- **Idempotent.** Every money `POST` takes an `Idempotency-Key` header. Retrying returns the first result and never moves money twice.
- **Money out is reserved first.** Funds move into a clearing account, the provider is called with our reference, then the payment is settled or reversed. A settlement can come from the provider's reply, a signed webhook, or the reconciliation worker, whichever arrives first.
- **Limits by KYC tier.** Daily debit limits are tier 0: ₦0, tier 1 (BVN): ₦50,000, tier 2 (ID): ₦200,000, tier 3: ₦5,000,000.
- **Withdrawal fees.** ₦10 up to ₦5,000, ₦25 up to ₦50,000, ₦50 above that.

## Running locally

You need Node 22+, pnpm 10, Docker (for Postgres) and Flutter 3.50.

```bash
docker compose up -d
```

```bash
pnpm install
```

```bash
pnpm db:migrate && pnpm db:seed
```

```bash
pnpm --filter @ruwa/api dev
```

The API runs on http://localhost:4000. In another terminal, start the console on http://localhost:3000:

```bash
pnpm --filter @ruwa/console dev
```

The landing page needs no API. It opens on http://localhost:5173:

```bash
pnpm --filter @ruwa/website dev
```

Run the phone app against your local API (on an Android emulator use `http://10.0.2.2:4000`):

```bash
cd apps/mobile && flutter run --dart-define=API_BASE_URL=http://localhost:4000
```

Without `API_BASE_URL` the app runs as an **offline demo** with sample data, so it works on a phone with no backend. A "Demo · no real money" ribbon shows when it does.

### Tests

```bash
pnpm --filter @ruwa/api test
```

The API tests need Postgres and create a `ruwa_test` database (override with `TEST_DATABASE_URL`). They cover the ledger (balancing, append-only, overdraft protection, 20 concurrent transfers) and the full flows: sign-up, KYC, deposits, transfers, withdrawals and bill payments.

```bash
cd apps/mobile && flutter analyze && flutter test
```

### Demo logins

| Where | Login |
|---|---|
| Console | `admin@ruwa.app`, `support@ruwa.app`, `compliance@ruwa.app` or `finance@ruwa.app`, password `ruwa-admin-2026` |
| App (against the seeded API) | phone `08030000001` to `08030000036`, PIN `2580` |
| App sign-up | any phone number; the sandbox OTP is `123456` (unless Twilio is set up) |
| App offline demo | tap **Explore the demo account**, PIN `2580` |

### Sandbox test values

The API starts in sandbox mode (`SANDBOX=true`) with fake providers. These values trigger specific outcomes:

| Input | Result |
|---|---|
| Bank account ending `13` | Withdrawal fails and is refunded |
| Bank account ending `99` | Withdrawal stays pending until reconciliation |
| Bank account `0000000000` | Account name can't be found |
| BVN starting `000` | BVN doesn't match the name |
| BVN starting `111` | Sent to manual review in the console |
| Bill customer number ending `13` | Bill payment fails and is refunded |

In sandbox, `POST /v1/dev/fund` credits a wallet as if a bank transfer arrived.

## Getting the app on a phone

The workflows run on every push. Open the repo's **Actions** tab, pick a run, and download the artifact at the bottom of the page.

### Android (APK)

1. Download `ruwa-android-apk` from a successful **Android APK** run and unzip it.
2. Send the `.apk` to the phone, open it, and allow installs from that source when Android asks.

Without signing secrets the APK is signed with a debug key, which is fine for testing. To sign with your own key, add these repository secrets:

- `ANDROID_KEYSTORE_BASE64`: the `.jks` file, base64 encoded
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

### iPhone (IPA)

1. Download `ruwa-ios-ipa` from a successful **iOS IPA** run and unzip it.
2. Install the `.ipa` with a sideloader: [Sideloadly](https://sideloadly.io), [AltStore](https://altstore.io) or SideStore. The sideloader signs it with your Apple ID.
3. With a free Apple ID, the app must be re-signed every 7 days.

The IPA is built unsigned on purpose, so no Apple certificates are needed in CI.

### Pointing a build at a real API

By default both builds are the offline demo. To build against a server, set a repository variable `API_BASE_URL` (Settings → Secrets and variables → Actions → Variables), or run the workflow by hand and fill in **API base URL**.

Pushing a tag like `v0.1.0` also attaches the APK and IPA to a GitHub release.

## Configuration (API)

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | `postgres://ruwa:ruwa@localhost:5432/ruwa` | |
| `PORT` | `4000` | |
| `JWT_SECRET` | dev value | Must be set in production |
| `WEBHOOK_SECRET` | dev value | HMAC-SHA512 key for `x-ruwa-signature` |
| `SANDBOX` | `true` | Must be `false` in production |
| `CORS_ORIGINS` | `*` | Comma-separated list for the console's origin |
| `PAYSTACK_SECRET_KEY` | none | `sk_test_…` when `SANDBOX=true`, `sk_live_…` when `false` |
| `PAYSTACK_WEBHOOK_SECRET` | none | `whsec_…` signing secret. Without it, the older `x-paystack-signature` header is checked |
| `PAYSTACK_DEPOSITS` | `false` | `true` also uses Paystack for account numbers and deposits |
| `PAYSTACK_PREFERRED_BANK` | `test-bank` / `wema-bank` | With deposits on: bank that issues customer account numbers (sandbox / live) |
| `PAYSTACK_CUSTOMER_EMAIL_DOMAIN` | `customers.ruwa.app` | Paystack needs an email per customer; Ruwa sends `<user id>@<domain>`. Use a domain you own |
| `RELOADLY_CLIENT_ID`, `RELOADLY_CLIENT_SECRET` | none | Sandbox credentials when `SANDBOX=true`, live ones when `false` |
| `TWILIO_ACCOUNT_SID` | none | `AC…` from the Twilio console |
| `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET` | none | An API key (`SK…`) and its secret, not the account's auth token |
| `TWILIO_SENDER` | none | Registered sender name such as `Ruwa` (up to 11 characters), a Twilio number (`+…`) or a Messaging Service (`MG…`) |

The console reads `NEXT_PUBLIC_API_URL` (default `http://localhost:4000`).

## Payment partners

In sandbox mode, a partner without credentials falls back to the built-in fake, so you can connect one at a time. Set the same variables for the API and the worker.

**Paystack: BVN checks**

- `POST /v1/kyc/bvn` also needs `bankCode` and `accountNumber` for a bank account linked to the BVN. `GET /v1/config` returns `kyc.requiresBankAccount` so the app knows to ask, and `GET /v1/kyc/banks` lists the banks. Paystack does not check the date of birth.
- The reply is `pending`. Paystack answers by webhook; the customer then moves to Tier 1 and is notified. Without an answer in 15 minutes they can try again.
- Paystack's docs describe this check for businesses that use its dedicated account numbers. Confirm with Paystack that your business may use it for BVN checks alone.
- With `PAYSTACK_DEPOSITS=true`, verified customers also get an account number (dedicated accounts must be enabled on the business). Deposits are read back from Paystack before the wallet is credited. The customer gets the full amount and Paystack's fee is booked to `NGN:provider_fees`.
- In the Paystack dashboard, set the webhook URL to `https://<api host>/webhooks/paystack`.
- For a test BVN check, use the test credential in [Paystack's guide](https://paystack.com/docs/identity-verification/validate-customer/).

**Reloadly: airtime, data, electricity and TV**

- The Reloadly wallet must be in naira and topped up in advance. Any other currency is refused, because bills are priced and settled in naira.
- Billers and plans come from Reloadly and are cached for an hour.
- A payment with an unknown outcome stays pending with the money held. The worker looks it up by our reference, and refunds it only if Reloadly reports a failure or has no record of it after 24 hours.
- Optional: point a Reloadly webhook at `https://<api host>/webhooks/reloadly` to settle sooner. Its contents are not trusted; the result is always read back from Reloadly.
- Reloadly cannot look up the name on a meter or smartcard, so the app must ask customers to double-check the number.

**Twilio: SMS sign-in codes**

- Set all four `TWILIO_…` variables. Codes are then random and texted for real, even when `SANDBOX=true`, so the fixed `123456` stops working. Leave them unset to keep it.
- Register the sender name with Twilio first, even for testing. [Twilio's Nigeria guidelines](https://www.twilio.com/en-us/guidelines/ng/sms) say registration is required and takes about 3 weeks, and that texts from ordinary international numbers fail on MTN, Airtel and 9mobile.
- In Twilio, allow SMS to Nigeria under Messaging geographic permissions, and switch off other countries. Ruwa only texts Nigerian numbers.
- Twilio accepting a text does not mean it arrived. Delivery failures, including numbers on Do Not Disturb, show in the Twilio console's message logs, not in the app.

**Not connected yet:** deposits and withdrawals, which wait on a partner. In sandbox mode they use the fakes; in live mode the app shows them as unavailable. Live mode (`SANDBOX=false`) refuses to start until Paystack, Reloadly and Twilio are all set.

## Changes from the architecture doc

- Plain SQL migrations (`apps/api/migrations`) instead of Prisma, so the ledger's triggers and constraints are written out in full.
- No Redis yet. Idempotency, sessions and rate limits use Postgres and memory, which is enough for one API instance.
- The Dart API client is written by hand rather than generated from an OpenAPI spec.
- The device-key plugin (Kotlin/Swift) isn't built yet. The app uses a PIN and secure storage for tokens.
- `packages/ts` only has `@ruwa/money` so far.
- Providers sit behind interfaces in `apps/api/src/providers`. Paystack (KYC), Reloadly (bills) and Twilio (SMS codes) are real; deposits and withdrawals are still sandbox fakes.

## Colours

Dark Orange `#FF8C00` is for buttons and highlights; Dark Green `#006400` is the brand colour for headers and positive amounts. Light, Dark and Auto modes are in **Account → Appearance** in the app and at the top right of the console.
