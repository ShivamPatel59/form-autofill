import type { Action } from '../shared/fields';
import { chooseLocation, chooseMany, chooseOption } from '../shared/options';
import { candidates } from '../shared/field-type';
import { isPlaceholder, norm } from '../shared/text';
import { isVisible, roots, textOf } from './dom';
import { comboBox, comboText, isDatePart, isPicked, searchPicker, locationResults, valueOf, type Found } from './scanner';

type Fill = Extract<Action, { do: 'fill' }>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(get: () => T | null | undefined | false, ms: number): Promise<T | null> {
  for (const end = Date.now() + ms; ; await sleep(50)) {
    const v = get();
    if (v) return v;
    if (Date.now() > end) return null;
  }
}

/** Last line of defence: whatever a page looks like, never click something that could submit or advance it. */
export function click(el: HTMLElement) {
  const button = el.closest<HTMLElement>('button,input[type=submit],input[type=image],a[href]');
  if (button && (button.matches('input,a[href]') || (button as HTMLButtonElement).type !== 'button' || /^(submit|apply|send|next|continue|save|finish|review)\b/i.test(button.innerText.trim()))) throw new Error('refused to click a submit-like control');
  const opts = { bubbles: true, cancelable: true, composed: true, button: 0 };
  el.dispatchEvent(new PointerEvent('pointerdown', opts));
  el.dispatchEvent(new MouseEvent('mousedown', opts));
  el.dispatchEvent(new PointerEvent('pointerup', opts));
  el.dispatchEvent(new MouseEvent('mouseup', opts));
  el.click();
}

/** Uses the browser's own setter, so React and similar frameworks notice the change. */
function setValue(el: HTMLElement, value: string) {
  if (el.isContentEditable) el.textContent = value;
  else {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value);
  }
  el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: value, inputType: 'insertText' }));
}
const changed = (el: HTMLElement) => el.dispatchEvent(new Event('change', { bubbles: true }));
function leave(el: HTMLElement) {
  if ((el.getRootNode() as Document).activeElement === el) el.blur(); // fires blur and focusout itself
  else { el.dispatchEvent(new FocusEvent('blur')); el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); }
}

/** Filling moves the cursor. Returning it at once means someone typing in another field loses no keystroke. */
export function giveBackFocus(typingIn: Element | null, filled: HTMLElement) {
  if (typingIn instanceof HTMLElement && typingIn !== filled && typingIn.matches('input,textarea,select,[contenteditable]') && document.activeElement !== typingIn) typingIn.focus({ preventScroll: true });
}

function typeText(el: HTMLElement, value: string) {
  const typingIn = document.activeElement;
  el.focus({ preventScroll: true });
  setValue(el, value);
  changed(el);
  leave(el);
  giveBackFocus(typingIn, el);
}

const optionText = (o: HTMLElement) => (o.innerText || o.getAttribute('aria-label') || '').trim();

function openOptions(el: HTMLElement, already: Set<Element>): HTMLElement[] {
  const own = locationResults(el);
  const picker = searchPicker(el);
  if (picker) {
    const popup = picker.id ? document.querySelector(`[data-associated-widget="${CSS.escape(picker.id)}"]`) : null;
    return [...(popup ?? document).querySelectorAll<HTMLElement>('[data-automation-id="promptOption"]')].filter((o) => isVisible(o) && !picker.contains(o));
  }
  if (own) return ([...own.children] as HTMLElement[]).filter(isVisible);
  const input = el.matches('input') ? el : (el.querySelector('input') ?? el);
  const id = input.getAttribute('aria-controls') || input.getAttribute('aria-owns') || el.getAttribute('aria-controls');
  const list = id ? (el.getRootNode() as Document).getElementById(id) : null;
  const options = list ? [...list.querySelectorAll<HTMLElement>('[role=option]')] : roots().flatMap((r) => [...r.querySelectorAll<HTMLElement>('[role=option]')]).filter((o) => !already.has(o));
  return options.filter((o) => isVisible(o) && o.getAttribute('aria-disabled') !== 'true');
}

