/**
 * Twilio: sign-in codes by SMS, through the Messages API.
 * Docs: https://www.twilio.com/docs/messaging/api/message-resource
 *
 * Ruwa creates and checks the codes itself; Twilio only carries the text.
 */
import { z } from 'zod';
import { AppError } from '../lib/errors.ts';
import { maskPhone } from '../lib/phone.ts';
import { ProviderError, requestJson, type FetchFn } from './http.ts';
import type { SmsProvider } from './types.ts';

/** Matches how long a code is valid, so a delayed text never carries a dead code. */
const VALIDITY_SECONDS = 600;

/** The number itself cannot get texts: invalid, not a mobile, or opted out. */
const BAD_NUMBER = new Set([21211, 21610, 21614]);

const messageSchema = z.object({ sid: z.string() });

/** `definite` is false when the text may still arrive, for example after a timeout. */
export class SmsNotSent extends AppError {
  constructor(
    status: number,
    code: string,
    message: string,
    public readonly definite: boolean,
  ) {
    super(status, code, message);
  }
}

export interface TwilioOptions {
  accountSid: string;
  apiKeySid: string;
  apiKeySecret: string;
  /** Sender name, +number, or Messaging Service SID (MG…). */
  sender: string;
  fetch?: FetchFn;
  log?: { warn: (obj: unknown, msg: string) => void };
}

export class TwilioSms implements SmsProvider {
  delivers = true;

  constructor(private opts: TwilioOptions) {}

  async sendOtp(phone: string, code: string) {
    const { accountSid, apiKeySid, apiKeySecret, sender } = this.opts;
    try {
      const raw = await requestJson(this.opts.fetch ?? fetch, 'twilio', `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
        method: 'POST',
        headers: { authorization: `Basic ${Buffer.from(`${apiKeySid}:${apiKeySecret}`).toString('base64')}` },
        form: {
          To: phone,
          ...(/^MG[0-9a-fA-F]{32}$/.test(sender) ? { MessagingServiceSid: sender } : { From: sender }),
          // Plain characters and under 160 of them, so it is billed as one text.
          Body: `${code} is your Ruwa code. It expires in 10 minutes. Never share it with anyone, including Ruwa staff.`,
          ValidityPeriod: String(VALIDITY_SECONDS),
        },
      });
      messageSchema.parse(raw);
    } catch (err) {
      const e = err instanceof ProviderError ? err : null;
      // Twilio's own message can repeat the phone number, so only its code is logged.
      this.opts.log?.warn({ phone: maskPhone(phone), httpStatus: e?.httpStatus, twilioCode: e?.code }, 'Twilio did not accept a sign-in code');
      if (BAD_NUMBER.has(Number(e?.code))) {
        throw new SmsNotSent(422, 'SMS_NUMBER_UNREACHABLE', "We can't send texts to this number. Check it or use another one.", true);
      }
      throw new SmsNotSent(503, 'SMS_UNAVAILABLE', "We couldn't send your code. Try again in a minute.", e?.definite ?? false);
    }
  }
}
