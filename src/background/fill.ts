import { summaryKey, type FrameReport, type DeduceReply, type FromContent, type FromPopup, type MapReply, type MatchReply, type ResumeReply, type RowCounts, type Summary, type ToContent, type WriteReply } from '../shared/fill-messages';
import { loadResume } from '../shared/resume-store';
import { mapFields } from '../shared/rules';
import { styleExamples, withLearned } from '../shared/learned';
import { loadApiKey, loadLearned, loadProfile, loadSettings } from '../shared/storage';
import type { Job } from '../content/job';
import { worthAsking } from '../shared/ai-match';
import { deduce } from './deduce';
import { explain } from './groq';
import { openLetter } from './letter';
import { letterKey, letterTextKey } from '../shared/letter';
import { observed } from './learning';
import { matchFields } from './match-fields';
import { writeAnswer } from './write-answer';

interface TabState { runId: string; overwrite: boolean; frames: Record<number, FrameReport>; cursor: number; undone: boolean }

// Session storage, because the service worker can be stopped between any two messages.
const stateKey = (tabId: number) => `tab:${tabId}`;
const getState = async (tabId: number): Promise<TabState | undefined> => (await chrome.storage.session.get(stateKey(tabId)))[stateKey(tabId)] as TabState | undefined;
const setState = (tabId: number, s: TabState) => chrome.storage.session.set({ [stateKey(tabId)]: s });
export const forgetTab = (tabId: number) => chrome.storage.session.remove([stateKey(tabId), summaryKey(tabId), jobKey(tabId), letterKey(tabId), letterTextKey(tabId)]);

const jobKey = (tabId: number) => `job:${tabId}`;

// Frames report at the same time; updates are applied one after another so none gets lost.
let queue: Promise<unknown> = Promise.resolve();
const inOrder = <T>(job: () => Promise<T>): Promise<T> => {
  const next = queue.then(job, job);
  queue = next.catch(() => {});
  return next;
};

const toTab = (tabId: number, msg: ToContent, frameId?: number) =>
  chrome.tabs.sendMessage(tabId, msg, frameId === undefined ? {} : { frameId }).catch((e: Error) => {
    // No reply is expected; only "nobody is listening" matters.
    if (/Receiving end does not exist/.test(e.message)) throw e;
  });

const answers = (tabId: number) => chrome.tabs.sendMessage(tabId, { type: 'ping' } satisfies ToContent, { frameId: 0 }).then(() => true, () => false);

/** Waits for the main page's script; an inner frame may already be listening while the page itself isn't. */
async function ready(tabId: number) {
  for (let tries = 0; tries < 60; tries++) {
    if (await answers(tabId)) return;
    if (tries === 10) {
      // Still nothing: the tab was open before the extension was installed or reloaded.
      const files = chrome.runtime.getManifest().content_scripts?.[0]?.js ?? [];
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files });
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('The page is not reachable.');
}

export function startFill(tabId: number, overwrite: boolean, force = false): Promise<void> {
  return inOrder(async () => {
    const runId = crypto.randomUUID();
    await setState(tabId, { runId, overwrite, frames: {}, cursor: -1, undone: false });
    const msg: ToContent = { type: 'fill', runId, overwrite, force };
    await ready(tabId);
    await toTab(tabId, msg);
  });
}

export const startUndo = (tabId: number): Promise<void> => inOrder(async () => {
  const state = await getState(tabId);
  if (!state) return;
  await setState(tabId, { ...state, undone: true });
  await toTab(tabId, { type: 'undo' });
});

const ID_IN_URL = /[0-9a-f]{8}-[0-9a-f-]{27}|\d{4,}/gi;
/** Same page, or two steps of one application: the same site with the same job number in the address. */
export function sameJob(a: string, b: string): boolean {
  const [x, y] = [new URL(a), new URL(b)];
  if (x.host !== y.host) return false;
  const idsOf = (u: URL): string[] => (u.pathname + u.search).match(ID_IN_URL) ?? [];
  return x.pathname + x.search === y.pathname + y.search || idsOf(x).some((id) => idsOf(y).includes(id));
}

/** The job as described in the form's own frame, else on the page around it, else on an earlier step in this tab. */
async function jobFor(tabId: number, frameId: number): Promise<Job | null> {
  const ask = (frame: number): Promise<Job | null> => chrome.tabs.sendMessage(tabId, { type: 'get-job' } satisfies ToContent, { frameId: frame }).catch(() => null);
  const own = await ask(frameId);
  const seen = own?.description || !frameId ? [own] : [own, await ask(0)];
  const best = seen.find((j) => j?.description);
  if (best) { await chrome.storage.session.set({ [jobKey(tabId)]: best }); return best; }
  const earlier = (await chrome.storage.session.get(jobKey(tabId)))[jobKey(tabId)] as Job | undefined;
  return earlier && seen.some((j) => j && sameJob(j.url, earlier.url)) ? earlier : own;
}

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function summarize(runId: string, frames: FrameReport[], undone: boolean): Summary {
  const sum = (get: (f: FrameReport) => number) => frames.reduce((n, f) => n + get(f), 0);
  return {
    runId, green: sum((f) => f.green), matched: sum((f) => f.matched), working: frames.find((f) => f.working)?.working ?? null, note: frames.find((f) => f.note)?.note ?? null, blue: sum((f) => f.blue), kept: sum((f) => f.kept),
    orange: sum((f) => f.orange.length), orangeRequired: sum((f) => f.orange.filter((o) => o.required).length),
    wall: frames.find((f) => f.wall)?.wall ?? null, busy: frames.some((f) => f.busy), undone, letter: frames.some((f) => f.letter), notUndone: sum((f) => f.notUndone ?? 0),
  };
}

