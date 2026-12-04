/**
 * HTTP with a shared rate budget and a retry policy that tells the two kinds
 * of failure apart.
 *
 * The distinction that matters: 404 and 410 are *answers*. A slug that does not
 * exist is not a transport problem, and retrying it four times with backoff
 * wastes twelve seconds to learn what the first response already said. Every
 * other non-OK status is treated as transient and retried, honouring
 * `Retry-After` when the server sends one.
 */

import { config } from './config.ts';

export class HttpError extends Error {
  readonly status: number;
  readonly url: string;
  constructor(status: number, url: string) {
    super(`HTTP ${status} for ${url}`);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
  }
}

/** A status that means "this does not exist", not "try again". */
export const isAnswer = (status: number): boolean => status === 404 || status === 410;

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Caps both how many requests run at once and how closely they follow one
 * another.
 *
 * Concurrency alone is not a rate limit: two workers with no spacing will
 * happily issue two requests the instant a page returns. `minGap` is what makes
 * the load even rather than bursty.
 */
export class Limiter {
  readonly concurrency: number;
  readonly minGap: number;
  private active = 0;
  private lastStart = 0;
  private waiting: Array<() => void> = [];

  constructor(concurrency: number = config.concurrency, minGap: number = config.delayMs) {
    this.concurrency = Math.max(1, concurrency);
    this.minGap = Math.max(0, minGap);
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.#acquire();
    try {
      return await fn();
    } finally {
      this.active--;
      const next = this.waiting.shift();
      if (next) next();
    }
  }

  async #acquire(): Promise<void> {
    if (this.active >= this.concurrency) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.active++;
    const wait = this.lastStart + this.minGap - Date.now();
    if (wait > 0) await sleep(wait);
    this.lastStart = Date.now();
  }
}

export const limiter = new Limiter();

interface GetOptions {
  gate?: Limiter;
  attempts?: number;
  label?: string;
}

type Attempt =
  | { ok: true; text: string }
  | { ok: false; status: number; retryAfter: number };

/**
 * Fetch a page as text, retrying transient failures.
 *
 * Returns the body on success and throws `HttpError` on a definitive miss, so
 * a caller can distinguish "no such listing" from "the network is having a
 * moment" without parsing a message string.
 */
export async function getHtml(
  url: string,
  { gate = limiter, attempts = config.attempts, label = url }: GetOptions = {},
): Promise<string> {
  let lastError: Error | undefined;

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const body = await gate.run<Attempt>(async () => {
        const signal = AbortSignal.timeout(config.timeoutMs);
        const res = await fetch(url, {
          headers: {
            accept: 'text/html,application/xhtml+xml',
            'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8',
            'user-agent': config.userAgent,
          },
          redirect: 'follow',
          signal,
        });

        if (res.ok) return { ok: true, text: await res.text() };
        if (isAnswer(res.status)) throw new HttpError(res.status, url);
        return { ok: false, status: res.status, retryAfter: Number(res.headers.get('retry-after')) };
      });

      if (body.ok) return body.text;

      lastError = new HttpError(body.status, url);
      const backoff = body.retryAfter > 0 ? body.retryAfter * 1000 : 2000 * 2 ** attempt;
      if (attempt < attempts - 1) await sleep(backoff);
    } catch (error) {
      // A definitive miss is the answer; do not spend retries on it.
      if (error instanceof HttpError && isAnswer(error.status)) throw error;
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < attempts - 1) await sleep(2000 * 2 ** attempt);
    }
  }

  throw lastError ?? new Error(`${label}: failed with no error recorded`);
}
