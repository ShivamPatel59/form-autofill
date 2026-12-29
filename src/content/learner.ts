import type { Action } from '../shared/fields';
import { keyOf, learnable, type Observation } from '../shared/learned-keys';
import { isVisible, queryAll } from './dom';
import { scan, valueOf, isPicked, type Found } from './scanner';

interface Tracked { found: Found; initial: string[]; filled: Observation['filled']; touched: boolean; sent: string; submitted: string }
export type LearnStage = 'draft' | 'leave' | 'submit';

const SUBMIT = /\b(submit|apply|send|next|continue|finish|review|save)\b/i;
const NOT_SUBMIT = /\b(with|upload|attach|add|remove|search|filter|job alert|link|settings|cookies?|preferences)\b/i;

const valuesOf = (f: Found): string[] => {
  if (f.field.kind === 'checkgroup') return f.choices.flatMap((c, i) => (isPicked(c) ? [f.field.options[i]!] : []));
  const v = valueOf(f);
  return v.trim() ? [v] : [];
};

/** Watches the form after Fill was pressed, and reports what I typed, changed and submitted. It never blocks or changes an event. */
export function createLearner(send: (stage: LearnStage, seen: Observation[]) => void, onFirstEdit: () => void) {
  const tracked = new Map<string, Tracked>();
  let timer = 0;
  let active = false;
  let edited = false;
  const ignored = new WeakSet<Element>(); // seen, and not a field: no need to scan again at every key

  const track = (found: Found[]) => {
    for (const f of found) {
      const t = tracked.get(f.field.id);
      if (t) t.found = f;
      else tracked.set(f.field.id, { found: f, initial: valuesOf(f), filled: null, touched: false, sent: '', submitted: '' });
    }
  };

  const observe = (t: Tracked): Observation => {
    const values = valuesOf(t.found);
    return { field: t.found.field, values, filled: t.filled, changed: t.touched && JSON.stringify(values) !== JSON.stringify(t.filled?.values ?? t.initial) };
  };

  const report = (stage: LearnStage) => {
    clearTimeout(timer);
    if (queryAll('input[type=password]').some(isVisible)) return; // signing in or creating an account isn't an application
    const usable = [...tracked.values()].filter((t) => learnable(t.found.field));
    // The same question twice on one page is a repeating row; there is no telling which answer is "the" answer.
    const times = new Map<string, number>();
    for (const t of usable) if (t.found.el.isConnected) times.set(keyOf(t.found.field), (times.get(keyOf(t.found.field)) ?? 0) + 1);
    const seen: Observation[] = [];
    for (const t of usable) {
      if ((times.get(keyOf(t.found.field)) ?? 0) > 1) continue;
      const o = observe(t);
      const signature = JSON.stringify([o.values, o.changed]);
      const news = signature !== t.sent && (o.changed || t.sent !== '');
      const final = stage === 'submit' && t.found.el.isConnected && signature !== t.submitted && (o.changed || !!t.filled);
      if (!news && !final) continue;
      t.sent = signature;
      if (stage === 'submit') t.submitted = signature; // pressing Submit twice counts once
      seen.push(o);
    }
    if (seen.length || stage !== 'draft') send(stage, seen);
  };

  const onEvent = (e: Event) => {
    if (!e.isTrusted || !(e.target instanceof Element)) return;
    const path = e.composedPath();
    if (path.some((n) => n instanceof Element && n.hasAttribute('data-job-autofill'))) return;
    const owner = () => [...tracked.values()].filter((t) => [t.found.el, t.found.box, ...t.found.choices].some((x) => path.includes(x)));
    if (e.type !== 'click') {
      let mine = owner();
      // A question that appeared after Fill, such as a follow-up.
      if (!mine.length && e.target.closest('input,select,textarea,[role=combobox],[contenteditable]') && !ignored.has(e.target)) { track(scan()); mine = owner(); if (!mine.length) ignored.add(e.target); }
      for (const t of mine) t.touched = true;
      if (mine.length && !edited) { edited = true; onFirstEdit(); }
    }
    clearTimeout(timer);
    timer = window.setTimeout(() => report('draft'), 500);
    if (e.type === 'click') {
      const button = e.target.closest<HTMLElement>('button,input[type=submit],[role=button],a');
      const label = button instanceof HTMLInputElement ? button.value : (button?.innerText ?? '');
      if (button && label.length < 60 && SUBMIT.test(label) && !NOT_SUBMIT.test(label)) report('submit');
    }
  };

  return {
    start() {
      if (active) return;
      active = true;
      for (const type of ['pointerdown', 'keydown', 'input', 'change', 'click']) addEventListener(type, onEvent, { capture: true, passive: true });
      addEventListener('submit', (e) => { if (e.isTrusted) report('submit'); }, { capture: true, passive: true });
      addEventListener('pagehide', () => report('leave'));
    },
    track,
    filled(f: Found, action: Extract<Action, { do: 'fill' }>) {
      track([f]);
      Object.assign(tracked.get(f.field.id)!, { filled: { values: valuesOf(f), source: action.source, ...(action.matchedByAi && { matchedByAi: true as const }) }, touched: false });
    },
    undone() {
      for (const t of tracked.values()) {
        if (!t.filled) continue;
        Object.assign(t, { filled: null, touched: false, initial: valuesOf(t.found) });
      }
      report('draft'); // takes back corrections of values that are gone now
    },
  };
}
