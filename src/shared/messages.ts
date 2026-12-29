import type { LetterView } from './letter';
import type { AiResume } from './resume-schema';

interface Api {
  'parse-resume': { in: { text: string }; out: AiResume };
  'letter-open': { in: { tabId: number }; out: LetterView };
  'letter-draft': { in: { tabId: number }; out: { text: string | null } };
  'letter-attach': { in: { tabId: number; name: string; base64: string }; out: object };
  'test-key': { in: object; out: { models: string[] } };
}
type Kind = keyof Api;
export type Request = { [K in Kind]: { type: K } & Api[K]['in'] }[Kind];
export type Handlers = { [K in Kind]: (msg: Api[K]['in']) => Promise<Api[K]['out']> };
export type Reply<T> = { ok: true; data: T } | { ok: false; error: string };

export async function send<K extends Kind>(type: K, payload: Api[K]['in']): Promise<Api[K]['out']> {
  const reply = (await chrome.runtime.sendMessage({ ...payload, type })) as Reply<Api[K]['out']> | undefined;
  if (!reply) throw new Error('The extension did not answer. Reload it at chrome://extensions and try again.');
  if (!reply.ok) throw new Error(reply.error);
  return reply.data;
}
