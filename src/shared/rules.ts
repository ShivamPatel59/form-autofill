import { countriesIn, countryCode } from './countries';
import { datePart, formatDate, parseDate } from './dates';
import { degreeLevel } from './options';
import type { Action, Field } from './fields';
import { isSensitive } from './policy';
import type { Profile } from './profile';
import { candidates } from './field-type';
import { norm, normLabel } from './text';

// Rules match the WHOLE label, give or take filler words. "GitHub URL" matches; "Do you have experience with GitHub?" doesn't.
const PRE = "(?:(?:please )?(?:enter|provide|share|add|list|specify|confirm|re enter|link to|what is|what s|whats) )?(?:(?:your|the|a|an|my|candidate|applicant) )*(?:(?:current|primary|personal) )*";
const POST = '(?: (?:url|urls|link|links|profile|page|address|number|no|here|if any|if applicable|if available))*';
const whole = (core: string) => new RegExp(`^${PRE}(?:${core})${POST}$`);

type Ctx = { p: Profile; f: Field; label: string; raw: string; row: number; hasPhoneCountry: boolean };
/** The field is right to stay empty. */
const SKIP = Symbol('skip');
type Result = typeof SKIP | string | string[] | { city: string; wider: string[]; values: string[] } | null;
interface Rule { key: string; auto?: string[]; match?: RegExp; when?: (c: Ctx) => boolean; row?: boolean; get: (c: Ctx) => Result }

const contextOf = (f: Field) => norm(`${f.section} ${f.group}`);
const inEducation = ({ f }: Ctx) => /\b(education|school|academic|university)\b/.test(contextOf(f));
const inWork = ({ f }: Ctx) => /\b(employment|work (history|experience)|experience|job history)\b/.test(contextOf(f)) && !inEducation({ f } as Ctx);
const inPhone = ({ f }: Ctx) => /\bphone\b/.test(norm(f.group));
export const someoneElse = (f: Field) => /\b(reference|referee|referrer|referral|emergency|manager|recruiter)\b/.test(`${contextOf(f)} ${norm(f.label)}`);

const join = (...parts: string[]) => parts.map((s) => s.trim()).filter(Boolean).join(' ');
const place = (p: Profile): Result => {
  const { city, state, country } = p.address;
  if (!city) return null;
  return { city, wider: [country, state].filter(Boolean), values: [[city, state, country].filter(Boolean).join(', ')] };
};
const currentJob = ({ p, label }: Ctx) => {
  const job = p.work[0];
  if (!job) return undefined;
  const mustBeCurrent = /\b(current|present)\b/.test(label) && !/\b(recent|last|previous)\b/.test(label);
  return mustBeCurrent && !job.current ? undefined : job;
};
const rowOf = (c: Ctx) => (inEducation(c) ? c.p.education[c.row] : inWork(c) ? c.p.work[c.row] : undefined);

function salary(c: Ctx, amount: string): Result {
  const { currency } = c.p.preferences;
  if (!amount) return null;
  const asked = c.raw.match(/\b(USD|EUR|GBP|INR|CAD|AUD|SGD|AED|CHF|JPY)\b|[$€£₹]/)?.[0];
  const mine = { USD: '$', EUR: '€', GBP: '£', INR: '₹' }[currency.toUpperCase()];
  if (asked && asked !== currency.toUpperCase() && asked !== mine) return null; // never convert
  if (/\b(hour|hourly|month|monthly|day|daily|lpa|lakhs?|thousands?|k)\b/.test(norm(c.raw))) return null; // the unit may differ from mine
  const plain = /^[\d.,\s]+$/.test(amount);
  return c.f.inputType === 'number' ? (plain ? amount.replace(/[,\s]/g, '') : null) : plain && currency && !asked ? `${currency} ${amount}` : amount;
}

