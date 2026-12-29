import type { FromContent, FromPopup } from '../shared/fill-messages';
import type { Handlers, Reply, Request } from '../shared/messages';
import { loadSettings } from '../shared/storage';
import { fillFromShortcut, forgetTab, handleContent, handlePopup } from './fill';
import { keepDrafts } from './learning';
import { explain, GroqError, listModels } from './groq';
import { attachLetter, draftLetter, viewLetter } from './letter';
import { parseResume } from './parse-resume';

// Content scripts must never be able to read the API key or profile straight from storage.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
// Version 0.1.0 kept an Anthropic key here. Remove it so it can never be sent to Groq.
void chrome.storage.local.remove('apiKey');

const handlers: Handlers = {
  'parse-resume': ({ text }) => parseResume(text),
  'letter-open': ({ tabId }) => viewLetter(tabId),
  'letter-draft': ({ tabId }) => draftLetter(tabId),
  'letter-attach': ({ tabId, name, base64 }) => attachLetter(tabId, name, base64),
  // Listing models uses no tokens, and checks the key and the model names together.
  'test-key': async () => {
    const [available, s] = await Promise.all([listModels(), loadSettings()]);
    const models = [...new Set([s.mappingModel, s.writingModel])];
    const missing = models.filter((m) => !available.includes(m));
    if (missing.length) throw new GroqError(`The key works, but Groq does not offer: ${missing.join(', ')}.`);
    return { models };
  },
};

/** An idle service worker is stopped after 30 s; any extension API call resets that timer. Returns a function that ends it. */
function keepAwake() {
  const timer = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000);
  return () => clearInterval(timer);
}

const CONTENT = new Set<string>(['map-fields', 'match-rest', 'deduce', 'write-answer', 'learn', 'get-resume', 'row-counts', 'may-learn', 'report', 'panel-next', 'panel-undo', 'panel-fill-anyway', 'panel-letter'] satisfies FromContent['type'][]);

chrome.runtime.onMessage.addListener((msg: FromContent | FromPopup, sender, respond: (r: unknown) => void) => {
  if (sender.id !== chrome.runtime.id) return;
  const fromExtensionPage = sender.url?.startsWith(chrome.runtime.getURL(''));
  if (CONTENT.has(msg?.type) && sender.tab?.id !== undefined && !fromExtensionPage) {
    const awake = keepAwake();
    handleContent(msg as FromContent, sender.tab.id, sender.frameId ?? 0).then((r) => respond(r ?? null), () => respond(null)).finally(awake);
    return true;
  }
  if ((msg?.type === 'popup-fill' || msg?.type === 'popup-undo') && fromExtensionPage) {
    handlePopup(msg).then(() => respond({ ok: true }), () => respond({ ok: false }));
    return true;
  }
  return;
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'fill-page' && tab?.id !== undefined) void fillFromShortcut(tab.id).catch(() => {});
});
chrome.tabs.onRemoved.addListener((tabId) => void keepDrafts(tabId).finally(() => forgetTab(tabId)));

chrome.runtime.onMessage.addListener((msg: Request, sender, respond: (r: Reply<unknown>) => void) => {
  // Only the extension's own pages may use these.
  if (!sender.url?.startsWith(chrome.runtime.getURL(''))) return;
  if (!Object.hasOwn(handlers, msg?.type)) return;
  const awake = keepAwake();
  (handlers[msg.type] as (m: Request) => Promise<unknown>)(msg)
    .then((data) => respond({ ok: true, data }), (e) => respond({ ok: false, error: explain(e) }))
    .finally(awake);
  return true;
});
