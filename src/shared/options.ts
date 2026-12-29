import { countryCode } from './countries';
import { isPlaceholder, norm } from './text';

const DECLINE = /\b(decline|prefer not|rather not|choose not|(do not|don t) (wish|want) to|not to (say|disclose|answer|identify))\b/;
const SAME = [['male', 'man'], ['female', 'woman'], ['remote', 'fully remote'], ['on site', 'onsite', 'in office']];

// "B.Tech" is a bachelor's degree, so it may answer a list of degree levels.
const LEVELS: [string, RegExp][] = [
  ['associate', /^associate/], ['bachelor', /^(bachelors?|b ?tech|b ?e|b ?sc|b ?s|b ?a|b ?com|bca|bba|undergraduate)\b/],
  ['master', /^(masters?|m ?tech|m ?e|m ?sc|m ?s|m ?a|m ?com|mca)\b/], ['mba', /^(mba|master of business)\b/], ['doctor', /^(ph ?d|doctor)/],
];
export const degreeLevel = (s: string) => LEVELS.findLast(([, re]) => re.test(norm(s)))?.[0];

function rangeContains(option: string, n: number): boolean {
  const t = option.toLowerCase().replace(/[–—]/g, '-');
  let m;
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)/))) return n >= +m[1]! && n <= +m[2]!;
  if ((m = t.match(/(?:less than|under|<)\s*(\d+)/))) return n < +m[1]!;
  if ((m = t.match(/(?:more than|over|>)\s*(\d+)/))) return n > +m[1]!;
  if ((m = t.match(/(\d+)\s*(?:\+|or more)/))) return n >= +m[1]!;
  return false;
}

/**
 * Index of the option that means one of the wanted values, or -1.
 * A test counts only if exactly one option passes it, so an unclear choice is left to the user.
 */
export function chooseOption(options: string[], wanted: string[]): number {
  const all = options.map((text, i) => ({ i, text, n: norm(text) })).filter((o) => !isPlaceholder(o.text));
  for (const value of wanted) {
    const w = norm(value);
    if (!w) continue;
    const same = SAME.find((g) => g.includes(w)) ?? [w];
    const code = countryCode(value);
    const level = degreeLevel(value);
    const tests: ((o: (typeof all)[number]) => boolean)[] = [(o) => o.n === w, (o) => same.includes(o.n)];
    if (code) tests.push((o) => countryCode(o.text) === code);
    if (DECLINE.test(w)) tests.push((o) => DECLINE.test(o.n));
    else if (/^\d+(\.\d+)?$/.test(value.trim())) tests.push((o) => rangeContains(o.text, Number(value)));
    else tests.push((o) => o.n.startsWith(`${w} `), (o) => w.length >= 3 && ` ${o.n} `.includes(` ${w} `));
    if (level) tests.push((o) => degreeLevel(o.text) === level);
    for (const test of tests) {
      const hits = all.filter(test);
      if (hits.length === 1) return hits[0]!.i;
      if (hits.length > 1) break; // ambiguous for this value; a looser test won't help
    }
  }
  return -1;
}

/** Every option that is exactly one of the values, ignoring a code in brackets: "English (ENG)" is "English", "React Native" isn't "React". */
export function chooseMany(options: string[], values: string[]): number[] {
  const wanted = new Set(values.map(norm).filter(Boolean));
  return options.flatMap((o, i) => (wanted.has(norm(o)) || wanted.has(norm(o.replace(/\([^)]*\)/g, ' '))) ? [i] : []));
}

/** Location search results: the first one naming the city and, when known, the country or state too. */
export function chooseLocation(options: string[], city: string, wider: string[]): number {
  const has = (o: string, part: string) => ` ${norm(o)} `.includes(` ${norm(part)} `);
  const inCity = options.map((o, i) => ({ o, i })).filter(({ o }) => norm(city) && has(o, city));
  const known = wider.filter(Boolean);
  const best = inCity.filter(({ o }) => known.some((w) => has(o, w) || o.split(',').some((p) => countryCode(p) && countryCode(p) === countryCode(w))));
  if (best.length) return best[0]!.i;
  return inCity.length === 1 && !known.length ? inCity[0]!.i : -1;
}