/** Work authorization answers need exactly one country named in the question, and an entry for it in the profile. */
function authorization(c: Ctx, pick: (a: Profile['authorization'][number]) => string): Result {
  const asked = countriesIn(c.raw);
  if (asked.length !== 1) return null;
  const entry = c.p.authorization.find((a) => countryCode(a.country) === asked[0]);
  return entry ? pick(entry) || null : null;
}

const ADDRESS = new Set(['addressLine1', 'addressLine2', 'location', 'city', 'state', 'postalCode', 'country']);

const BASED_IN = /^(?:are|do) you (?:currently |presently )?(?:based|located|living|live|reside|residing)(?: out)? (?:of|in)(?: the)? /;

const RULES: Rule[] = [
  { key: 'rowLocation', row: true, match: whole('(?:job |work |company )?location'), when: inWork, get: (c) => c.p.work[c.row]?.location ?? null },
  { key: 'rowDescription', row: true, match: whole('(?:role |job |work )?(?:description|responsibilities|duties)'), when: inWork, get: (c) => c.p.work[c.row]?.description ?? null },
  { key: 'rowCurrent', row: true, match: /^(?:i )?(?:am )?(?:currently|still|presently) (?:work|working|employed)(?: here| in this (?:role|position|job))?$|^(?:this is my )?current (?:job|role|position|employer)$/, when: inWork, get: (c) => (c.p.work[c.row] ? (c.p.work[c.row]!.current ? 'Yes' : SKIP) : null) },
  { key: 'firstName', auto: ['given-name'], match: whole('(?:legal )?(?:first|given) name|forename'), get: ({ p }) => p.contact.firstName },
  { key: 'middleName', auto: ['additional-name'], match: whole('(?:legal )?middle name'), get: ({ p }) => p.contact.middleName },
  { key: 'lastName', auto: ['family-name'], match: whole('(?:legal )?(?:last|family) name|surname'), get: ({ p }) => p.contact.lastName },
  { key: 'fullLegalName', match: whole('(?:full legal|legal full|legal) name'), get: ({ p: { contact: c } }) => (c.firstName && c.lastName ? join(c.firstName, c.middleName, c.lastName) : null) },
  { key: 'fullName', auto: ['name'], match: whole('(?:full )?name|first and last name|name first and last'), get: ({ p: { contact: c } }) => (c.firstName && c.lastName ? join(c.firstName, c.lastName) : null) },
  { key: 'preferredName', match: /^(?:what is your |your )?(?:preferred (?:first )?name|nickname)\b|\bname you d prefer\b/, get: ({ p }) => p.contact.preferredName },
  { key: 'email', auto: ['email'], match: whole('e ?mail(?: id)?'), get: ({ p }) => p.contact.email },
  { key: 'phoneCountry', auto: ['tel-country-code'], match: whole('country(?: code)?|phone country(?: code)?|country phone code|dial(?:ing|ling)? code'), when: (c) => inPhone(c) || /\b(phone|dial|country code)/.test(c.label), get: ({ p, f }) => {
    const code = p.contact.phoneCountryCode;
    return f.kind === 'text' ? code : [p.address.country, code].filter(Boolean);
  } },
  { key: 'phone', auto: ['tel', 'tel-national'], match: whole('(?:mobile |cell |contact |tele)?phone|mobile|cell|contact number|telephone'), get: ({ p: { contact: c }, f, hasPhoneCountry }) => {
    if (!c.phone) return null;
    const national = hasPhoneCountry || f.autocomplete === 'tel-national' || !c.phoneCountryCode || c.phone.startsWith('+');
    return national ? c.phone : `${c.phoneCountryCode} ${c.phone}`;
  } },
  { key: 'addressLine1', auto: ['address-line1', 'street-address'], match: whole('(?:street|home|mailing|residential)? ?address(?: line)?(?: 1)?|street'), get: ({ p }) => p.address.line1 },
  { key: 'addressLine2', auto: ['address-line2'], match: whole('address(?: line)? 2|apartment|apt|suite'), get: ({ p }) => p.address.line2 },
  { key: 'location', match: /^(?:(?:what is |what s )?(?:your )?(?:current |home )?location|where are you (?:currently )?(?:located|based)|city (?:and )?(?:state|country)(?: (?:and )?country)?)$/, get: ({ p }) => place(p) },
  { key: 'city', auto: ['address-level2'], match: whole('(?:home )?city(?: town)?|town'), get: ({ p, f }) => (f.kind === 'combobox' ? place(p) : p.address.city) },
  { key: 'state', auto: ['address-level1'], match: whole('state|province|region|state (?:or )?(?:province|region)|county'), get: ({ p }) => p.address.state },
  { key: 'postalCode', auto: ['postal-code'], match: whole('(?:zip|postal|post|pin) ?code|zip|zip (?:or )?postal(?: code)?|postcode'), get: ({ p }) => p.address.postalCode },
  { key: 'country', auto: ['country', 'country-name'], match: whole('country(?: region)?|country of residence|(?:in )?(?:which|what) country (?:do|are) you (?:currently )?(?:live|reside|living|residing|located|based)(?: in)?'), get: ({ p }) => p.address.country },
  { key: 'linkedin', match: whole('linked ?in'), get: ({ p }) => p.links.linkedin },
  { key: 'github', match: whole('git ?hub'), get: ({ p }) => p.links.github },
  { key: 'twitter', match: whole('twitter|x twitter|twitter x'), get: ({ p }) => p.links.twitter },
  { key: 'portfolio', match: whole('portfolio|website|web site|personal (?:web ?)?site|portfolio (?:or )?(?:personal )?website|website (?:or )?portfolio|blog'), get: ({ p }) => p.links.portfolio },

  // Repeating rows: the first "School" gets the first education entry, the second gets the second, and so on.
  { key: 'school', row: true, match: whole('(?:school|university|college|institution)(?: (?:or )?(?:university|college))?(?: name)?'), get: ({ p, row }) => p.education[row]?.institution ?? null },
  { key: 'degree', row: true, match: whole('degree(?: type| obtained)?|(?:highest )?qualification'), get: ({ p, row }) => p.education[row]?.degree ?? null },
  { key: 'field', row: true, match: whole('discipline|major|field of study|area of study|speciali[sz]ation'), get: ({ p, row }) => p.education[row]?.field ?? null },
  { key: 'grade', row: true, match: whole('c?gpa|grade|overall result'), when: inEducation, get: ({ p, row }) => p.education[row]?.grade ?? null },
  ...(['start', 'end'] as const).flatMap((edge) => (['month', 'year', ''] as const).map((part): Rule => ({
    key: `${edge}Date${part}`, row: true, match: whole(`(?:${edge}|${edge === 'start' ? 'from' : 'to'})(?: date)?${part && ` ${part}`}`), when: (c) => inEducation(c) || inWork(c),
    get: (c) => {
      const entry = rowOf(c);
      if (edge === 'end' && entry && 'current' in entry && entry.current) return SKIP;
      const value = entry?.[`${edge}Date`];
      return !value ? null : part ? datePart(value, part) : formatDate(value, c.f.inputType, c.f.placeholder);
    },
  }))),
  { key: 'rowCompany', row: true, match: whole('company(?: name)?|employer(?: name)?|organi[sz]ation'), when: inWork, get: (c) => c.p.work[c.row]?.company ?? null },
  { key: 'rowTitle', row: true, match: whole('(?:job )?title|position|role'), when: inWork, get: (c) => c.p.work[c.row]?.title ?? null },
  { key: 'company', auto: ['organization'], match: whole('(?:current |present |most recent )*(?:or (?:previous|most recent|last) )?(?:company|employer|organi[sz]ation)(?: name)?'), get: (c) => currentJob(c)?.company ?? null },
  { key: 'title', auto: ['organization-title'], match: whole('(?:current |present |most recent )*(?:or (?:previous|most recent|last) )?(?:job title|title|designation|role|position)'), get: (c) => currentJob(c)?.title ?? null },
  { key: 'years', match: /^(?:how many )?(?:total )?(?:years of )?(?:total |overall )?(?:professional |work |relevant work )?experience(?: in years| do you have)?$|^years of experience$/, when: ({ label }) => /\b(years|total)\b/.test(label), get: ({ p }) => p.yearsExperience },
  { key: 'graduationDate', match: whole('(?:expected |anticipated )?graduation (?:date|year)|year of graduation|(?:date|year) graduated'), get: ({ p, f, label }) => {
    const value = p.education[0]?.endDate;
    return !value ? null : /\byear\b/.test(label) || f.inputType === 'number' ? datePart(value, 'year') : formatDate(value, f.inputType, f.placeholder);
  } },
  // "Based in Germany?" but not "based in Berlin, Germany?": only a bare country can be compared with my own.
  { key: 'basedIn', match: BASED_IN, when: (c) => !!countryCode(c.label.replace(BASED_IN, '').trim()), get: (c) => { const mine = countryCode(c.p.address.country); return mine ? (countryCode(c.label.replace(BASED_IN, '').trim()) === mine ? 'Yes' : 'No') : null; } },
  { key: 'highestDegree', match: /^(?:what is )?(?:your |the )?highest (?:level of |completed )?(?:education|degree|qualification)(?: level)?(?: (?:you have )?(?:completed|obtained|attained|achieved|earned|received))?$|^(?:level of education|education level)(?: completed)?$/, get: ({ p }) => {
    const order = ['associate', 'bachelor', 'master', 'mba', 'doctor'];
    const today = new Date();
    // A degree I'm still studying for doesn't count yet.
    const finished = p.education.filter((e) => { const d = parseDate(e.endDate); return degreeLevel(e.degree) && d && (d.y < today.getFullYear() || (d.y === today.getFullYear() && (d.m ?? 12) <= today.getMonth() + 1)); });
    return finished.sort((a, b) => order.indexOf(degreeLevel(b.degree)!) - order.indexOf(degreeLevel(a.degree)!))[0]?.degree ?? null;
  } },
  // Names only: a level like "fluent" would claim more than a list of languages says.
  { key: 'languages', match: whole('languages?(?: skills?)?(?: spoken| known)?|(?:which|what) languages do you (?:speak|know)'), get: ({ p, label }) => (/\b(fluent\w*|native|proficien\w+|advanced|business|professional)\b/.test(label) ? null : p.languages.map((l) => l.name)) },
  { key: 'preferredLocations', match: whole('preferred (?:work )?locations?'), get: ({ p }) => p.preferences.locations },
  { key: 'skills', match: whole('(?:key |technical )?skills'), get: ({ p }) => p.skills },
  { key: 'source', match: /^(?:how|where) did you (?:first )?(?:hear|learn|find out) about\b/, get: ({ p }) => p.preferences.jobSource },

  { key: 'dateOfBirth', auto: ['bday'], match: whole('date of birth|birth ?date|dob'), get: ({ p, f }) => (p.contact.dateOfBirth ? formatDate(p.contact.dateOfBirth, f.inputType, f.placeholder) : null) },
  { key: 'nationality', match: whole('nationality'), get: ({ p }) => p.contact.nationality },
  { key: 'currentSalary', match: whole('(?:annual )?current (?:annual )?(?:base )?(?:salary|ctc|compensation)'), get: (c) => salary(c, c.p.preferences.currentSalary) },
  { key: 'expectedSalary', match: /^(?:what are |what is |please (?:share|provide) )?(?:your )?(?:annual )?(?:(?:expected|desired) (?:annual )?(?:salary|ctc|compensation|pay)|(?:salary|compensation|ctc|pay) (?:expectations?|requirements?))(?: range)?$/, get: (c) => salary(c, c.p.preferences.expectedSalary) },
  { key: 'noticePeriod', match: whole('notice period|how long is your notice period'), get: ({ p, f, raw }) => {
    const value = p.preferences.noticePeriod;
    if (f.inputType !== 'number' && !/\bdays\b/i.test(raw)) return value;
    return value.match(/^(\d+)(?: days?)?$/i)?.[1] ?? null; // months and weeks aren't converted
  } },
  { key: 'earliestStart', match: /^(?:what is your |your )?(?:earliest |available |availability |possible )*(?:start(?:ing)? date|date available)$|^when can you start$/, when: (c) => !inEducation(c) && !inWork(c), get: ({ p, f }) => (p.preferences.earliestStart ? formatDate(p.preferences.earliestStart, f.inputType, f.placeholder) : null) },
  { key: 'relocation', match: /^(?:are you )?(?:willing|open|able)(?: and able)? to relocat(?:e|ion|ing)$/, get: ({ p }) => p.preferences.relocation },
  { key: 'workMode', match: whole('(?:preferred )?work(?:place)? (?:mode|arrangement|type|preference|model)'), get: ({ p }) => p.preferences.workMode },

  { key: 'authorizedWithoutSponsorship', match: /^(?:are|do|can) you\b.*\b(?:authori[sz]ed|eligible|right|permitted|able|authori[sz]ation) to work\b.*\bwithout\b.*\bsponsor/, get: (c) => authorization(c, (a) => (!a.authorized || !a.needsSponsorship ? '' : a.authorized === 'yes' && a.needsSponsorship === 'no' ? 'Yes' : 'No')) },
  { key: 'sponsorship', match: /^(?:will|do|would) you\b.*\b(?:require|need)\b.*\bsponsor/, get: (c) => authorization(c, (a) => a.needsSponsorship) },
  { key: 'authorized', match: /^(?:are|do) you\b.*\b(?:authori[sz]ed|eligible|right|permitted|authori[sz]ation) to work\b/, when: ({ label }) => !/sponsor/.test(label), get: (c) => authorization(c, (a) => a.authorized) },

  { key: 'gender', match: whole('gender(?: identity)?|sex|gender sex'), get: ({ p }) => p.eeo.gender },
  { key: 'pronouns', match: whole('(?:preferred )?pronouns'), get: ({ p }) => p.eeo.pronouns },
  { key: 'hispanic', match: /^(?:are you )?(?:of )?hispanic(?: or)? latin[oax](?: [aox])?$/, get: ({ p }) => p.eeo.hispanicLatino },
  { key: 'ethnicity', match: whole('race|ethnicity|race (?:and |or )?ethnicity|ethnicity (?:and |or )?race|(?:racial|ethnic) (?:background|identity)'), get: ({ p }) => p.eeo.ethnicity },
  { key: 'veteran', match: whole('(?:protected )?veteran(?: status)?'), get: ({ p }) => p.eeo.veteran },
  { key: 'disability', match: whole('disability(?: status)?'), get: ({ p }) => p.eeo.disability },
  { key: 'orientation', match: whole('sexual orientation'), get: ({ p }) => p.eeo.sexualOrientation },
];

