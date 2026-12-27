import { withTx } from '../db/pool.ts';
import { walletAccountId } from '../ledger/ledger.ts';
import { hashSecret, randomDigits, randomToken, sha256, verifySecret } from '../lib/crypto.ts';
import { AppError, badRequest, conflict, unauthorized } from '../lib/errors.ts';
import { normalizePhone } from '../lib/phone.ts';
import { SmsNotSent } from '../providers/twilio.ts';
import { audit, notify, type Ctx } from './context.ts';

export type OtpPurpose = 'signup' | 'login' | 'reset_pin';
const OTP_TTL_MS = 10 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface TokenSigner {
  sign(payload: Record<string, unknown>, opts: { expiresIn: string }): string;
}

export async function requestOtp(ctx: Ctx, rawPhone: string, purpose: OtpPurpose) {
  const phone = normalizePhone(rawPhone);
  const existing = await ctx.db.query('select 1 from users where phone = $1', [phone]);
  if (purpose === 'signup' && existing.rowCount) {
    throw conflict('PHONE_IN_USE', 'This number already has a Ruwa account. Sign in instead.');
  }
  if (purpose !== 'signup' && !existing.rowCount) {
    throw new AppError(404, 'NO_ACCOUNT', 'No Ruwa account uses this number yet');
  }
  const recent = await ctx.db.query<{ n: string }>(
    `select count(*) n from otp_codes where phone = $1 and created_at > now() - interval '10 minutes'`,
    [phone],
  );
  if (Number(recent.rows[0]!.n) >= 5) throw new AppError(429, 'TOO_MANY_CODES', 'Too many codes requested. Try again in 10 minutes.');

  // The fixed code is only for the fake SMS sender. Real texts always carry a random one.
  const code = ctx.config.SANDBOX && !ctx.providers.sms.delivers ? ctx.config.OTP_DEV_CODE : randomDigits(6);
  const { rows } = await ctx.db.query<{ id: string }>('insert into otp_codes (phone, code_hash, purpose, expires_at) values ($1,$2,$3,$4) returning id', [
    phone,
    sha256(`${phone}:${code}`),
    purpose,
    new Date(Date.now() + OTP_TTL_MS),
  ]);
  try {
    await ctx.providers.sms.sendOtp(phone, code);
  } catch (err) {
    // Retire the unsent code so an earlier one still works. The row stays, so
    // failed attempts still count towards the limit above.
    if (!(err instanceof SmsNotSent) || err.definite) {
      await ctx.db.query('update otp_codes set consumed_at = now() where id = $1', [rows[0]!.id]);
    }
    throw err;
  }
  return { phone, expiresInSeconds: OTP_TTL_MS / 1000 };
}

export async function verifyOtp(ctx: Ctx, signer: TokenSigner, rawPhone: string, code: string) {
  const phone = normalizePhone(rawPhone);
  const { rows } = await ctx.db.query<{ id: string; code_hash: string; attempts: number; purpose: OtpPurpose }>(
    `select id, code_hash, attempts, purpose from otp_codes
     where phone = $1 and consumed_at is null and expires_at > now()
     order by created_at desc limit 1`,
    [phone],
  );
  const otp = rows[0];
  if (!otp || otp.attempts >= 5) throw badRequest('OTP_EXPIRED', 'That code has expired. Request a new one.');
  if (otp.code_hash !== sha256(`${phone}:${code}`)) {
    await ctx.db.query('update otp_codes set attempts = attempts + 1 where id = $1', [otp.id]);
    throw badRequest('OTP_INVALID', 'That code is not correct');
  }
  // Consume atomically so a code can only be used once even under concurrent requests.
  const consumed = await ctx.db.query(
    'update otp_codes set consumed_at = now() where id = $1 and consumed_at is null returning id',
    [otp.id],
  );
  if (!consumed.rowCount) throw badRequest('OTP_EXPIRED', 'That code has already been used. Request a new one.');
  const verificationToken = signer.sign({ typ: 'phone', phone, purpose: otp.purpose }, { expiresIn: '15m' });
  return { verificationToken, purpose: otp.purpose };
}

function assertPin(pin: string) {
  if (!/^\d{4}$/.test(pin)) throw badRequest('INVALID_PIN', 'Your PIN must be 4 digits');
  if (/^(\d)\1{3}$/.test(pin) || ['1234', '4321', '0123', '9876'].includes(pin)) {
    throw badRequest('WEAK_PIN', 'Choose a PIN that is harder to guess');
  }
}

async function issueTokens(ctx: Ctx, signer: TokenSigner, userId: string, deviceName?: string) {
  const refreshToken = randomToken();
  await ctx.db.query(
    'insert into sessions (user_id, refresh_token_hash, device_name, expires_at) values ($1,$2,$3,$4)',
    [userId, sha256(refreshToken), deviceName ?? null, new Date(Date.now() + REFRESH_TTL_MS)],
  );
  return {
    accessToken: signer.sign({ typ: 'customer', sub: userId }, { expiresIn: '30m' }),
    refreshToken,
    expiresInSeconds: 1800,
  };
}

