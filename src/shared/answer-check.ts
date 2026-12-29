import { norm } from './text';

export interface Sources { /** Facts about me. */ facts: string; question: string; /** Title, company and description. */ job: string; company: string; title: string }
export interface Limits { characters?: number; words?: number }

/** A limit stated in the question itself, such as "(max 200 words)". "At least" is not a limit. */
export function limitsOf(question: string, maxlength?: number): Limits {
  const q = question.toLowerCase().replace(/(\d),(\d{3})/g, '$1$2');
  const m = q.match(/(?:max(?:imum)?(?: of)?|up to|under|within|no more than|not exceed(?:ing)?|less than|fewer than|limit(?:ed)?(?: of| to)?|in)[: ]*(\d+) ?(words?|char)/)
    ?? q.match(/(?:\d+ ?(?:-|–|to) ?)?(\d+) ?(words?|char)\w* ?(?:max|or less|or fewer|limit)/);
  const stated = m ? Number(m[1]) : undefined;
  const characters = Math.min(maxlength ?? Infinity, m?.[2]?.startsWith('char') ? stated! : Infinity);
  return { ...(characters < Infinity && { characters }), ...(m?.[2]?.startsWith('word') && { words: stated }) };
}

const MONTHS = 'january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec'.split(' ');
const ALWAYS_OK = new Set(['i', 'ok', ...MONTHS]);
const NUMBER_WORDS: Record<string, string> = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', fifteen: '15', twenty: '20', thirty: '30', fifty: '50', hundred: '100', thousand: '1000' };
/** Sentences that say what I have done or can do, as opposed to what the job offers. */
const CLAIM = /\b(i ve|i have|i had|i was|i am (?:experienced|skilled|proficient|familiar|fluent|comfortable)|i (?:\w+ly )?(?:built|used|use|worked|work|led|developed|designed|managed|shipped|wrote|created|maintained|deployed|implemented|know|learned|introduced|improved|reduced|increased|ran|run|own|owned)|my (?:\w+ ){0,2}(?:experience|background|work|skills|expertise|knowledge)|experience (?:with|in))\b/;

const words = (s: string) => s.match(/[\p{L}\p{N}][\p{L}\p{N}+#.&/'’-]*/gu)?.map((w) => w.replace(/['’]s$/i, '').replace(/[.'’/&-]+$/, '')) ?? [];
function vocabulary(...texts: string[]): Set<string> {
  const out = new Set<string>();
  for (const w of words(texts.join(' ').toLowerCase())) for (const part of [w, ...w.split(/[/&.'’-]/)]) { out.add(part); out.add(part.replace(/s$/, '')); }
  return out;
}
const has = (v: Set<string>, word: string) => {
  const w = word.toLowerCase();
  return ALWAYS_OK.has(w) || v.has(w) || v.has(w.replace(/s$/, '')) || w.split(/[/&.'’-]/).every((p) => !p || v.has(p) || v.has(p.replace(/s$/, '')));
};

/** Problems that make a written answer unusable. Catches invented names, tools and numbers; it can't judge tone or meaning. */
export function problemsWith(answer: string, src: Sources, limits: Limits): string[] {
  const problems: string[] = [];
  if (!answer.trim()) return ['The answer is empty.'];
  if (limits.characters && answer.length > limits.characters) problems.push(`It is ${answer.length} characters; the limit is ${limits.characters}.`);
  const count = answer.trim().split(/\s+/).length;
  if (limits.words && count > limits.words) problems.push(`It is ${count} words; the limit is ${limits.words}.`);
  if (/\[[^\]]+\]|<[^>]+>|\{\{/.test(answer)) problems.push('It contains a placeholder or a tag.');
  if (/https?:|www\.|\S@\S/i.test(answer)) problems.push('It contains a link or an address.');

  const mine = vocabulary(src.facts, src.company, src.title);
  const any = vocabulary(src.facts, src.question, src.job, src.company, src.title);
  const myNumbers = new Set(src.facts.match(/\d+(?:[.,]\d+)*/g)?.flatMap((n) => [n, n.replaceAll(',', ''), n.replace(/^0/, '')]));
  const allNumbers = new Set([...myNumbers, ...(`${src.question} ${src.job}`.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replaceAll(',', ''))]);
  const unknown = new Set<string>();
  for (const sentence of answer.split(/(?<=[.!?])\s+|\n+|[,;]?\s+(?=(?:(?:and|but|so) )?I(?:['’]d| would| want| hope)\b)/)) {
    const claim = CLAIM.test(norm(sentence));
    for (const n of sentence.match(/\d+(?:[.,]\d+)*/g) ?? []) if (!(claim ? myNumbers : allNumbers).has(n.replaceAll(',', ''))) unknown.add(n);
    const counted = norm(sentence).match(new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join('|')}) (?:\\w+ )?(?:years?|months?|percent|people|engineers|developers|users|customers|clients|countries)\\b`))?.[1];
    if (claim && counted && NUMBER_WORDS[counted] && !myNumbers.has(NUMBER_WORDS[counted]) && !mine.has(counted)) unknown.add(counted);
    words(sentence).forEach((w, i) => {
      const named = /^\p{Lu}/u.test(w) ? i > 0 || /.\p{Lu}|\d|[+#]/u.test(w) : /\p{Lu}/u.test(w);
      if (named && !/^\d/.test(w) && !/^I['’]/.test(w) && !has(claim ? mine : any, w)) unknown.add(w);
    });
  }
  if (unknown.size) problems.push(`It says things about the applicant that the facts don't: ${[...unknown].slice(0, 8).join(', ')}.`);
  return problems;
}