export async function handleContent(msg: FromContent, tabId: number, frameId: number): Promise<MapReply | MatchReply | DeduceReply | ResumeReply | WriteReply | RowCounts | boolean | void> {
  // Profile values and the resume go out only during a fill I started in this tab.
  const current = async (runId: string) => { const s = await getState(tabId); return !!s && !s.undone && s.runId === runId; };
  switch (msg.type) {
    case 'map-fields': return (await current(msg.runId)) ? withLearned(msg.fields, mapFields(msg.fields, await loadProfile()), await loadLearned()) : null;
    case 'match-rest': {
      if (!(await current(msg.runId))) return null;
      const matched = await matchFields(msg.fields, msg.open);
      if (!(await current(msg.runId))) return null; // undone or restarted meanwhile
      const [settings, profile, key] = await Promise.all([loadSettings(), loadProfile(), loadApiKey()]);
      const settled = new Set([...matched.actions.map((a) => a.id), ...matched.write]);
      const left = new Set(msg.open.filter((id) => !settled.has(id)));
      return { ...matched, deduce: settings.writeAnswers && key ? worthAsking(msg.fields, left, profile) : [] };
    }
    case 'deduce': {
      const [settings, profile] = await Promise.all([loadSettings(), loadProfile()]);
      if (!settings.writeAnswers || !(await current(msg.runId))) return null;
      try {
        const actions = await deduce(msg.fields, msg.open, profile, settings.writingModel);
        return (await current(msg.runId)) ? { actions } : null;
      } catch (e) { return { actions: [], error: explain(e) }; }
    }
    case 'learn': return observed(tabId, msg, () => jobFor(tabId, frameId));
    case 'write-answer': {
      const [settings, profile, learned] = await Promise.all([loadSettings(), loadProfile(), loadLearned()]);
      if (!settings.writeAnswers || !(await current(msg.runId))) return null;
      try {
        const job = await jobFor(tabId, frameId);
        const answer = await writeAnswer(msg.field, job, profile, settings.writingModel, styleExamples(learned, msg.field.label), () => current(msg.runId));
        return (await current(msg.runId)) ? { answer } : null;
      } catch (e) { return { answer: null, error: explain(e) }; }
    }
    case 'may-learn': return (await loadSettings()).learnOnKnownSites;
    case 'row-counts': {
      if (!(await current(msg.runId))) return null;
      const { work, education } = await loadProfile();
      return { work: work.length, education: education.length };
    }
    case 'get-resume': {
      const resume = (await current(msg.runId)) ? await loadResume() : null;
      return resume && { name: resume.name, type: resume.type, base64: toBase64(new Uint8Array(resume.data)) };
    }
    case 'report':
      return inOrder(async () => {
        const state = await getState(tabId);
        if (!state || state.runId !== msg.runId) return;
        state.frames[frameId] = msg.report;
        const summary = summarize(state.runId, Object.values(state.frames), state.undone);
        await setState(tabId, state);
        await chrome.storage.session.set({ [summaryKey(tabId)]: summary });
        await toTab(tabId, { type: 'panel', summary }, 0);
      });
    case 'panel-next':
      return inOrder(async () => {
        const state = await getState(tabId);
        if (!state) return;
        const all = Object.entries(state.frames).flatMap(([frame, r]) => r.orange.map((o) => ({ frame: Number(frame), ...o })));
        if (!all.length) return;
        // Required fields first, then the optional ones.
        const ordered = [...all.filter((o) => o.required), ...all.filter((o) => !o.required)];
        const next = (state.cursor + 1) % ordered.length;
        await setState(tabId, { ...state, cursor: next });
        await toTab(tabId, { type: 'focus-field', id: ordered[next]!.id }, ordered[next]!.frame);
      });
    case 'panel-letter': {
      const state = await getState(tabId);
      const [frame, report] = Object.entries(state?.frames ?? {}).find(([, r]) => r.letter) ?? [];
      if (!state || state.undone || !report) return;
      await openLetter(await chrome.tabs.get(tabId), { runId: state.runId, frameId: Number(frame), fieldId: report.letter! }, await jobFor(tabId, Number(frame)));
      return;
    }
    case 'panel-undo': return startUndo(tabId);
    case 'panel-fill-anyway': return startFill(tabId, (await getState(tabId))?.overwrite ?? false, true);
  }
}

export const handlePopup = (msg: FromPopup) => (msg.type === 'popup-fill' ? startFill(msg.tabId, msg.overwrite) : startUndo(msg.tabId));

export async function fillFromShortcut(tabId: number) {
  await startFill(tabId, (await loadSettings()).overwriteByDefault);
}
