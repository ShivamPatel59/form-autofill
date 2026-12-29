export interface DateParts { y: number; m?: number; d?: number }
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const month = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1 || undefined;

/** Reads a date written unambiguously. Something like 03/04/2023 returns null, because its order is unknown. */
export function parseDate(text: string): DateParts | null {
  const t = text.trim();
  let m;
  if ((m = t.match(/^(\d{4})(?:[-/](\d{1,2})(?:[-/](\d{1,2}))?)?$/))) return check({ y: +m[1]!, m: m[2] ? +m[2] : undefined, d: m[3] ? +m[3] : undefined });
  if ((m = t.match(/^([A-Za-z]{3,9})\.?,? '?(\d{4})$/))) return check({ y: +m[2]!, m: month(m[1]!) }, true);
  if ((m = t.match(/^(\d{1,2})[-/.](\d{4})$/))) return check({ y: +m[2]!, m: +m[1]! });
  if ((m = t.match(/^(\d{1,2})(?:st|nd|rd|th)? ([A-Za-z]{3,9}),? (\d{4})$/))) return check({ y: +m[3]!, m: month(m[2]!), d: +m[1]! }, true);
  if ((m = t.match(/^([A-Za-z]{3,9}) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/))) return check({ y: +m[3]!, m: month(m[1]!), d: +m[2]! }, true);
  return null;
}
const check = (p: DateParts, needsMonth = false): DateParts | null =>
  (needsMonth && !p.m) || (p.m !== undefined && (p.m < 1 || p.m > 12)) || (p.d !== undefined && (p.d < 1 || p.d > 31)) ? null : p;

const pad = (n: number) => String(n).padStart(2, '0');

/** Formats for a field, or null when the field wants more detail than is known (a day is never made up). */
export function formatDate(value: string, inputType: string, placeholder: string): string | null {
  const p = parseDate(value);
  if (inputType === 'date') return p?.m && p.d ? `${p.y}-${pad(p.m)}-${pad(p.d)}` : null;
  if (inputType === 'month') return p?.m ? `${p.y}-${pad(p.m)}` : null;
  const pattern = placeholder.trim().toLowerCase().match(/^(dd|mm|yyyy)([-/.\s]*)(?:(dd|mm|yyyy))?([-/.\s]*)(?:(dd|mm|yyyy))?$/);
  if (!pattern) return value;
  if (!p) return null;
  const parts: Record<string, string | undefined> = { yyyy: String(p.y), mm: p.m && pad(p.m), dd: p.d && pad(p.d) } as Record<string, string | undefined>;
  let out = '';
  for (const token of pattern.slice(1)) {
    if (!token) continue;
    if (!(token in parts)) { out += token; continue; }
    if (!parts[token]) return null;
    out += parts[token];
  }
  return out;
}

/** Candidates for a dropdown holding just the month or just the year. */
export function datePart(value: string, part: 'month' | 'year'): string[] {
  const p = parseDate(value);
  if (!p) return [];
  if (part === 'year') return [String(p.y)];
  return p.m ? [FULL[p.m - 1]!, FULL[p.m - 1]!.slice(0, 3), pad(p.m), String(p.m)] : [];
}