async function pickFromCombobox(el: HTMLElement, a: Fill): Promise<boolean> {
  const input = (el.matches('input') ? el : el.querySelector('input')) as HTMLInputElement | null;
  const already = new Set(roots().flatMap((r) => [...r.querySelectorAll('[role=option]')]).filter(isVisible));
  const choose = (opts: HTMLElement[]) => {
    const texts = opts.map(optionText);
    return a.location ? chooseLocation(texts, a.location.city, a.location.wider) : chooseOption(texts, a.values);
  };
  const tryPick = async (ms: number): Promise<HTMLElement | null> => {
    // Lists load in stages, so keep looking until something matches or time runs out.
    return until(() => { const opts = openOptions(el, already); return opts[choose(opts)] ?? null; }, ms);
  };

  (input ?? el).focus({ preventScroll: true });
  const control = comboBox(el);
  // A full click: some react-select menus open on mouse-down, Greenhouse's only on click.
  if (!locationResults(el)) click(control);
  let option = await tryPick(a.location ? 100 : 400);
  const sawOptions = openOptions(el, already).length > 0;
  if (!option && input) {
    for (const query of a.location ? [a.location.city] : a.values) {
      setValue(input, query);
      // Lever searches on key press, other pickers on input or key release. Always a letter or digit, never Enter.
      for (const type of ['keydown', 'keyup']) input.dispatchEvent(new KeyboardEvent(type, { key: query.at(-1) ?? '', keyCode: query.toUpperCase().charCodeAt(query.length - 1), bubbles: true } as KeyboardEventInit));
      // Workday's picker searches on Enter. A scripted key press can't submit a form.
      if (searchPicker(el)) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true } as KeyboardEventInit));
      option = await tryPick(a.location || searchPicker(el) ? 3000 : sawOptions ? 500 : 1500);
      if (option) break;
    }
  }
  if (!option) {
    if (input) setValue(input, '');
    (input ?? el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    leave(input ?? el);
    throw new Error('no matching option'); // trying again won't change the list
  }
  const wanted = norm(optionText(option));
  click(option);
  const shown = await until(() => { const now = norm(comboText(el)); return now && (now.includes(wanted) || wanted.includes(now)); }, 1000);
  leave(input ?? el);
  return !!shown;
}

/** Asks the browser itself, on a loose copy of the box, whether type, pattern, minimum, maximum and step allow a value. */
function allows(el: HTMLElement, value: string): boolean {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return true;
  const copy = el.cloneNode() as HTMLInputElement;
  copy.value = value;
  return copy.value.replace(/\r/g, '') === value.replace(/\r/g, '') && copy.validity.valid;
}

/** Opens a menu to read its choices, then closes it. Empty if it only offers something after a search. */
export async function readChoices(f: Found): Promise<string[]> {
  const { el } = f;
  if (locationResults(el) || searchPicker(el)) return [];
  const typingIn = document.activeElement;
  const already = new Set(roots().flatMap((r) => [...r.querySelectorAll('[role=option]')]).filter(isVisible));
  const input = (el.matches('input') ? el : el.querySelector('input')) ?? el;
  try {
    (input as HTMLElement).focus({ preventScroll: true });
    click(comboBox(el));
    await until(() => openOptions(el, already).length, 400);
    const texts = openOptions(el, already).map(optionText).filter((t) => t && !isPlaceholder(t));
    if (texts.length) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await sleep(30);
      if (el.matches('button') && openOptions(el, already).length) click(el);
    }
    return texts.length <= 60 ? texts : [];
  } catch { return []; } finally { leave(input as HTMLElement); giveBackFocus(typingIn, el); }
}

