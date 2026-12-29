import type { Action, Field } from './fields';
import { isSensitive, isSensitiveOption, isSensitiveSection } from './policy';
import type { Profile } from './profile';
import { answerWith, fits, mapFields, ruleKeysUsed, someoneElse } from './rules';
import { cleanLabel, norm } from './text';

const ELSEWHERE = /\b(want|prefer\w*|desired?|applying|apply|willing|interested|open to|like to|birth|born)\b/;

/**
 * The only profile entries the AI may point at. It sees these names and descriptions, never the values.
 * Salary, work authorization, equal opportunity answers and the like are left out on purpose.
 * `unless` rejects questions where that entry would be a wrong or invented answer, whatever the AI says.
 */
export const AI_KEYS: Record<string, { about: string; unless?: RegExp }> = {
  firstName: { about: 'first / given name' },
  middleName: { about: 'middle name' },
  lastName: { about: 'last / family name' },
  fullName: { about: 'full name' },
  preferredName: { about: 'the name they like to be called' },
  email: { about: 'email address' },
  phone: { about: 'phone number' },
  addressLine1: { about: 'street address' },
  city: { about: 'city they live in now', unless: ELSEWHERE },
  state: { about: 'state or region they live in now', unless: ELSEWHERE },
  postalCode: { about: 'postal code' },
  country: { about: 'country they live in now', unless: ELSEWHERE },
  location: { about: 'where they live now: city, state and country together', unless: ELSEWHERE },
  linkedin: { about: 'LinkedIn link' },
  github: { about: 'GitHub link' },
  twitter: { about: 'Twitter / X link' },
  portfolio: { about: 'personal website or portfolio link' },
  company: { about: 'current or latest employer', unless: /\b(applying|apply|previous|former|interested|dream)\b/ },
  title: { about: 'current or latest job title', unless: /\b(applying|apply|previous|former|interested|desired?|prefer\w*|want|seeking)\b/ },
  years: { about: 'total years of all work experience (not years with one skill, tool or field)' },
  skills: { about: 'list of skills', unless: /\b(year|years|expert|advanced|proficien\w+|best|strongest|top|rate|language|languages)\b|\d/ },
  languages: { about: 'human languages they know (not programming languages)', unless: /\b(program\w*|coding|script\w*|computer|native|mother tongue|first language|main language|best)\b/ },
  school: { about: 'latest university or college', unless: /\b(high school|secondary|previous|other)\b/ },
  degree: { about: 'latest degree', unless: /\b(high school|secondary)\b/ },
  field: { about: 'field of study / major of the latest degree' },
  graduationDate: { about: 'graduation date or year of the latest degree', unless: /\bstart\w*\b/ },
  source: { about: 'how they heard about the job' },
  workMode: { about: 'preferred work mode: remote, hybrid or on site' },
  preferredLocations: { about: 'places they would like to work' },
};

// Filler allowed around "years of experience". Any other word ("Python", "managing") makes it a different question.
const YEARS_WORDS = new Set('how many much what is s are your the total overall number no of in years year yrs do you have full time professional work working experience please enter provide indicate state currently'.split(' '));

const ASKS_YES_NO = /^(do|does|did|are|is|was|were|have|has|had|can|could|will|would|should|may) /;
const POLITE = /^(can|could|would|will|may) (you|we)( please| kindly)? (share|provide|give|tell|enter|add|list|send|have|get)\b/;

function allowed(key: string, f: Field): boolean {
  const label = norm(cleanLabel(f.label));
  const about = AI_KEYS[key];
  if (!about || about.unless?.test(label) || someoneElse(f)) return false;
  if (key === 'years' && label.split(' ').some((w) => !YEARS_WORDS.has(w))) return false;
  // "Do you use GitHub?" in a text box wants a yes or no, not a link.
  if (['text', 'textarea', 'richtext'].includes(f.kind) && ASKS_YES_NO.test(label) && !POLITE.test(label)) return false;
  return true;
}

