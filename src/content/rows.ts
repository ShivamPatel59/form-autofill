import type { RowCounts } from '../shared/fill-messages';
import { norm } from '../shared/text';
import { ruleKeyOf } from '../shared/rules';
import { isVisible, queryAll, textOf } from './dom';
import { click } from './filler';
import { scan, type Found } from './scanner';

type Section = keyof RowCounts;
const FIRST_FIELD: Record<Section, string[]> = { work: ['rowCompany', 'rowTitle'], education: ['school'] };
const MAX_ROWS = 6;

/** "Add" buttons of the job and education sections, and nothing else. */
export function findAdders(): Partial<Record<Section, HTMLElement>> {
  const out: Partial<Record<Section, HTMLElement>> = {};
  const headings = queryAll('h1,h2,h3,h4,h5,h6,[role=heading],legend').filter(isVisible);
  for (const b of queryAll<HTMLButtonElement>('button[type=button],button[data-automation-id^="add" i]')) {
    const text = norm(b.innerText || b.getAttribute('aria-label') || '');
    if (!isVisible(b) || b.disabled || !/^\+? ?add( another| more| new)?( (work )?experience| employment| education| school| job| position)?( \d+)?$/.test(text)) continue;
    const heading = headings.findLast((h) => (h.tagName !== 'LEGEND' || h.parentElement!.contains(b)) && h.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const about = /experience|employment|education|school|job|position/.test(text) ? text : norm(heading ? textOf(heading) : '');
    if (/\beducation|school\b/.test(about)) out.education = b; // the last one, after any existing rows
    else if (/\b(work experience|work history|employment)\b/.test(about) || (/experience|job|position/.test(text))) out.work = b;
  }
  return out;
}

const rowsIn = (found: Found[], s: Section) => Math.max(...FIRST_FIELD[s].map((key) => found.filter((f) => ruleKeyOf(f.field) === key).length));

/** Adds empty rows until there is one for each job and school in the profile. Returns how many were added. */
export async function addRows(wanted: RowCounts): Promise<number> {
  let added = 0;
  for (const s of ['work', 'education'] as const) {
    for (let rows = rowsIn(scan(), s); rows < Math.min(wanted[s], MAX_ROWS); added++) {
      const button = findAdders()[s];
      if (!button) break;
      click(button);
      let now = rows;
      for (const end = Date.now() + 2_500; now <= rows && Date.now() < end;) { await new Promise((r) => setTimeout(r, 100)); now = rowsIn(scan(), s); }
      if (now <= rows) return added; // it did something else; leave it alone
      rows = now;
    }
  }
  return added;
}
