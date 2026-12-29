import { countriesIn } from './countries';
import type { Field } from './fields';
import type { Learned } from './learned';
import { TEXT } from './learned-keys';
import { isSensitive, isSensitiveOption } from './policy';
import { norm } from './text';

export interface Saved { key: string; question: string }

const significant = (s: string) => new Set(norm(s).split(' ').filter((w) => w.length > 3));
const group = (f: Field) => (TEXT.has(f.kind) ? 'text' : f.kind === 'checkgroup' ? 'many' : 'choice');

/** Saved questions that share words with this one. Only their wording is ever shown to the AI, and never a sensitive one. */
export function similarQuestions(f: Field, store: Learned, max = 8): Saved[] {
  const asked = significant(f.label);
  const all = [
    ...Object.values(store.answers).filter((a) => !a.disabled && !isSensitive(a.label) && !a.options.some(isSensitiveOption)).map((a) => ({ key: a.key, question: a.label })),
    ...store.samples.filter((s) => s.reusable && !isSensitive(s.question)).map((s) => ({ key: s.key, question: s.question })),
  ];
  return all.filter((s) => s.key.startsWith(`${group(f)}|`) && !s.key.includes('|@') && sameSubject(f.label, s.question))
    .map((s) => ({ s, n: [...significant(s.question)].filter((w) => asked.has(w)).length }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.s);
}

const has = (re: RegExp) => (s: string) => re.test(norm(s));
const SIGNS = [/\b(not|without|never|except|unable|don t|isn t|aren t|haven t)\b/, /\b(previous\w*|past|former\w*|ever|before)\b/, /\b(future|will you|going forward)\b/, /\b(minimum|least|lowest)\b/, /\b(maximum|most|highest)\b/, /\b(per month|monthly)\b/, /\b(per year|annual\w*|yearly)\b/].map(has);
/** Names inside a sentence, such as a company or a tool. A label In Title Case has none that can be told apart. */
export function names(s: string): string[] {
  const rest = s.trim().split(/\s+/).slice(1).filter((w) => /\p{L}/u.test(w));
  const capital = rest.filter((w) => /^\p{Lu}/u.test(w) && !/^I\b/.test(w));
  return capital.length > rest.length / 2 && rest.length > 1 ? [] : capital.map((w) => norm(w)).sort();
}

/** Differences that always make it another question, whatever the AI thinks. */
export function sameSubject(a: string, b: string): boolean {
  const equal = (x: string[], y: string[]) => x.join() === y.join();
  return equal(countriesIn(a).sort(), countriesIn(b).sort()) && equal((a.match(/\d+/g) ?? []).sort(), (b.match(/\d+/g) ?? []).sort())
    && equal(names(a), names(b)) && SIGNS.every((sign) => sign(a) === sign(b));
}
