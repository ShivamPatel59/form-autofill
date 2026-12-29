import type { Action } from '../shared/fields';
import type { AttachReply, DeduceReply, FrameReport, FromContent, MapReply, MatchReply, ResumeReply, RowCounts, ToContent, WriteReply } from '../shared/fill-messages';
import { isApplySite } from '../shared/hosts';
import { isCoverLetterLabel, isResumeLabel } from '../shared/policy';
import { findJob, type Job } from './job';
import { attach, fill, giveBackFocus, isAttached, readChoices, restore } from './filler';
import { createLearner } from './learner';
import { Overlay } from './overlay';
import { addRows, findAdders } from './rows';
import { findWall, scan, valueOf, type Found } from './scanner';

interface Entry { found: Found; status: 'green' | 'blue' | 'orange'; before: string; after: string; byAi?: boolean }

const send = <T = void>(msg: FromContent): Promise<T> => chrome.runtime.sendMessage(msg);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function start() {
  const isTop = window === window.top;
  const overlay = new Overlay((action) => void send({ type: `panel-${action}` }).catch(() => {}));
  let entries = new Map<string, Entry>();
  let kept = 0;
  let runId = '';
  let wall: string | null = null;
  let note: string | null = null;
  /** What the AI step is doing, or null when it isn't running. Undo and a new Fill set it to null, which cancels it. */
  let working: string | null = null;
  let running = false;
  let addedRows = 0;

  let job: Job | null = null;
  const learner = createLearner((stage, seen) => void send({ type: 'learn', stage, seen, site: location.hostname, company: job?.company ?? '', role: job?.title ?? '' }).catch(() => {}),
    // Looked up early: when I leave the page there is no time left for it.
    () => void findJob().then((j) => { job = j; }));

  // Workday's upload box just says "Upload a file" under a "Resume/CV" heading.
  const takes = (is: (label: string) => boolean) => (f: Found['field']) => f.kind === 'file' && (is(f.label) || (/^(upload|select|attach|choose|drop)\b/i.test(f.label) && is(f.section)));
  const takesResume = takes(isResumeLabel);
  const takesLetter = takes(isCoverLetterLabel);
  const fileFrom = (name: string, type: string, base64: string) => new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type });

  const report = (busy = false, notUndone?: number) => {
    const body: FrameReport = {
      green: 0, blue: 0, matched: 0, working, note, kept, letter: null, wall, busy, orange: [], ...(notUndone !== undefined && { notUndone }),
    };
    for (const { status, found, byAi } of entries.values()) {
      if (status === 'orange') {
        body.orange.push({ id: found.field.id, required: found.field.required });
        if (takesLetter(found.field)) body.letter ??= found.field.id;
      }
      else body[status]++;
      if (status === 'green' && byAi) body.matched++;
    }
    return send({ type: 'report', runId, report: body }).catch(() => {});
  };
  const put = (e: Entry) => {
    entries.set(e.found.field.id, e);
    overlay.mark(e.found.field.id, e.found.box, e.status, e.byAi);
  };

  async function apply(f: Found, action: Action | undefined, before: string, color: 'green' | 'blue' = 'green') {
    const typingIn = document.activeElement;
    const current = valueOf(f);
    const ok = action?.do === 'fill' && (await fill(f, action));
    if (!ok && valueOf(f) !== current) await restore(f, current); // leave nothing half-filled
    giveBackFocus(typingIn, f.el);
    if (ok) learner.filled(f, action);
    put({ found: f, status: ok ? color : 'orange', before, after: valueOf(f), ...(ok && action.matchedByAi && { byAi: true }) });
  }

  /** The letter I approved on the letter page. Refused if the form was filled again, undone or replaced since. */
  async function attachLetter(msg: Extract<ToContent, { type: 'attach-letter' }>): Promise<AttachReply> {
    const e = msg.runId === runId ? entries.get(msg.id) : undefined;
    if (e?.status !== 'orange') return null;
    const now = scan();
    const f = e.found.el.isConnected ? e.found : now.find((x) => takesLetter(x.field) && !valueOf(x)); // the page may have redrawn it
    if (!f) return null;
    if (valueOf(f)) return { error: 'The form already has a cover letter. Remove it there first.' };
    const file = fileFrom(msg.name, 'application/pdf', msg.base64);
    const ok = await attach(f, file, now);
    if (f !== e.found) { entries.delete(msg.id); overlay.unmark(msg.id); }
    put({ found: f, status: ok ? 'green' : 'orange', before: '', after: ok ? file.name : '' });
    await report();
    return ok ? {} : { error: "The form didn't take the PDF. Download it and attach it yourself." };
  }

  /** Resume first: sites that read it fill other fields themselves, often wrongly, and those are corrected afterwards. */
  async function attachResume(found: Found[]): Promise<boolean> {
    const uploads = found.filter((f) => takesResume(f.field) && !valueOf(f) && !entries.has(f.field.id));
    if (!uploads.length) return false;
    const reply = await send<ResumeReply>({ type: 'get-resume', runId });
    if (!reply) return false;
    const file = fileFrom(reply.name, reply.type, reply.base64);
    let any = false;
    for (const f of uploads) {
      const ok = await attach(f, file, found);
      put({ found: f, status: ok ? 'green' : 'orange', before: '', after: file.name });
      any = true;
    }
    return any;
  }

  async function run(msg: Extract<ToContent, { type: 'fill' }>) {
    runId = msg.runId;
    wall = findWall();
    note = null;
    working = null;
    kept = 0;
    if (wall && !msg.force) { overlay.clearMarks(); entries = new Map(); return report(); }

    let found = scan();
    if (!found.length && !isTop) return;
    await report(true);
    const previous = entries;
    entries = new Map();
    overlay.clearMarks();
    for (const e of previous.values()) if (e.status === 'green' && e.found.field.kind === 'file' && isAttached(e.found, e.after)) put(e);

    learner.track(found);
    const original = new Map(found.map((f) => [f.field.id, valueOf(f)]));
    const attached = await attachResume(found);
    if (Object.keys(findAdders()).length) {
      const wanted = await send<RowCounts | null>({ type: 'row-counts', runId });
      if (wanted) addedRows += await addRows(wanted);
    }
    found = scan(); // the page may have been redrawn, or have new rows
    learner.track(found);
    const todo: Found[] = [];
    for (const f of found) {
      const { id } = f.field;
      if (entries.has(id)) continue;
      const old = previous.get(id);
      const value = valueOf(f);
      if (old && old.status !== 'orange' && old.after === value) put({ ...old, found: f }); // still ours from last time
      else if ((original.get(id) ?? value) && (!msg.overwrite || f.field.kind === 'file' || f.field.kind === 'checkgroup')) kept++;
      else todo.push(f);
    }

    const fields = found.map((f) => f.field);
    const actions = todo.length ? await send<MapReply>({ type: 'map-fields', runId, fields }) : [];
    if (!actions) return; // a newer run took over
    const byId = new Map(actions.map((a) => [a.id, a]));
    for (const f of todo) {
      const action = byId.get(f.field.id);
      if (action?.do === 'skip' || !f.el.isConnected) continue; // ticking "I work here now" removes the end date
      if (valueOf(f) && action?.do !== 'fill') { kept++; continue; } // overwriting only replaces values we actually have
      await apply(f, action, original.get(f.field.id) ?? '');
    }
    if (attached) {
      // A slow resume reader may have changed fields after they were filled.
      await sleep(1000);
      for (const e of [...entries.values()]) {
        const action = byId.get(e.found.field.id);
        if (e.status === 'green' && action?.do === 'fill' && e.found.el.isConnected && valueOf(e.found) !== e.after) await apply(e.found, action, e.before);
      }
    }

    const open = [...entries.values()].filter((e) => e.status === 'orange').map((e) => e.found.field.id);
    if (open.length) working = 'Matching the rest with AI…';
    await report();
    if (working) void matchRest(runId, fields, open); // not awaited, so Undo and typing work meanwhile
  }

  async function matchRest(forRun: string, fields: Found['field'][], open: string[]) {
    const reply = await send<MatchReply>({ type: 'match-rest', runId: forRun, fields, open }).catch(() => null);
    const cancelled = () => runId !== forRun || working === null; // undone, or filled again
    const write = reply?.write ?? [];
    const waiting = (id: string) => { const e = entries.get(id); return e?.status === 'orange' && e.found.el.isConnected && !valueOf(e.found) ? e : undefined; };
    await pauseInTyping();
    await exclusive(async () => {
      if (cancelled()) return;
      note = reply?.note ?? null;
      for (const action of reply?.actions ?? []) { const e = waiting(action.id); if (e) await apply(e.found, action, e.before); }
      if (!write.length && !reply?.deduce.length) working = null;
      await report();
    });

    if (reply?.deduce.length && !cancelled()) {
      working = 'Working out required answers with AI…';
      await report();
      const choices = new Map<string, string[]>();
      for (const id of reply.deduce) {
        const e = waiting(id);
        if (e?.found.field.kind !== 'combobox') continue;
        await pauseInTyping();
        await exclusive(async () => { if (!cancelled() && waiting(id)) choices.set(id, await readChoices(e.found)); });
      }
      if (cancelled()) return;
      const withChoices = fields.map((f) => (choices.has(f.id) ? { ...f, options: choices.get(f.id)! } : f));
      const ids = reply.deduce.filter((id) => waiting(id));
      const deduced = ids.length ? await send<DeduceReply>({ type: 'deduce', runId: forRun, fields: withChoices, open: ids }).catch(() => null) : null;
      if (cancelled()) return;
      if (deduced?.error) note ??= `Some required fields weren't worked out. ${deduced.error}`;
      if (deduced?.actions.length) {
        await pauseInTyping();
        await exclusive(async () => {
          if (cancelled()) return;
          for (const action of deduced.actions) { const e = waiting(action.id); if (e) await apply(e.found, action, e.before, 'blue'); }
        });
      }
    }

    let unanswered = 0;
    for (const [i, id] of write.entries()) {
      if (cancelled()) return;
      const field = waiting(id)?.found.field;
      if (!field) continue; // I answered it myself meanwhile
      working = `Writing answer ${i + 1} of ${write.length} with AI…`;
      await report();
      const written = await send<WriteReply>({ type: 'write-answer', runId: forRun, field }).catch(() => null);
      if (cancelled()) return;
      if (written?.error) { note = `Some answers weren't written. ${written.error}`; break; }
      if (!written?.answer) { unanswered++; continue; }
      await pauseInTyping();
      await exclusive(async () => {
        const e = cancelled() ? undefined : waiting(id);
        if (e) await apply(e.found, { id, do: 'fill', values: [written.answer!], source: 'ai' }, e.before, 'blue');
      });
    }
    if (cancelled()) return;
    if (unanswered) note ??= `Your profile doesn't have enough for AI to answer ${unanswered} question${unanswered === 1 ? '' : 's'}.`;
    working = null;
    await report();
  }

  async function undo() {
    let failed = 0;
    for (const { found, status, before } of [...entries.values()].reverse()) {
      if (status === 'orange' || (!found.el.isConnected && found.field.kind !== 'file')) continue;
      if (!(await restore(found, before))) failed++;
    }
    entries = new Map();
    kept = 0;
    working = null;
    note = addedRows ? `${addedRows} added job or education ${addedRows === 1 ? 'entry stays' : 'entries stay'} on the page, now empty. Remove what you don't want.` : null;
    addedRows = 0;
    overlay.clearMarks();
    learner.undone();
    if (runId) await report(false, failed);
  }

  // Once I answer an orange field, it no longer needs me.
  let recheck = 0;
  let lastEdit = 0;
  /** Dropdowns need the focus for a moment, so AI results wait for a pause in my typing. */
  const pauseInTyping = async () => { for (const end = Date.now() + 10_000; Date.now() < end && Date.now() - lastEdit < 700;) await sleep(100); };
  const onEdit = (e: Event) => {
    if (e.isTrusted && e.type === 'input') lastEdit = Date.now();
    if (running || !entries.size) return;
    clearTimeout(recheck);
    recheck = window.setTimeout(() => {
      if (running) return;
      let dirty = false;
      for (const [id, e] of entries) {
        if (e.status !== 'orange' || !(e.found.field.kind === 'file' && e.after ? isAttached(e.found, e.after) : valueOf(e.found))) continue;
        entries.delete(id);
        overlay.unmark(id);
        kept++;
        dirty = true;
      }
      if (dirty) void report();
    }, 400);
  };

  // One job at a time; a second Fill or Undo waits for the first to finish.
  let last: Promise<unknown> = Promise.resolve();
  const exclusive = (job: () => Promise<unknown>): Promise<unknown> => {
    return (last = last.then(async () => {
      running = true;
      try { await job(); } catch { await report(); } finally { running = false; }
    }));
  };

  // On known application sites, forms I fill by hand teach it too, unless that is switched off in Settings.
  if (isApplySite(location.hostname)) void send<boolean>({ type: 'may-learn' }).then((ok) => { if (ok) learner.start(); }, () => {});

  // Otherwise dormant until the service worker sends "fill": no scanning and no page listeners before that.
  let listening = false;
  chrome.runtime.onMessage.addListener((msg: ToContent, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return;
    if (msg.type === 'get-job') { findJob().then(respond, () => respond(null)); return true; }
    if (msg.type === 'attach-letter') {
      let reply: AttachReply = null;
      void exclusive(async () => { reply = await attachLetter(msg); }).then(() => respond(reply));
      return true;
    }
    if (msg.type === 'ping') respond(runId);
    else if (msg.type === 'fill') {
      if (!listening) {
        listening = true;
        for (const type of ['input', 'change', 'click']) addEventListener(type, onEdit, { capture: true, passive: true });
      }
      learner.start();
      exclusive(() => run(msg));
    } else if (msg.type === 'undo') { working = null; void exclusive(undo); } // stops the AI step at once
    else if (msg.type === 'focus-field') {
      const e = entries.get(msg.id);
      if (!e) return;
      e.found.box.scrollIntoView({ block: 'center' });
      e.found.el.focus({ preventScroll: true });
      overlay.flash(msg.id);
    } else if (msg.type === 'panel' && isTop) overlay.showPanel(msg.summary);
    return;
  });
}

// The service worker injects this script into tabs that were open before the extension loaded; run it only once.
const flag = window as { __jobAutofill?: boolean };
if (!flag.__jobAutofill) {
  flag.__jobAutofill = true;
  start();
}
