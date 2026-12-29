import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { letterFileName, letterPdf, printable } from '../../src/shared/letter-pdf';
import { wholeLetter } from '../../src/shared/letter';
import { isCoverLetterLabel } from '../../src/shared/policy';

async function readBack(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const items: { str: string; right: number; bottom: number }[] = [];
  for (let n = 1; n <= doc.numPages; n++) for (const i of (await (await doc.getPage(n)).getTextContent()).items) if ('str' in i && i.str) items.push({ str: i.str, right: i.transform[4] + i.width, bottom: i.transform[5] });
  return { pages: doc.numPages, items, text: items.map((i) => i.str).join(' ') };
}

describe('the letter PDF', () => {
  it('can be read back by a PDF reader, with accents and punctuation', async () => {
    const pdf = letterPdf({ name: 'Zoë (Alex) Rivera', contact: 'a@b.example  |  +91 98765 43210', body: 'Dear team,\n\nI’ve built “invoice” APIs – 40% faster \\ cheaper… for €5.\n\nSincerely,\nZoë' });
    const { text, pages } = await readBack(pdf.bytes);
    expect(pages).toBe(1);
    for (const s of ['Zoë (Alex) Rivera', 'a@b.example', 'I’ve built “invoice” APIs – 40% faster \\ cheaper… for €5.', 'Sincerely,']) expect(text).toContain(s);
  });
  it('wraps inside the margins and runs on to more pages without losing words', async () => {
    const body = Array.from({ length: 1200 }, (_, i) => `Word${i}`).join(' ') + `\n\n${'x'.repeat(300)}`;
    const pdf = letterPdf({ name: 'A', contact: '', body });
    const { items, pages, text } = await readBack(pdf.bytes);
    expect(pages).toBe(pdf.pages);
    expect(pages).toBeGreaterThan(1);
    expect(text.match(/Word\d+/g)).toHaveLength(1200);
    expect(items.every((i) => i.right <= 595 - 63 && i.bottom >= 63)).toBe(true);
    expect(text.match(/x/g)).toHaveLength(300);
  });
  it('swaps or reports characters the font lacks', () => {
    expect(printable('₹5 Łukasz Nguyễn 5‑day')).toEqual({ text: 'Rs. 5 Lukasz Nguyen 5-day', missing: [] });
    expect(printable('Hi 😀 शि').missing).toContain('😀');
  });
});

it('names the file after me first, without unsafe characters', () => {
  expect(letterFileName('Alex Rivera', 'Globex/../ "Inc."')).toBe('Alex Rivera - Cover Letter - Globex Inc.pdf');
  expect(letterFileName('Alex Rivera', '')).toBe('Alex Rivera - Cover Letter.pdf');
});
it('adds the greeting and signature', () => expect(wholeLetter('One.\nTwo.', 'Alex Rivera', 'Globex')).toBe('Dear Globex hiring team,\n\nOne.\n\nTwo.\n\nSincerely,\nAlex Rivera'));
it('knows cover letter uploads, not combined ones', () => {
  for (const l of ['Cover Letter', 'Cover letter (optional)', 'Upload your covering letter', 'Motivation letter']) expect(isCoverLetterLabel(l), l).toBe(true);
  for (const l of ['Resume', 'Resume and cover letter', 'Letter of recommendation', 'Cover']) expect(isCoverLetterLabel(l), l).toBe(false);
});
