import { z } from 'zod';
import { formatDate, parseDate } from './dates';
import type { Action, Field } from './fields';
import { keyOf, learnable, TEXT, type Observation } from './learned-keys';
import { isNeverField } from './policy';
import { hasIdNumber } from './resume-text';
import { fits } from './rules';
import { cleanLabel, norm } from './text';

const sourceSchema = z.enum(['user', 'ai']);
export const answerSchema = z.object({
  key: z.string(), label: z.string(), kind: z.string(), options: z.array(z.string()).default([]), values: z.array(z.string()).min(1), source: sourceSchema,
  timesConfirmed: z.number().default(0), timesCorrected: z.number().default(0), lastUsed: z.string(), firstSeenSite: z.string().default(''), disabled: z.boolean().default(false),
});
/** A longer answer: a style example for new drafts, reused word for word only when it fits any company. */
export const sampleSchema = z.object({
  key: z.string(), question: z.string(), answer: z.string(), company: z.string().default(''), role: z.string().default(''), date: z.string(), source: sourceSchema, reusable: z.boolean().default(false),
});
export const learnedSchema = z.object({ answers: z.record(z.string(), answerSchema).default({}), samples: z.array(sampleSchema).default([]) });
export type Answer = z.infer<typeof answerSchema>;
export type Sample = z.infer<typeof sampleSchema>;
export type Learned = z.infer<typeof learnedSchema>;
export const emptyLearned = (): Learned => ({ answers: {}, samples: [] });

const MAX_SAMPLES = 100;

export interface Occasion { /** I pressed a submit-like button. Leaving the page is weaker, and only saves what I typed. */ submitted: boolean; site: string; company: string; role: string; now: string }

/** Card and ID numbers are never stored, whatever the question was. A date like 03/04/2027 means different days on different forms. */
export function storable(values: string[]): boolean {
  return values.length > 0 && values.every((v) => v.trim() && v.length <= 10_000 && !hasIdNumber(v) && !/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(v.trim()));
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => norm(v) === norm(b[i]!));
const mentions = (text: string, name: string) => { const n = norm(name); return n.length > 1 && ` ${norm(text)} `.includes(` ${n} `); };
const MOTIVATION = /^(why|what (interests|excites|attracts|draws|motivates|appeals)|cover letter|motivation)\b/;
const THIS_JOB = /\b(us|our|here|this (role|position|job|company|team|opportunity)|the (role|position|company|team)|join\w*)\b/;
const ABOUT_ME = /\b(about yourself|introduce yourself|about you|describe yourself)\b/;

/** Whether an answer would still be right for another company. */
function fitsAnyCompany(question: string, answer: string, o: Occasion): boolean {
  const q = norm(question).replace(/\b(tell|give|show|send) us\b|\blet us know\b|\bwith us\b/g, ' ').trim(); // "tell us about yourself" isn't about them
  if (MOTIVATION.test(q) || THIS_JOB.test(q) || [o.company, o.role].some((n) => mentions(question, n)) || mentions(answer, o.company)) return false;
  return !!o.company || ABOUT_ME.test(q); // without the company's name, a mention can't be ruled out
}