/** Sets the box one below the wanted number, then presses the up arrow, which is what Workday listens to. */
async function stepTo(el: HTMLInputElement, values: string[]): Promise<boolean> {
  const n = Number(values.find((v) => /^\d+$/.test(v)));
  if (!n) return false;
  const typingIn = document.activeElement;
  el.focus({ preventScroll: true });
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(n - 1));
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38, bubbles: true, cancelable: true } as KeyboardEventInit));
  el.click();
  await sleep(50);
  if (Number(el.value) !== n) typeText(el, String(n));
  leave(el);
  giveBackFocus(typingIn, el);
  return !!(await until(() => Number(el.value) === n, 500));
}

function pickOne(f: Found, index: number): boolean {
  const target = f.choices[index];
  if (!target) return false;
  if (!isPicked(target)) click(target);
  return true;
}

/** Fills one field and confirms the page kept the value, retrying once. */
export async function fill(f: Found, a: Fill): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (await attemptFill(f, a)) return true;
    } catch { return false; }
  }
  return false;
}

async function attemptFill(f: Found, a: Fill): Promise<boolean> {
  const { el, field } = f;
  switch (field.kind) {
    case 'text': case 'textarea': case 'richtext': {
      if (isDatePart(el)) return stepTo(el as HTMLInputElement, a.values);
      const value = a.values.flatMap((v) => candidates(v, field)).find((v) => allows(el, v));
      if (!value) throw new Error('no value of the right type');
      const complained = () => el.getAttribute('aria-invalid') === 'true';
      const before = complained();
      typeText(el, value);
      await sleep(30);
      if (!before && complained() && !(await until(() => !complained(), 300))) return false; // the site's own check refuses it
      const now = valueOf(f);
      // Phone and similar boxes reformat what is typed; the same characters still count as kept.
      return norm(now) === norm(value) || (now !== '' && norm(now).replaceAll(' ', '') === norm(value).replaceAll(' ', ''));
    }
    case 'select': {
      const select = el as HTMLSelectElement;
      const i = chooseOption(field.options, a.values);
      if (i < 0) return false;
      el.focus({ preventScroll: true });
      setValue(el, select.options[i]!.value);
      changed(el);
      leave(el);
      await sleep(30);
      return select.selectedIndex === i;
    }
    case 'checkbox': return pickOne(f, 0) && !!(await until(() => isPicked(f.choices[0]!), 500));
    case 'radio': case 'buttons': {
      const i = chooseOption(field.options, a.values);
      if (i < 0 || !pickOne(f, i)) return false;
      return !!(await until(() => isPicked(f.choices[i]!), 500));
    }
    case 'checkgroup': {
      const hits = chooseMany(field.options, a.values);
      hits.forEach((i) => pickOne(f, i));
      return hits.length > 0 && !!(await until(() => hits.every((i) => isPicked(f.choices[i]!)), 500));
    }
    case 'multiselect': {
      const hits = chooseMany(field.options, a.values);
      const { options } = el as HTMLSelectElement;
      hits.forEach((i) => { options[i]!.selected = true; });
      el.dispatchEvent(new Event('input', { bubbles: true }));
      changed(el);
      await sleep(30);
      return hits.length > 0 && hits.every((i) => options[i]!.selected);
    }
    case 'combobox': return pickFromCombobox(el, a);
    default: return false;
  }
}

const accepts = (input: HTMLInputElement, file: File) => {
  const allowed = input.accept.toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  return !allowed.length || allowed.some((x) => (x.startsWith('.') ? file.name.toLowerCase().endsWith(x) : x === '*/*' || x === file.type || (x.endsWith('/*') && file.type.startsWith(x.slice(0, -1)))));
};
const uploading = (area: HTMLElement) => /\b(analy[sz]ing|uploading|parsing|processing)\b/i.test(textOf(area)) || [...area.querySelectorAll('[role=progressbar],progress')].some(isVisible);
/** Where a file's name should show up, and how often its start was there already, such as from my resume next to it. */
const uploadArea = new WeakMap<Element, { area: HTMLElement; before: number }>();
// Long names are often shortened on screen, so the start is enough.
const mentions = (area: HTMLElement, name: string) => (area.textContent ?? '').split(name.replace(/\.\w+$/, '').slice(0, 12)).length - 1;

