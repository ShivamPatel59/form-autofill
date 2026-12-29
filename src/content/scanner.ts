import type { Field, Kind } from '../shared/fields';
import { isAutofillTool, isHoneypotLabel, isNeverField } from '../shared/policy';
import { isPlaceholder } from '../shared/text';
import { commonAncestor, enclosingGroup, groupLabel, hasStar, isVisible, labelOf, queryAll, textOf } from './dom';

export interface Found {
  field: Field;
  el: HTMLElement;
  /** Radios, checkboxes or buttons of a group, in the same order as field.options. */
  choices: HTMLElement[];
  /** What the outline is drawn around. */
  box: HTMLElement;
}

const TEXT_TYPES = new Set(['text', 'email', 'tel', 'url', 'number', 'date', 'month', '']);
const ids = new WeakMap<Element, string>();
let nextId = 0;
const idOf = (el: Element) => ids.get(el) ?? (ids.set(el, `f${++nextId}`), ids.get(el)!);

/** Decoys have no visible counterpart. Styled uploads and tick boxes hide the real input but show a label or button. */
function isRealField(el: HTMLElement): boolean {
  if (el.closest('[aria-hidden=true],[inert]')) return false;
  const type = el instanceof HTMLInputElement ? el.type : '';
  if (type === 'file') return [el, ...((el as HTMLInputElement).labels ?? []), el.parentElement, el.parentElement?.parentElement].some((x) => x && isVisible(x));
  if (type === 'radio' || type === 'checkbox') return isVisible(el) || [...((el as HTMLInputElement).labels ?? [])].some(isVisible);
  // react-select makes its input transparent once something is chosen, so judge the box around it.
  return el.tabIndex !== -1 && isVisible(comboBox(el));
}

/** Workday's search picker: a text box whose choices open in a pop-up elsewhere on the page. */
export const searchPicker = (el: HTMLElement): HTMLElement | null => el.closest<HTMLElement>('[data-automation-id="multiSelectContainer"]');
/** One box of Workday's split date. It takes arrow keys, not typed text. */
export const isDatePart = (el: Element): boolean => el.matches('[data-automation-id="dateInputWrapper"] input,input[role=spinbutton][aria-label]') && /^(month|day|year)$/i.test(el.getAttribute('aria-label') ?? '');
function datePartLabel(el: HTMLElement): string {
  const field = el.closest('[data-automation-id^="formField-"],fieldset');
  const outer = field?.querySelector('legend,label');
  return `${outer ? textOf(outer) : ''} ${el.getAttribute('aria-label')}`.trim();
}

export const comboText = (el: HTMLElement): string => {
  const control = comboBox(el);
  const picker = searchPicker(el);
  if (picker) return textOf(picker.querySelector('[data-automation-id="selectedItemList"] li') ?? document.createElement('i'));
  const picked = control.querySelector('[class*="single-value" i],[class*="singleValue" i],[class*="multi-value" i],[class*="multiValue" i]');
  if (picked) return textOf(picked);
  if (el instanceof HTMLInputElement) return el.value;
  const inner = el.querySelector('input');
  const text = inner?.value || (el.innerText ?? '').trim();
  return isPlaceholder(text) ? '' : text;
};
export const comboBox = (el: HTMLElement): HTMLElement => searchPicker(el) ?? el.closest<HTMLElement>('[class*="select__control" i],[class*="-control"]') ?? el;

export const isPicked = (c: HTMLElement): boolean =>
  c instanceof HTMLInputElement ? c.checked : c.getAttribute('aria-checked') === 'true' || c.getAttribute('aria-pressed') === 'true';

/** Current value in a form that can be compared; '' means empty. */
export function valueOf(f: Pick<Found, 'field' | 'el' | 'choices'>): string {
  const { el } = f;
  switch (f.field.kind) {
    case 'select': case 'multiselect':
      return [...(el as HTMLSelectElement).selectedOptions].filter((o) => o.value && !isPlaceholder(o.text)).map((o) => o.text.trim()).join(', ');
    case 'radio': case 'buttons': case 'checkgroup': case 'checkbox':
      return f.choices.map((c, i) => (isPicked(c) ? f.field.options[i] || 'on' : '')).filter(Boolean).join(', ');
    case 'combobox': return comboText(el);
    case 'file': return [...((el as HTMLInputElement).files ?? [])].map((x) => x.name).join(', ');
    case 'richtext': return el.innerText.trim();
    default: return (el as HTMLInputElement).value;
  }
}