/** Updates what is remembered. My latest answer always wins. */
export function learn(store: Learned, seen: Observation[], o: Occasion): Learned {
  const next: Learned = structuredClone(store);
  for (const { field, values, filled, changed } of seen) {
    if (!learnable(field)) continue;
    const key = keyOf(field);
    const question = cleanLabel(field.label);
    const old = Object.hasOwn(next.answers, key) ? next.answers[key] : undefined;
    const empty = !values.some((v) => v.trim());

    if (empty) {
      if (o.submitted && changed && filled?.source === 'learned') {
        delete next.answers[key];
        for (const s of next.samples) if (s.key === key) s.reusable = false;
      }
      continue;
    }
    const untouched = !changed && filled && same(values, filled.values);
    if (!changed && !(untouched && o.submitted && filled.source !== 'profile')) continue;
    if (!storable(values)) continue;
    const text = values[0]!;
    const byAi = !!untouched && filled.source === 'ai';

    const prose = TEXT.has(field.kind) && (text.length > 150 || byAi || (!fitsAnyCompany(question, text, o) && (MOTIVATION.test(norm(question)) || mentions(text, o.company))));
    if (prose) {
      if (untouched && filled.source === 'learned') { for (const s of next.samples) if (s.key === key && s.answer === text) s.date = o.now; continue; }
      const reusable = fitsAnyCompany(question, text, o);
      next.samples = next.samples.filter((s) => !(s.key === key && (s.company === o.company || (reusable && s.reusable))));
      next.samples.push({ key, question, answer: text, company: o.company, role: o.role, date: o.now, source: byAi ? 'ai' : 'user', reusable });
      if (changed) delete next.answers[key];
      continue;
    }
    if (untouched && old) next.answers[key] = { ...old, timesConfirmed: old.timesConfirmed + 1, lastUsed: o.now };
    // I submitted a reworded question with my saved answer, so this wording is now known too.
    else if (changed || filled?.matchedByAi) {
      next.answers[key] = {
        key, label: question, kind: field.kind, options: field.options.slice(0, 50), values, source: 'user',
        timesConfirmed: (old?.timesConfirmed ?? 0) + (changed ? 0 : 1), timesCorrected: (old?.timesCorrected ?? 0) + (filled && changed ? 1 : 0),
        lastUsed: o.now, firstSeenSite: old?.firstSeenSite ?? o.site, disabled: old?.disabled ?? false,
      };
    }
  }
  next.samples = next.samples.slice(-MAX_SAMPLES);
  return next;
}

/** Replaces rule-based actions with my own earlier answers where the same question was asked before. */
export function withLearned(fields: Field[], actions: Action[], store: Learned): Action[] {
  return actions.map((a, i) => (learnable(fields[i]!) ? answerFrom(store, keyOf(fields[i]!), fields[i]!, a) : a));
}

/** A saved answer, shaped for this field, or `a` when there is none that fits. */
export function answerFrom(store: Learned, key: string, f: Field, a: Action): Action {
  const answer = Object.hasOwn(store.answers, key) ? store.answers[key] : undefined;
  const values = answer ? (answer.disabled ? undefined : answer.values) : store.samples.findLast((s) => s.key === key && s.reusable && TEXT.has(f.kind))?.answer;
  if (!values) return a;
  let list = [values].flat();
  if (f.inputType === 'date' || f.inputType === 'month' || (TEXT.has(f.kind) && parseDate(list[0]!))) {
    const date = formatDate(list[0]!, f.inputType, f.placeholder);
    if (!date) return a;
    list = [date];
  }
  if (TEXT.has(f.kind) && (!fits(list[0]!, f) || (f.maxlength && list[0]!.length > f.maxlength))) return a;
  const [city, ...wider] = list[0]!.split(',').map((x) => x.trim());
  return { id: f.id, do: 'fill', values: list, source: 'learned', ...(a.do === 'fill' && a.location && f.kind === 'combobox' && { location: { city: city!, wider } }) };
}

/** My own past answers that are closest to a question, for the AI to imitate. */
export function styleExamples(store: Learned, question: string, max = 3): Sample[] {
  const asked = new Set(norm(question).split(' ').filter((w) => w.length > 3));
  const score = (s: Sample) => norm(s.question).split(' ').filter((w) => asked.has(w)).length;
  return store.samples.filter((s) => s.source === 'user').map((s, i) => ({ s, i, n: score(s) })).sort((a, b) => b.n - a.n || b.i - a.i).slice(0, max).map(({ s }) => s);
}

/** Import: the more recently used answer wins, and nothing already here is lost. */
export function mergeLearned(mine: Learned, theirs: Learned): Learned {
  const out = structuredClone(mine);
  for (const a of Object.values(theirs.answers)) {
    if (!storable(a.values) || isNeverField(a.label, '', '')) continue;
    const old = Object.hasOwn(out.answers, a.key) ? out.answers[a.key] : undefined;
    if (!old || a.lastUsed > old.lastUsed) out.answers[a.key] = a;
  }
  for (const s of theirs.samples) if (storable([s.answer]) && !out.samples.some((x) => x.key === s.key && x.answer === s.answer)) out.samples.push(s);
  out.samples = out.samples.sort((a, b) => a.date.localeCompare(b.date)).slice(-MAX_SAMPLES);
  return out;
}
