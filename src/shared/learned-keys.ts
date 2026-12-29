import { countriesIn } from './countries';
import type { Field, Kind } from './fields';
import { isHoneypotLabel, isNeverField } from './policy';
import { isRowField, ruleKeyOf, someoneElse } from './rules';
import { cleanLabel, norm } from './text';

// Kept apart from learned.ts so that the script on every page doesn't have to carry the storage schemas.

/** What the page saw happen to one field. */
export interface Observation {
  field: Field;
  values: string[];
  /** What this extension put there, if anything. */
  filled: { values: string[]; source: 'profile' | 'ai' | 'learned'; matchedByAi?: true } | null;
  /** I changed it myself, and it now differs from what was there. */
  changed: boolean;
}
export const TEXT = new Set<Kind>(['text', 'textarea', 'richtext']);
const VAGUE = /^(yes|no|others?|please (specify|explain|describe|elaborate|select|choose|provide|answer)\b.*|if (yes|no|so|not|other|applicable|you)\b.*|(select|choose|pick)\b.*|answers?|comments?|details?|explain|explanation|description|date|type|value|text|response|notes?|n a|[\d ]+)$/;
const WORK_RIGHTS = /\b(authori[sz]\w*|sponsor\w*|visa|right to work|eligible to work|work permit|citizen\w*)\b/;

// Here the exact wording matters: the currency, the unit, or the country asked about.
const BY_WORDING = new Set(['currentSalary', 'expectedSalary', 'noticePeriod', 'years', 'authorized', 'sponsorship', 'authorizedWithoutSponsorship', 'basedIn']);

/**
 * Two fields with the same key ask the same thing. Questions the rules know are the same however they are worded, so
 * "LinkedIn URL" and "LinkedIn Profile" match. Others need the same wording, brackets included, because "(USD)" matters.
 */
export function keyOf(f: Field): string {
  const about = someoneElse(f) ? norm(`${f.section} ${f.group}`) : '';
  const rule = ruleKeyOf(f);
  return [TEXT.has(f.kind) ? 'text' : f.kind === 'checkgroup' ? 'many' : 'choice', rule && !BY_WORDING.has(rule) ? `@${rule}` : norm(cleanLabel(f.label)), about].filter(Boolean).join('|');
}

export function learnable(f: Field): boolean {
  const label = norm(cleanLabel(f.label));
  if (['file', 'checkbox', 'multiselect'].includes(f.kind) || label.length < 2 || label.length > 400) return false;
  if (isNeverField(f.label, f.inputType, f.autocomplete) || isHoneypotLabel(f.label) || isRowField(f)) return false;
  const rule = ruleKeyOf(f);
  // Phone numbers are written differently per form (with or without a country box); the profile handles that.
  if (rule === 'phone' || rule === 'phoneCountry') return false;
  if (!rule && VAGUE.test(label)) return false;
  // "Will you need sponsorship?" has a different answer for each country, so it must name exactly one.
  return !WORK_RIGHTS.test(label) || countriesIn(f.label).length === 1;
}