export async function signup(
  ctx: Ctx,
  signer: TokenSigner,
  verified: { phone: string; purpose: string },
  input: { firstName: string; lastName: string; email?: string; pin: string; deviceName?: string },
) {
  if (verified.purpose !== 'signup') throw unauthorized('Verify your phone number first');
  assertPin(input.pin);
  const pinHash = await hashSecret(input.pin);
  const userId = await withTx(ctx.db, async (tx) => {
    const exists = await tx.query('select 1 from users where phone = $1', [verified.phone]);
    if (exists.rowCount) throw conflict('PHONE_IN_USE', 'This number already has a Ruwa account');
    const baseTag = input.firstName.toLowerCase().replace(/[^a-z]/g, '').slice(0, 12) || 'ruwa';
    const { rows } = await tx.query<{ id: string }>(
      `insert into users (phone, email, first_name, last_name, pin_hash, country, tag)
       values ($1,$2,$3,$4,$5,$6, $7 || lpad((floor(random()*10000))::text, 4, '0'))
       returning id`,
      [verified.phone, input.email ?? null, input.firstName.trim(), input.lastName.trim(), pinHash, ctx.config.COUNTRY, baseTag],
    );
    const id = rows[0]!.id;
    await walletAccountId(tx, id, 'NGN');
    await notify(tx, id, 'Welcome to Ruwa', 'Verify your BVN to start adding and sending money.', 'account');
    await audit(tx, { actorType: 'customer', actorId: id, action: 'customer.signup', targetType: 'user', targetId: id });
    return id;
  });
  return { userId, ...(await issueTokens(ctx, signer, userId, input.deviceName)) };
}

export async function login(ctx: Ctx, signer: TokenSigner, rawPhone: string, pin: string, deviceName?: string) {
  const phone = normalizePhone(rawPhone);
  const { rows } = await ctx.db.query<{ id: string; pin_hash: string; status: string }>(
    'select id, pin_hash, status from users where phone = $1',
    [phone],
  );
  const user = rows[0];
  // Lock out after 5 wrong PINs in 15 minutes.
  if (user) {
    const fails = await ctx.db.query<{ n: string }>(
      `select count(*) n from audit_log where action = 'customer.login_failed' and actor_id = $1 and created_at > now() - interval '15 minutes'`,
      [user.id],
    );
    if (Number(fails.rows[0]!.n) >= 5) throw new AppError(429, 'LOCKED', 'Too many wrong PINs. Try again in 15 minutes or reset your PIN.');
  }
  if (!user || !(await verifySecret(pin, user.pin_hash))) {
    if (user) await audit(ctx.db, { actorType: 'customer', actorId: user.id, action: 'customer.login_failed' });
    throw unauthorized('Phone number or PIN is not correct');
  }
  if (user.status === 'closed') throw unauthorized('This account is closed');
  await audit(ctx.db, { actorType: 'customer', actorId: user.id, action: 'customer.login', data: { deviceName } });
  return { userId: user.id, ...(await issueTokens(ctx, signer, user.id, deviceName)) };
}

export async function refresh(ctx: Ctx, signer: TokenSigner, refreshToken: string) {
  const { rows } = await ctx.db.query<{ id: string; user_id: string; device_name: string | null }>(
    `update sessions set revoked_at = now()
     where refresh_token_hash = $1 and revoked_at is null and expires_at > now()
     returning id, user_id, device_name`,
    [sha256(refreshToken)],
  );
  if (!rows[0]) throw unauthorized();
  return issueTokens(ctx, signer, rows[0].user_id, rows[0].device_name ?? undefined);
}

export async function logout(ctx: Ctx, refreshToken: string) {
  await ctx.db.query('update sessions set revoked_at = now() where refresh_token_hash = $1', [sha256(refreshToken)]);
}

export async function resetPin(ctx: Ctx, verified: { phone: string; purpose: string }, pin: string) {
  if (verified.purpose !== 'reset_pin') throw unauthorized('Verify your phone number first');
  assertPin(pin);
  const { rows } = await ctx.db.query<{ id: string }>('update users set pin_hash = $2, updated_at = now() where phone = $1 returning id', [
    verified.phone,
    await hashSecret(pin),
  ]);
  if (!rows[0]) throw unauthorized();
  await ctx.db.query('update sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [rows[0].id]);
  await notify(ctx.db, rows[0].id, 'PIN changed', 'Your Ruwa PIN was changed. If this was not you, contact support now.', 'security');
  await audit(ctx.db, { actorType: 'customer', actorId: rows[0].id, action: 'customer.pin_reset' });
}

/** Checks the transaction PIN that every money movement requires. */
export async function checkPin(ctx: Ctx, userId: string, pin: string) {
  const { rows } = await ctx.db.query<{ pin_hash: string }>('select pin_hash from users where id = $1', [userId]);
  const fails = await ctx.db.query<{ n: string }>(
    `select count(*) n from audit_log where action = 'customer.pin_failed' and actor_id = $1 and created_at > now() - interval '15 minutes'`,
    [userId],
  );
  if (Number(fails.rows[0]!.n) >= 5) throw new AppError(429, 'LOCKED', 'Too many wrong PINs. Try again in 15 minutes.');
  if (!(await verifySecret(pin, rows[0]?.pin_hash))) {
    await audit(ctx.db, { actorType: 'customer', actorId: userId, action: 'customer.pin_failed' });
    throw new AppError(401, 'WRONG_PIN', 'That PIN is not correct');
  }
}
