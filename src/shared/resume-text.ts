import type { PartialProfile } from './profile';

export interface PreparedResume {
  text: string;
  local: PartialProfile;
  /** Puts usernames back into the AI's answer, so project links still work. */
  restore: <T>(value: T) => T;
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const LINKEDIN = /(?:https?:\/\/)?(?:[\w-]+\.)?linkedin\.com\/in\/[^\s|,;)]+/gi;
// Only a profile (github.com/user), not a repository link, which belongs to a project.
const GITHUB = /(?:https?:\/\/)?(?:www\.)?github\.com\/[\w-]+\/?(?![\w/-])/gi;
const GITHUB_OWNER = /github\.com\/([\w-]+)/gi;
const GOVERNMENT_IDS = [
  /\b[A-Z]{5}\d{4}[A-Z]\b/g, // PAN
  /(?<![+\d] ?)\b\d{4}[ -]\d{4}[ -]\d{4}\b/g, // Aadhaar
  /\b\d{3}-\d{2}-\d{4}\b/g, // SSN
  /\b[A-Z]\d{7}\b/g, // passport
];
const PHONE = /(?<![\w/.-])(?:\+|\()?\d[\d ().-]{7,}\d(?![\w/])/g;

function isPhone(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, '').length;
  const years = candidate.match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g)?.length ?? 0;
  return digits >= 9 && digits <= 15 && years < 2; // two years means a date range such as "06.2021 - 08.2023"
}

const cardNumber = (digits: string) => /^\d{13,19}$/.test(digits) && [...digits].reverse().reduce((sum, d, i) => sum + (i % 2 ? [0, 2, 4, 6, 8, 1, 3, 5, 7, 9][+d]! : +d), 0) % 10 === 0;
/** Looks like a government ID or a payment card. */
export const hasIdNumber = (text: string): boolean =>
  GOVERNMENT_IDS.some((id) => new RegExp(id.source).test(text)) || /^\d{12}$/.test(text.trim()) || (text.match(/\d[\d -]{11,22}\d/g) ?? []).some((m) => cardNumber(m.replace(/\D/g, '')));

/** Takes contact details and ID numbers out of text that goes to the AI. */
export const removePrivate = (text: string): string =>
  GOVERNMENT_IDS.reduce((t, id) => t.replace(id, ''), text.replace(EMAIL, '').replace(LINKEDIN, '').replace(GITHUB, '')).replace(PHONE, (m) => (isPhone(m) ? '' : m));

function splitPhone(raw: string): { phoneCountryCode: string; phone: string } {
  const m = raw.trim().match(/^(\+\d{1,3})[ .()-]+(.+)$/);
  return m ? { phoneCountryCode: m[1]!, phone: m[2]!.trim() } : { phoneCountryCode: '', phone: raw.trim() };
}

/** Pulls contact details out on this computer, and removes them and any ID numbers from the text that goes to the AI. */
export function prepareResume(source: string, urls: string[]): PreparedResume {
  const links = [...new Set(urls)].filter((u) => /^https?:/i.test(u));
  // Links behind words ("LinkedIn") aren't in the visible text, so add them.
  let text = [source, ...(links.length ? ['Links in the document:', ...links] : [])].join('\n');
  const take = (pattern: RegExp, label: string, keep: (m: string) => boolean = () => true): string => {
    let first = '';
    text = text.replace(pattern, (m) => {
      if (!keep(m)) return m;
      first ||= m;
      return `[${label} removed]`;
    });
    return first;
  };
  const email = take(EMAIL, 'email');
  const linkedin = take(LINKEDIN, 'link');
  const github = take(GITHUB, 'link');
  for (const id of GOVERNMENT_IDS) take(id, 'ID');
  const phone = take(PHONE, 'phone', isPhone);

  // Usernames also appear inside project links, so swap them for placeholders instead of breaking the link.
  const usernames = new Map<string, string>();
  const slug = linkedin.match(/\/in\/([\w-]+)/i)?.[1];
  for (const name of [...[...text.matchAll(GITHUB_OWNER)].map((m) => m[1]!), github.match(/github\.com\/([\w-]+)/i)?.[1], slug]) {
    if (!name || [...usernames.values()].includes(name)) continue;
    const placeholder = `USERNAME${usernames.size + 1}`;
    usernames.set(placeholder, name);
    text = text.replace(new RegExp(`(?<![\\w-])${name}(?![\\w-])`, 'g'), placeholder);
  }
  const restore = <T>(value: T): T => {
    if (typeof value === 'string') return value.replace(/USERNAME\d+/g, (p) => usernames.get(p) ?? p) as T;
    if (Array.isArray(value)) return value.map(restore) as T;
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restore(v)])) as T;
    return value;
  };
  return { restore, text: text.replace(/\n{3,}/g, '\n\n').trim(), local: { contact: { email, ...splitPhone(phone) }, links: { linkedin, github } } };
}