const findRule = (c: Ctx): Rule | undefined => {
  if (someoneElse(c.f)) return undefined;
  // My home address doesn't belong in a job or school entry.
  const ok = (r: Rule) => (!r.when || r.when(c)) && !(ADDRESS.has(r.key) && (inWork(c) || inEducation(c)));
  // The visible label wins over autocomplete, which sites often copy between fields.
  return RULES.find((r) => r.match?.test(c.label) && ok(r)) ?? (c.f.autocomplete ? RULES.find((r) => r.auto?.includes(c.f.autocomplete)) : undefined);
};

/** Entries that are lists: joined in a text box, ticked one by one in a group of tick boxes. */
const LISTS = new Set(['skills', 'languages']);

function prepare(fields: Field[], p: Profile) {
  const contexts = fields.map((f): Ctx => ({ p, f, label: normLabel(f.label), raw: f.label, row: 0, hasPhoneCountry: false }));
  const rules = contexts.map(findRule);
  const hasPhoneCountry = rules.some((r) => r?.key === 'phoneCountry');
  for (const c of contexts) c.hasPhoneCountry = hasPhoneCountry;
  return { contexts, rules };
}

function answer(rule: Rule, c: Ctx): Action {
  const { kind, id } = c.f;
  const needs = (reason: string): Action => ({ id, do: 'needs-you', reason });
  const many = kind === 'checkgroup';
  if (kind === 'multiselect' || many !== (many && LISTS.has(rule.key))) return needs('Choose what applies.');
  const got = rule.get(c);
  if (got === SKIP) return { id, do: 'skip' };
  const location = got && typeof got === 'object' && !Array.isArray(got) ? { city: got.city, wider: got.wider } : undefined;
  let values = (got === null ? [] : typeof got === 'string' ? [got] : Array.isArray(got) ? got : got.values).map((v) => v.trim()).filter(Boolean);
  if (LISTS.has(rule.key) && !many) {
    if (kind !== 'text' && kind !== 'textarea' && kind !== 'richtext') return needs('Choose what applies.');
    values = values.length ? [values.join(', ')] : [];
  }
  if (!values.length) return needs(isSensitive(c.f.label) ? 'Only you can answer this.' : 'Not in your profile.');
  if ((kind === 'text' || kind === 'textarea') && !values.some((v) => fits(v, c.f))) return needs("Your saved value is too long or the wrong type for this field.");
  return { id, do: 'fill', values, source: 'profile', ...(location && { location }) };
}

