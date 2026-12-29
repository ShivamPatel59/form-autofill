import type { Job } from '../content/job';
import type { FromContent } from '../shared/fill-messages';
import { learn } from '../shared/learned';
import { keyOf, type Observation } from '../shared/learned-keys';
import { updateLearned } from '../shared/storage';

interface Drafts { seen: Record<string, Observation>; site: string; company: string; role: string }
const draftsKey = (tabId: number) => `drafts:${tabId}`;

// One change at a time, so a draft can't arrive in the middle of being saved.
let queue: Promise<unknown> = Promise.resolve();
const inOrder = <T>(job: () => Promise<T>): Promise<T> => { const next = queue.then(job, job); queue = next.catch(() => {}); return next; };

async function save(tabId: number, d: Drafts, submitted: boolean) {
  const { site, company, role } = d;
  if (Object.keys(d.seen).length) await updateLearned((l) => learn(l, Object.values(d.seen), { submitted, site, company, role, now: new Date().toISOString() }));
  await chrome.storage.session.remove(draftsKey(tabId));
}
const load = async (tabId: number) => (await chrome.storage.session.get(draftsKey(tabId)))[draftsKey(tabId)] as Drafts | undefined;

/** Typing is kept as a draft first. It becomes a learned answer when I submit or leave the page. */
export function observed(tabId: number, msg: Extract<FromContent, { type: 'learn' }>, findJob: () => Promise<Job | null>): Promise<void> {
  return inOrder(async () => {
    const d = (await load(tabId)) ?? { seen: {}, site: msg.site, company: '', role: '' };
    if (msg.company) Object.assign(d, { company: msg.company, role: msg.role });
    for (const o of msg.seen) {
      if (o.changed || msg.stage === 'submit') d.seen[keyOf(o.field)] = o;
      else delete d.seen[keyOf(o.field)]; // put back to what it was
    }
    await chrome.storage.session.set({ [draftsKey(tabId)]: d });
    if (!d.company && Object.keys(d.seen).length) {
      // The page may already be going away, so don't wait long.
      const job = await Promise.race([findJob().catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), msg.stage === 'draft' ? 6_000 : 1_000))]); // needed to tell whether an answer is about this company
      Object.assign(d, { company: job?.company ?? '', role: job?.title ?? '' });
    }
    if (msg.stage !== 'draft') return save(tabId, d, msg.stage === 'submit');
    await chrome.storage.session.set({ [draftsKey(tabId)]: d });
  });
}

/** The tab was closed without the page getting to say so. */
export const keepDrafts = (tabId: number): Promise<void> => inOrder(async () => { const d = await load(tabId); if (d) await save(tabId, d, false); });
