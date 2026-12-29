// A plain one-font PDF, written by hand so no font files or libraries are needed. Text stays selectable, so sites can read it.

/** Helvetica's widths for characters 32 to 126, in thousandths of the font size. */
const WIDTHS = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
/** Windows-1252 characters outside Latin-1, with their byte and width. */
const EXTRA: Record<string, [number, number]> = { '€': [128, 556], '‚': [130, 222], '„': [132, 333], '…': [133, 1000], 'Š': [138, 667], 'Œ': [140, 1000], 'Ž': [142, 611], '‘': [145, 222], '’': [146, 222], '“': [147, 333], '”': [148, 333], '•': [149, 350], '–': [150, 556], '—': [151, 1000], '™': [153, 1000], 'š': [154, 500], 'œ': [156, 944], 'ž': [158, 500], 'Ÿ': [159, 667] };
const REPLACE: Record<string, string> = { '\t': '    ', '\u00a0': ' ', '\u2009': ' ', '\u202f': ' ', '₹': 'Rs. ', '‑': '-', '−': '-', '→': '->', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ı': 'i' };

const byteOf = (c: string): number | undefined => {
  const n = c.codePointAt(0)!;
  return EXTRA[c]?.[0] ?? ((n >= 32 && n <= 126) || (n >= 160 && n <= 255) ? n : undefined);
};
const widthOf = (c: string): number => {
  if (EXTRA[c]) return EXTRA[c][1];
  const base = c.normalize('NFD').charCodeAt(0); // é is as wide as e
  return WIDTHS[base - 32] ?? 600;
};
const measure = (s: string, size: number) => [...s].reduce((n, c) => n + widthOf(c), 0) * size / 1000;

/** Swaps in characters the font has. What can't be shown is listed, so nothing goes missing silently. */
export function printable(text: string): { text: string; missing: string[] } {
  const missing = new Set<string>();
  const out = [...text.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u200b-\u200f\u2060\ufeff\ufe0f]/g, '')].map((c) => {
    const swapped = REPLACE[c] ?? c;
    if (swapped === '\n' || [...swapped].every((x) => byteOf(x) !== undefined)) return swapped;
    const plain = c.normalize('NFD').replace(/\p{M}/gu, '');
    if (plain && [...plain].every((x) => byteOf(x) !== undefined)) return plain;
    missing.add(c);
    return '';
  }).join('');
  return { text: out, missing: [...missing] };
}

function wrap(text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (let word of text.split(' ')) {
    if (measure(line ? `${line} ${word}` : word, size) <= width) { line = line ? `${line} ${word}` : word; continue; }
    if (line) lines.push(line);
    while (measure(word, size) > width) { // longer than a whole line, such as a link
      let n = word.length - 1;
      while (n > 1 && measure(word.slice(0, n), size) > width) n--;
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    line = word;
  }
  return [...lines, line];
}

export interface Letter { name: string; contact: string; body: string }
const PAGE = { width: 595, height: 842, margin: 64 }; // A4
const SIZE = 11, LEADING = 15.5;

/** Returns the file and its number of pages. Characters without a glyph must be dealt with first; see `printable`. */
export function letterPdf(letter: Letter): { bytes: Uint8Array; pages: number } {
  const width = PAGE.width - 2 * PAGE.margin;
  const lines: { text: string; font: 1 | 2; size: number; leading: number }[] = [];
  const add = (text: string, font: 1 | 2, size: number, leading: number) => { for (const t of wrap(printable(text).text.trim(), size, width)) lines.push({ text: t, font, size, leading }); };
  if (letter.name) add(letter.name, 2, 16, 20);
  if (letter.contact) add(letter.contact, 1, 9.5, 14);
  if (lines.length) lines.push({ text: '', font: 1, size: SIZE, leading: LEADING });
  for (const paragraph of printable(letter.body).text.trim().split('\n')) add(paragraph, 1, SIZE, LEADING);

  const pages: string[] = [''];
  let y = PAGE.height - PAGE.margin;
  for (const l of lines) {
    if (y - l.leading < PAGE.margin) { pages.push(''); y = PAGE.height - PAGE.margin; }
    y -= l.leading;
    const hex = [...l.text].map((c) => byteOf(c)!.toString(16).padStart(2, '0')).join('');
    if (hex) pages[pages.length - 1] += `BT /F${l.font} ${l.size} Tf ${PAGE.margin} ${y.toFixed(2)} Td <${hex}> Tj ET\n`;
  }

  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
    font('Helvetica'), font('Helvetica-Bold'),
    ...pages.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    ]),
  ];
  let file = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = file.length; file += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { bytes: new TextEncoder().encode(file), pages: pages.length }; // everything above is plain ASCII
}

/** My name comes first, so a site that shortens it on screen doesn't show just "Cover Letter". */
export const letterFileName = (name: string, company: string): string =>
  `${[name, 'Cover Letter', company].map((s) => s.replace(/[^\p{L}\p{N} &-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean).join(' - ')}.pdf`;