const SENDABLE = new Set(['text', 'textarea', 'richtext', 'select', 'radio', 'buttons', 'combobox', 'checkgroup']);

/** Fields the rules could not settle and that may be described to the AI. Sensitive ones never are. */
export function fieldsForAi(fields: Field[], open: Set<string>, p: Profile): Field[] {
  const actions = mapFields(fields, p);
  const left = fields.filter((f, i) => {
    const a = actions[i]!;
    return a.do === 'needs-you' && a.unknown && open.has(f.id) && SENDABLE.has(f.kind) && cleanLabel(f.label)
      && ![f.label, f.group].some(isSensitive) && !f.options.some(isSensitiveOption) && !isSensitiveSection(f.section);
  });
  // A stray newsletter box in some other frame isn't an application form and isn't worth a request.
  const known = actions.filter((a) => a.do === 'fill').length;
  return known >= 2 || fields.length >= 3 ? left : [];
}

/** Only I can say what I'm willing to do, prefer, or how good I am. A "not" in the question makes a yes too easy to get wrong. */
const ONLY_ME = /\b(willing|available|availability|commut\w*|travel\w*|on ?call|shifts?|weekends?|overtime|on ?site|in office|hybrid|remote\w*|in person|prefer\w*|start|rate|rating|scale|how (?:well|strong|good|comfortable|confident)|not|without|never|except)\b/;

/** Required fields still open whose answer may follow from my work history, education and skills, with my saved value if it didn't match. */
export function deducible(fields: Field[], open: Set<string>, p: Profile): { field: Field; saved?: string }[] {
  const actions = mapFields(fields, p);
  const anyRequired = fields.some((f) => f.required); // some forms mark nothing at all
  return fields.flatMap((f, i) => {
    const a = actions[i]!;
    const many = f.kind === 'checkgroup' || f.kind === 'multiselect';
    const choice = !['text', 'textarea', 'richtext'].includes(f.kind);
    if (!open.has(f.id) || (anyRequired && !f.required) || !(SENDABLE.has(f.kind) || many) || (choice && !f.options.length) || !cleanLabel(f.label)) return [];
    if ([f.label, f.group].some(isSensitive) || f.options.some(isSensitiveOption) || isSensitiveSection(f.section) || someoneElse(f) || ONLY_ME.test(norm(f.label))) return [];
    if (a.do === 'fill') return choice ? [{ field: f, saved: a.values[0]! }] : []; // I have an answer, but it matched no option
    return a.do === 'needs-you' && (a.unknown || many) ? [{ field: f }] : [];
  });
}

/** Same, by id, before the choices in pop-up menus are known. */
export function worthAsking(fields: Field[], open: Set<string>, p: Profile): string[] {
  if (!p.work.length && !p.education.length && !p.projects.length && !p.skills.length) return [];
  return deducible(fields.map((f) => (f.kind === 'combobox' && !f.options.length ? { ...f, options: ['?'] } : f)), open, p).map((x) => x.field.id);
}

/** The AI's answer for a question that needs a few written sentences instead of a profile entry. */
export const WRITE = 'write';
export const canWrite = (f: Field): boolean => (f.kind === 'textarea' || f.kind === 'richtext' || (f.kind === 'text' && f.inputType === 'text'));

/** Turns the AI's choice of profile entries into values, taken from the profile and checked by code. */
export function actionsFromKeys(fields: Field[], keys: Map<string, string>, p: Profile): Action[] {
  const used = ruleKeysUsed(fields);
  const out: Action[] = [];
  for (const f of fields) {
    const key = keys.get(f.id);
    if (!key || !allowed(key, f)) continue;
    // "School" may be answered once from the latest entry; a second one would be another row.
    if (['school', 'degree', 'field', 'graduationDate'].includes(key)) {
      if (used.has(key)) continue;
      used.add(key);
    }
    const action = answerWith(key, fields, f, p);
    if (action.do === 'fill' && action.values.some((v) => fits(v, f))) out.push({ ...action, matchedByAi: true });
  }
  return out;
}