/** Sites often empty or remove the input once they have the file, and show its name instead. */
export const isAttached = (f: Found, name: string): boolean => {
  const { area, before = 0 } = uploadArea.get(f.el) ?? {};
  if (f.el.isConnected && (f.el as HTMLInputElement).files?.[0]?.name === name) return true;
  return !!area?.isConnected && !uploading(area) && mentions(area, name) > before;
};

/** Attaches the file and gives the site time to read it, since many then fill other fields from it. */
export async function attach(f: Found, file: File, everyField: Found[]): Promise<boolean> {
  const input = f.el as HTMLInputElement;
  if (!accepts(input, file)) return false;
  const area = f.box.closest<HTMLElement>('[data-automation-id^="formField-"]') ?? f.box.parentElement ?? f.box;
  uploadArea.set(input, { area, before: mentions(area, file.name) });
  const data = new DataTransfer();
  data.items.add(file);
  input.files = data.files;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  changed(input);
  const state = () => everyField.filter((x) => x.el.isConnected).map(valueOf).join('\n') + area.textContent;
  let last = state();
  let quietSince = Date.now();
  for (const end = Date.now() + 15_000; Date.now() < end && Date.now() - quietSince < 1000; await sleep(100)) {
    const now = state();
    if (now !== last || uploading(area)) { last = now; quietSince = Date.now(); }
  }
  if (!f.box.isConnected) f.box = area;
  return isAttached(f, file.name);
}

/** Puts back what was there before. Returns false if the page wouldn't allow it. */
export async function restore(f: Found, before: string): Promise<boolean> {
  const { el, field, choices } = f;
  if (field.kind === 'file') {
    const name = (el as HTMLInputElement).files?.[0]?.name;
    if (!el.isConnected) return false;
    (el as HTMLInputElement).files = new DataTransfer().files;
    changed(el);
    await sleep(100);
    return !name ? false : !isAttached(f, name);
  }
  try {
    if (field.kind === 'multiselect') {
      const kept = before.split(', ');
      for (const o of (el as HTMLSelectElement).options) o.selected = kept.includes(o.text.trim());
      changed(el);
    } else if (field.kind === 'select') {
      const select = el as HTMLSelectElement;
      const i = before ? field.options.indexOf(before) : Math.max(0, [...select.options].findIndex((o) => !o.value));
      select.selectedIndex = i;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      changed(el);
    } else if (field.kind === 'radio' || field.kind === 'buttons' || field.kind === 'checkgroup' || field.kind === 'checkbox') {
      const i = field.options.indexOf(before);
      if (i >= 0) pickOne(f, i);
      else for (const c of choices.filter(isPicked)) {
        if (c instanceof HTMLInputElement) { c.checked = false; changed(c); } else click(c);
      }
    } else if (field.kind === 'combobox') {
      if (!before && el.matches('button')) {
        // The list usually starts with "Select One", which empties it again.
        const already = new Set<Element>();
        click(el);
        const blank = await until(() => openOptions(el, already).find((o) => isPlaceholder(optionText(o))), 800);
        if (blank) click(blank);
        else click(el);
      } else if (before) await pickFromCombobox(el, { id: field.id, do: 'fill', values: [before], source: 'profile' });
      else {
        const input = (el.matches('input') ? el : el.querySelector('input')) as HTMLInputElement | null;
        const clear = comboBox(el).querySelector<HTMLElement>('[class*="clear-indicator" i],[class*="clearIndicator" i]');
        if (clear) click(clear);
        else if (input?.value) typeText(input, '');
        else input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', keyCode: 8, bubbles: true } as KeyboardEventInit));
        if (input) leave(input);
      }
    } else typeText(el, before);
  } catch { return false; }
  return !!(await until(() => valueOf(f) === before, 500));
}