export function scan(): Found[] {
  const headings = queryAll('h1,h2,h3,h4,h5,h6,[role=heading]').filter(isVisible);
  const sectionOf = (el: Element) => {
    let best = '';
    for (const h of headings) if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) best = textOf(h);
    return best.slice(0, 120);
  };
  const found: Found[] = [];
  const done = new Set<Element>();
  const add = (kind: Kind, el: HTMLElement, label: string, extra: { choices?: HTMLElement[]; options?: string[]; box?: HTMLElement } = {}) => {
    const input = el as HTMLInputElement;
    const autocomplete = (el.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).pop()!;
    const inputType = el instanceof HTMLInputElement ? el.type : '';
    if (isNeverField(label, inputType, autocomplete) || isHoneypotLabel(label)) return;
    const own = extra.choices ?? [el];
    found.push({
      el, choices: own, box: extra.box ?? el,
      field: {
        id: idOf(el), kind, label: label.slice(0, 1000), options: extra.options ?? [],
        required: own.some((o) => (o as HTMLInputElement).required || o.getAttribute('aria-required') === 'true')
          || own[0]!.closest('[role=group],[role=radiogroup]')?.getAttribute('aria-required') === 'true' || hasStar(own),
        ...(input.maxLength > 0 && { maxlength: input.maxLength }), ...(input.minLength > 0 && { minlength: input.minLength }), ...(el.inputMode && { inputMode: el.inputMode }),
        section: sectionOf(el), group: enclosingGroup(el), inputType, autocomplete, placeholder: input.placeholder ?? '',
      },
    });
  };

  // Yes/No style button groups (Ashby). Only toggle buttons that can't submit a form qualify.
  for (const group of queryAll('[role=group],[role=radiogroup]')) {
    const buttons = [...group.querySelectorAll<HTMLElement>('button[type=button][aria-pressed],[role=radio]:not(input)')].filter(isVisible);
    if (buttons.length < 2 || buttons.some((b) => done.has(b))) continue;
    buttons.forEach((b) => done.add(b));
    group.querySelectorAll('input').forEach((i) => done.add(i)); // the hidden input behind the buttons
    add('buttons', buttons[0]!, groupLabel(buttons), { choices: buttons, options: buttons.map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim()), box: group });
  }

  for (const el of queryAll('input:not([type=hidden]),select,textarea,[role=combobox],button[aria-haspopup=listbox],[contenteditable=""],[contenteditable=true]')) {
    if (done.has(el) || !isRealField(el) || el.closest('[role=search],nav,footer')) continue;
    if ((el as HTMLInputElement).disabled || ((el as HTMLInputElement).readOnly && !el.matches('[role=combobox],[aria-haspopup]'))) continue;
    done.add(el);
    const type = el instanceof HTMLInputElement ? el.type : '';

    if (type === 'radio' || type === 'checkbox') {
      const { name, form } = el as HTMLInputElement;
      const peers = name ? queryAll<HTMLInputElement>(`input[type=${type}]`).filter((p) => p.name === name && p.form === form && isRealField(p)) : [el as HTMLInputElement];
      peers.forEach((p) => done.add(p));
      const options = peers.map(labelOf);
      if (peers.length === 1 && type === 'checkbox') add('checkbox', el, options[0]!, { choices: peers, options, box: (peers[0]!.labels?.[0] as HTMLElement) ?? el });
      else add(type === 'radio' ? 'radio' : 'checkgroup', el, groupLabel(peers), { choices: peers, options, box: commonAncestor(peers) });
    } else if (type === 'file') {
      const label = enclosingGroup(el) || labelOf(el);
      if (!isAutofillTool(label)) add('file', el, label, { box: uploadBox(el) }); // "autofill from resume" is a tool, not a question
    } else if (el instanceof HTMLSelectElement) {
      add(el.multiple ? 'multiselect' : 'select', el, labelOf(el), { options: [...el.options].map((o) => o.text.trim()) });
    } else if (el.matches('[role=combobox],[aria-haspopup=listbox],[aria-autocomplete=list]') || locationResults(el) || searchPicker(el)) {
      el.querySelectorAll('input').forEach((i) => done.add(i));
      add('combobox', el, labelOf(el), { box: comboBox(el) });
    } else if (el instanceof HTMLTextAreaElement) add('textarea', el, labelOf(el));
    else if (el.isContentEditable) add('richtext', el, labelOf(el));
    else if (TEXT_TYPES.has(type)) add('text', el, isDatePart(el) ? datePartLabel(el) : labelOf(el));
  }
  return found.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

function uploadBox(el: HTMLElement): HTMLElement {
  const group = el.closest<HTMLElement>('[role=group]');
  if (group || isVisible(el)) return group ?? el;
  let box = el.parentElement!;
  while (!isVisible(box) && box.parentElement) box = box.parentElement;
  return box;
}

/** Lever's location box is a plain input with its suggestion list next to it. */
export const locationResults = (el: HTMLElement): HTMLElement | null =>
  el.matches('input.location-input') ? (el.parentElement?.querySelector<HTMLElement>('.dropdown-results') ?? null) : null;

/** Something a person has to deal with before (or instead of) filling. */
export function findWall(): string | null {
  if (queryAll('input[type=password]').some(isVisible)) return 'This page asks you to sign in or create an account. Do that yourself first.';
  if (queryAll('input[autocomplete=one-time-code]').some(isVisible)) return 'This page asks for a verification code. Enter it yourself first.';
  const captcha = queryAll<HTMLIFrameElement>('iframe[src*="recaptcha/"],iframe[src*="hcaptcha.com"],iframe[src*="challenges.cloudflare.com"],iframe[src*="arkoselabs.com"]')
    .some((f) => !/size=invisible/.test(f.src) && isVisible(f) && f.getBoundingClientRect().width > 150);
  return captcha ? 'This page has a CAPTCHA. Only you can complete it.' : null;
}
