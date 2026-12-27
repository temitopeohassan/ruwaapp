/** Small JSON client shared by the real providers. */
export type FetchFn = typeof fetch;

/**
 * A provider call that did not return a usable answer.
 *
 * `definite` is true only when the provider certainly did not act on the
 * request (it answered 4xx, or we never reached it). When it is false the
 * outcome is unknown and money must stay reserved until a status lookup.
 */
export class ProviderError extends Error {
  constructor(
    public readonly provider: string,
    public readonly httpStatus: number | null,
    public readonly definite: boolean,
    message: string,
    /** The provider's own error code, if it sent one. */
    public readonly code?: number | string,
  ) {
    super(`${provider}: ${message}`);
  }
}

/** Failures that happen before a connection exists, so nothing was sent. */
const NEVER_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);

export interface JsonRequest {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
  /** Sent form-encoded, for providers that do not take JSON. Use instead of `body`. */
  form?: Record<string, string>;
  timeoutMs?: number;
}

export async function requestJson(fetchFn: FetchFn, provider: string, url: string, opts: JsonRequest = {}): Promise<unknown> {
  const target = new URL(url);
  for (const [k, v] of Object.entries(opts.query ?? {})) target.searchParams.set(k, String(v));
  const where = `${opts.method ?? 'GET'} ${target.pathname}`;

  let res: Response;
  let text: string;
  try {
    res = await fetchFn(target, {
      method: opts.method ?? 'GET',
      headers: { accept: 'application/json', ...(opts.body ? { 'content-type': 'application/json' } : {}), ...opts.headers },
      // fetch sets the content type for URLSearchParams itself.
      body: opts.form ? new URLSearchParams(opts.form) : opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
    text = await res.text();
  } catch (err) {
    const cause = (err as { cause?: { code?: string } }).cause?.code ?? '';
    throw new ProviderError(provider, null, NEVER_SENT.has(cause), `${where} failed (${cause || (err as Error).name})`);
  }

  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Handled below: a success we cannot read is an unknown outcome.
  }
  if (!res.ok) {
    const { message, code } = (json ?? {}) as { message?: unknown; code?: unknown };
    const definite = res.status >= 400 && res.status < 500 && res.status !== 408;
    throw new ProviderError(provider, res.status, definite, `${where} returned ${res.status}${typeof message === 'string' ? `: ${message}` : ''}`, typeof code === 'number' || typeof code === 'string' ? code : undefined);
  }
  if (json === null) throw new ProviderError(provider, res.status, false, `${where} returned an unreadable body`);
  return json;
}

/** Providers send naira as JSON numbers; the ledger only takes whole kobo. */
export const nairaToKobo = (naira: number): bigint => BigInt(Math.round(naira * 100));
