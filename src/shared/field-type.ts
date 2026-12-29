import { formatDate } from './dates';
import type { Field } from './fields';
import { norm } from './text';

const DATE_SHAPE = /^(dd|mm|yyyy)([-/.\s]*(dd|mm|yyyy)){0,2}$/;
const PHONE = /\b(phone|mobile|cell|telephone|whatsapp)\b/;

export type DataType = 'date' | 'number' | 'email' | 'url' | 'phone' | 'text';
/** What a box expects, from its type, the keyboard it asks for, its placeholder and its label. */
export function dataType(f: Field): DataType {
  if (f.inputType === 'date' || f.inputType === 'month' || DATE_SHAPE.test(f.placeholder.trim().toLowerCase())) return 'date';
  if (f.inputType === 'email' || f.inputMode === 'email') return 'email';
  if (f.inputType === 'url' || f.inputMode === 'url') return 'url';
  if (f.inputType === 'tel' || PHONE.test(norm(f.label))) return 'phone';
  if (f.inputType === 'number' || f.inputMode === 'numeric' || f.inputMode === 'decimal') return 'number';
  return 'text';
}

function dates(value: string, f: Field): string[] {
  const shape = f.inputType === 'date' ? 'yyyy-mm-dd' : f.inputType === 'month' ? 'yyyy-mm' : f.placeholder.trim().toLowerCase();
  if (new RegExp(`^${shape.replace(/[.]/g, '\\.').replace(/[dmy]/g, '\\d')}$`).test(value)) return [value];
  const formatted = formatDate(value, f.inputType, f.placeholder);
  return formatted ? [formatted] : [];
}

/** "24,00,000" and "3+ years" as plain numbers. A unit counts only if the question uses the same one. */
function numbers(value: string, f: Field): string[] {
  const m = value.match(/^(\d[\d, ]*(?:\.\d+)?)\s*\+?\s*(year|yr|month|week|day)?s?$/i);
  if (!m) return [];
  const unit = m[2]?.toLowerCase().replace('yr', 'year');
  if (unit && !new RegExp(`\\b${unit}s?\\b`).test(norm(f.label))) return [];
  const n = m[1]!.replace(/[, ]/g, '');
  // Boxes that take whole numbers only: 2.5 years is 2 full years, never 3.
  return n.includes('.') && /\byears?\b/.test(norm(f.label)) ? [n, n.split('.')[0]!] : [n];
}

function phones(value: string): string[] {
  if (!/^\+?[\d\s().-]{5,}$/.test(value)) return [];
  const digits = value.replace(/\D/g, '');
  const local = value.match(/^\+\d{1,3}\s+(.+)$/)?.[1]?.replace(/\D/g, ''); // without the country code
  return [value, value.startsWith('+') ? `+${digits}` : digits, digits, ...(local ? [local] : [])];
}

/** Ways to write a value that suit this box, best first. None means the value is the wrong kind of data for it. */
export function candidates(raw: string, f: Field): string[] {
  const value = raw.trim();
  const type = dataType(f);
  const list = !value ? []
    : type === 'date' ? dates(value, f)
    : type === 'number' ? numbers(value, f)
    : type === 'phone' && (f.inputType === 'tel' || /^\+?[\d\s().-]+$/.test(value)) ? phones(value)
    : type === 'email' ? (/^\S+@\S+\.\S+$/.test(value) ? [value] : [])
    : type === 'url' ? (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+([/?#]\S*)?$/i.test(value) ? [/^https?:/i.test(value) ? value : `https://${value}`] : [])
    : [value];
  return [...new Set(list)].filter((v) => v.length <= (f.maxlength ?? Infinity) && v.length >= (f.minlength ?? 0));
}
