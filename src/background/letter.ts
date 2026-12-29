import type { Job } from '../content/job';
import type { AttachReply, ToContent } from '../shared/fill-messages';
import { letterKey, letterTextKey, type LetterContext, type LetterView } from '../shared/letter';
import { styleExamples } from '../shared/learned';
import { loadLearned, loadProfile, loadSettings } from '../shared/storage';
import { GroqError } from './groq';
import { writeAnswer } from './write-answer';

const PAGE = 'src/letter/index.html';
const read = async <T>(key: string) => (await chrome.storage.session.get(key))[key] as T | undefined;

const contextOf = async (tabId: number): Promise<LetterContext> => {
  const c = await read<LetterContext>(letterKey(tabId));
  if (!c) throw new GroqError('The application form is gone. Open it, press Fill, and choose "Draft a cover letter" again.');
  return c;
};

/** Opens the letter page beside the form, or goes back to the one already open for that form. */
export async function openLetter(form: chrome.tabs.Tab, target: { runId: string; frameId: number; fieldId: string }, job: Job | null) {
  const tabId = form.id!;
  const old = await read<LetterContext>(letterKey(tabId));
  const context: LetterContext = { ...target, job, letterTab: old?.letterTab };
  await chrome.storage.session.set({ [letterKey(tabId)]: context });
  if (old?.letterTab !== undefined && (await chrome.tabs.update(old.letterTab, { active: true }).catch(() => null))) {
    await chrome.tabs.reload(old.letterTab); // it may now be about another job; my text is saved as I type
    return;
  }
  const tab = await chrome.tabs.create({ url: chrome.runtime.getURL(`${PAGE}?tab=${tabId}`), index: form.index + 1, openerTabId: tabId });
  await chrome.storage.session.set({ [letterKey(tabId)]: { ...context, letterTab: tab.id } });
}

export async function viewLetter(tabId: number): Promise<LetterView> {
  const [{ job }, p, s] = await Promise.all([contextOf(tabId), loadProfile(), loadSettings()]);
  const { firstName, lastName, email, phoneCountryCode, phone } = p.contact;
  const saved = await read<{ url: string; text: string }>(letterTextKey(tabId));
  return {
    name: `${firstName} ${lastName}`.trim(),
    contact: [email, `${phoneCountryCode} ${phone}`.trim(), [p.address.city, p.address.country].filter(Boolean).join(', '), p.links.linkedin].filter(Boolean).join('  |  '),
    title: job?.title ?? '', company: job?.company ?? '', url: job?.url ?? '', hasDescription: !!job?.description,
    text: saved && saved.url === (job?.url ?? '') ? saved.text : null, aiOn: s.writeAnswers,
  };
}

/** The middle of the letter. Greeting, signature and contact details are added on this computer. */
export async function draftLetter(tabId: number): Promise<{ text: string | null }> {
  const [{ job }, settings, profile, learned] = await Promise.all([contextOf(tabId), loadSettings(), loadProfile(), loadLearned()]);
  if (!settings.writeAnswers) throw new GroqError('AI writing is switched off in Settings.');
  const field = { id: 'letter', kind: 'textarea' as const, label: 'Cover letter', options: [], required: false, section: '', group: '', inputType: '', autocomplete: '', placeholder: '' };
  const text = await writeAnswer(field, job, profile, settings.writingModel, styleExamples(learned, field.label), undefined,
    '180 to 260 words, in 3 or 4 short paragraphs separated by a blank line. Write only the body: no greeting, no sign-off, no name, no date');
  return { text };
}

export async function attachLetter(tabId: number, name: string, base64: string): Promise<object> {
  const { runId, frameId, fieldId } = await contextOf(tabId);
  const reply = await chrome.tabs.sendMessage<ToContent, AttachReply>(tabId, { type: 'attach-letter', runId, id: fieldId, name, base64 }, { frameId }).catch(() => null);
  if (!reply) throw new GroqError('The form has changed since you pressed Fill. Press Fill there again, or download the PDF and attach it yourself.');
  if (reply.error) throw new GroqError(reply.error);
  await chrome.tabs.update(tabId, { active: true });
  return {};
}
