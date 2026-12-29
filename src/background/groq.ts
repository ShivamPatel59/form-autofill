import { z } from 'zod';
import { loadApiKey } from '../shared/storage';

const API = 'https://api.groq.com/openai/v1';
/** Free plan: 8,000 tokens a minute per model. Input and the room reserved for the answer must fit together. */
const TOKENS_PER_MINUTE = 8_000;
const MIN_ANSWER_TOKENS = 2_500;
const MAX_WAIT_SECONDS = 65;

export class GroqError extends Error {
  constructor(message: string, readonly status = 0, readonly retryAfter = 0) { super(message); }
}

const sleep = (seconds: number) => new Promise((r) => setTimeout(r, seconds * 1000));

async function call(path: string, body?: object): Promise<unknown> {
  const key = await loadApiKey();
  if (!key) throw new GroqError('Add your Groq API key in Settings first.');
  let res: Response;
  try {
    res = await fetch(API + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${key}`, ...(body && { 'content-type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch { throw new GroqError('Could not reach api.groq.com. Check your connection.'); }
  if (res.ok) return res.json();
  const detail = ((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message;
  const retryAfter = Number(res.headers.get('retry-after')) || 0;
  throw new GroqError(explainStatus(res.status, retryAfter, detail), res.status, retryAfter);
}

function explainStatus(status: number, retryAfter: number, detail = 'unknown problem'): string {
  if (status === 401) return 'Groq rejected the API key. Check it in Settings.';
  if (status === 404) return 'Groq does not know this model. Check the model names in Settings.';
  if (status === 429) {
    const wait = retryAfter ? ` Try again in about ${Math.ceil(retryAfter / 60)} min.` : ' Try again later.';
    return `You have reached Groq's free limit.${wait}`;
  }
  return `Groq error ${status}: ${detail}`;
}

export const listModels = async (): Promise<string[]> =>
  ((await call('/models')) as { data: { id: string }[] }).data.map((m) => m.id);

const completion = z.object({
  choices: z.array(z.object({ finish_reason: z.string(), message: z.object({ content: z.string().nullish() }) })).min(1),
});

/** Rough on purpose, and on the high side: about 3.3 characters per token. */
const estimateTokens = (...parts: string[]) => Math.ceil(parts.join('').length / 3.3);

/**
 * One structured call: JSON schema enforced by Groq, checked again with zod, retried once if invalid.
 * Hitting the per-minute limit waits and continues; hitting the daily limit fails with a clear message.
 */
export async function askStructured<T extends z.ZodType>(opts: {
  model: string; system: string; user: string; schema: T; name: string; effort?: 'low' | 'medium' | 'high';
  /** Most tokens the answer may use, and most seconds to wait out a rate limit. */
  maxAnswer?: number; maxWait?: number;
}): Promise<z.infer<T>> {
  const { $schema: _, ...schema } = z.toJSONSchema(opts.schema);
  const room = TOKENS_PER_MINUTE - 300 - estimateTokens(opts.system, opts.user, JSON.stringify(schema));
  if (room < MIN_ANSWER_TOKENS) throw new GroqError("This is too long for Groq's free plan (8,000 tokens a minute).");
  const body = {
    model: opts.model,
    messages: [{ role: 'system', content: opts.system }, { role: 'user', content: opts.user }],
    max_completion_tokens: Math.min(room, opts.maxAnswer ?? room),
    reasoning_effort: opts.effort ?? 'low',
    response_format: { type: 'json_schema', json_schema: { name: opts.name, strict: true, schema } },
  };
  let invalid = 0;
  let waits = 0;
  for (;;) {
    try {
      const choice = completion.parse(await call('/chat/completions', body)).choices[0]!;
      if (choice.finish_reason === 'length') throw new GroqError("The answer did not fit in Groq's free per-minute limit.");
      const parsed = opts.schema.safeParse(tryJson(choice.message.content ?? ''));
      if (parsed.success) return parsed.data;
      if (++invalid === 2) throw new GroqError('The AI returned an unusable answer twice.');
    } catch (e) {
      const limited = e instanceof GroqError && e.status === 429 && e.retryAfter > 0 && e.retryAfter <= (opts.maxWait ?? MAX_WAIT_SECONDS);
      if (!limited || ++waits > 2) throw e;
      await sleep(e.retryAfter + 1);
    }
  }
}

const tryJson = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };

export const explain = (e: unknown): string => (e instanceof GroqError ? e.message : 'Something went wrong. Try again.');