/** Maps fields to profile values with fixed rules only. Anything uncertain comes back as needs-you. */
export function mapFields(fields: Field[], p: Profile): Action[] {
  const { contexts, rules } = prepare(fields, p);
  const seen = new Map<string, number>();
  return contexts.map((c, i): Action => {
    const { kind, id } = c.f;
    if (kind === 'file') return { id, do: 'needs-you', reason: 'Attach this file yourself.' };
    const rule = rules[i];
    if (kind === 'checkbox' && rule?.key !== 'rowCurrent') return { id, do: 'needs-you', reason: 'Read this and tick it yourself.' };
    if (!rule) return { id, do: 'needs-you', reason: isSensitive(c.f.label) ? 'Only you can answer this.' : 'Not in your profile.', unknown: true };
    if (rule.row) {
      // "Work Experience 2" says which entry it is. Otherwise count.
      const numbered = c.f.section.match(/\s(\d{1,2})$/)?.[1];
      c.row = numbered ? Number(numbered) - 1 : (seen.get(rule.key) ?? 0);
      seen.set(rule.key, c.row + 1);
    }
    return answer(rule, c);
  });
}

/** Rules that already claim a field on this form. */
export const ruleKeysUsed = (fields: Field[]): Set<string> => new Set(fields.map((f) => findRule({ f, label: normLabel(f.label) } as Ctx)?.key ?? ''));

/** The value one particular rule gives for a field, whatever the field's label says. */
export function answerWith(key: string, fields: Field[], f: Field, p: Profile): Action {
  const { contexts } = prepare(fields, p);
  const rule = RULES.find((r) => r.key === key);
  const c = contexts[fields.indexOf(f)];
  return rule && c ? answer(rule, c) : { id: f.id, do: 'needs-you', reason: 'Not in your profile.' };
}

/** Whether a value is the right kind of data for a box. */
export const fits = (value: string, f: Field): boolean => candidates(value, f).length > 0;

export const ruleKeyOf = (f: Field): string | undefined => findRule({ f, label: normLabel(f.label) } as Ctx)?.key;

/** Part of a repeating job or education entry. Those come from the profile, row by row, and aren't learned. */
export function isRowField(f: Field): boolean {
  const c = { f, label: normLabel(f.label) } as Ctx;
  return !!findRule(c)?.row || ((inEducation(c) || inWork(c)) && c.label.split(' ').length <= 3 && !f.label.includes('?'));
}
