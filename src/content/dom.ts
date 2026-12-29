import { cleanLabel } from '../shared/text';

export const CONTROLS = 'input:not([type=hidden]),select,textarea,[role=combobox],[role=radio],[role=checkbox],[contenteditable=""],[contenteditable=true],button[aria-haspopup=listbox],button[aria-pressed]';

/** The document and every open shadow root inside it. Iframes run their own copy of this script. */
export function roots(root: Document | ShadowRoot = document): (Document | ShadowRoot)[] {
  const out = [root];
  for (const el of root.querySelectorAll('*')) if (el.shadowRoot && !el.hasAttribute('data-job-autofill')) out.push(...roots(el.shadowRoot));
  return out;
}
export const queryAll = <T extends Element = HTMLElement>(selector: string): T[] => roots().flatMap((r) => [...r.querySelectorAll<T>(selector)]);

/** Really visible to a person: rendered, not transparent, not a pixel, not parked off the page. */
export function isVisible(el: Element): boolean {
  if (!el.isConnected || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2 && r.right + scrollX > 0 && r.bottom + scrollY > 0;
}

const SKIP = 'button,select,option,script,style,textarea,[role=listbox],[role=alert],[role=log],[aria-hidden=true]';

function followsText(n: Node): boolean {
  let p = n.previousSibling;
  while (p instanceof Comment) p = p.previousSibling;
  return p instanceof Text;
}

/** Visible text inside `root`; with `before`, only the part that comes ahead of that element. */
export function textOf(root: Element, before?: Element): string {
  let out = '';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (n) => {
    if (n instanceof Element && n !== root && (n.matches(SKIP) || !n.checkVisibility())) return NodeFilter.FILTER_REJECT;
    return NodeFilter.FILTER_ACCEPT;
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (before && (n === before || before.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    // React splits text like "+91" into neighbouring nodes; only an element in between separates words.
    if (n instanceof Text) out += (followsText(n) ? '' : ' ') + n.data;
  }
  return cleanLabel(out);
}

const byIds = (el: Element, ids: string | null): string => {
  const root = el.getRootNode() as Document | ShadowRoot;
  return cleanLabel((ids ?? '').split(/\s+/).filter(Boolean).map((id) => root.getElementById(id)).map((n) => (n ? textOf(n) : '')).join(' '));
};

/** For fields with no usable label link: look outwards for a label, legend or text that belongs only to these controls. */
export function nearbyLabel(own: Element[]): string {
  const first = own[0]!;
  const isOther = (c: Element) => !own.some((o) => o === c || o.contains(c) || c.contains(o)) && isVisible(c);
  for (let box = first.parentElement, depth = 0; box && depth < 7 && !box.matches('form,body'); box = box.parentElement, depth++) {
    if (!own.every((o) => box!.contains(o))) continue;
    if ([...box.querySelectorAll(CONTROLS)].some(isOther)) return '';
    const named = [...box.querySelectorAll('legend,label')].find((l) => !own.some((o) => l.contains(o) || (l as HTMLLabelElement).control === o) && textOf(l));
    const text = named ? textOf(named) : textOf(box, first);
    if (text) return text.slice(0, 500);
  }
  return '';
}

export function labelOf(el: HTMLElement): string {
  const linked = byIds(el, el.getAttribute('aria-labelledby'));
  if (linked) return linked;
  const labels = 'labels' in el ? [...((el as HTMLInputElement).labels ?? [])] : [];
  const tick = el.matches('input[type=radio],input[type=checkbox]');
  const text = cleanLabel(labels.map((l) => (l.contains(el) && !tick ? textOf(l, el) : textOf(l))).join(' '));
  return text || cleanLabel(el.getAttribute('aria-label') ?? '') || nearbyLabel([el]) || cleanLabel(el.getAttribute('placeholder') ?? el.title);
}

/** The question a set of choices answers. */
export function groupLabel(own: HTMLElement[]): string {
  const group = own[0]!.closest('fieldset,[role=radiogroup],[role=group]');
  if (group && own.every((o) => group.contains(o))) {
    const legend = group.querySelector(':scope > legend');
    const text = (legend && textOf(legend)) || byIds(group, group.getAttribute('aria-labelledby')) || cleanLabel(group.getAttribute('aria-label') ?? '');
    if (text) return text;
  }
  return nearbyLabel(own);
}

/** Legend or label of the group around a single field, such as "Phone" around a country picker. */
export function enclosingGroup(el: Element): string {
  const group = el.closest('fieldset,[role=group]');
  const legend = group?.querySelector(':scope > legend');
  return group ? (legend ? cleanLabel(legend.textContent ?? '') : byIds(group, group.getAttribute('aria-labelledby'))) : '';
}

const STAR = /[*✱]\s*$|^\s*[*✱]|\(\s*required\s*\)/i;
const starred = (el: Element | null | undefined): boolean => !!el && (STAR.test((el.textContent ?? '').trim()) || [el, ...el.querySelectorAll('*')].some((x) => ['::before', '::after'].some((side) => /[*✱]/.test(getComputedStyle(x, side).content))));

/** Many forms mark a required question only with a star next to its label. */
export function hasStar(own: HTMLElement[]): boolean {
  const first = own[0]!;
  const root = first.getRootNode() as Document | ShadowRoot;
  const named = (el: Element | null) => (el?.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map((id) => root.getElementById(id));
  const single = own.length === 1;
  const group = first.closest('fieldset,[role=radiogroup],[role=group]');
  const groupIsOwn = !!group && !([...group.querySelectorAll(CONTROLS)].some((c) => !own.some((o) => o === c || o.contains(c) || c.contains(o)) && isVisible(c)));
  const linked = [...(single ? [...((first as HTMLInputElement).labels ?? []), ...named(first)] : []), ...(groupIsOwn ? [group.querySelector(':scope > legend'), ...named(group)] : [])].filter(Boolean);
  if (linked.length) {
    // A label wrapped around its box: judge only the text before the box.
    return linked.some((l) => (l!.contains(first) ? STAR.test(rawBefore(l!, first)) || [...l!.children].some((c) => !c.contains(first) && starred(c)) : starred(l)));
  }
  for (let box = first.parentElement, depth = 0; box && depth < 7 && !box.matches('form,body'); box = box.parentElement, depth++) {
    if (!own.every((o) => box!.contains(o))) continue;
    if ([...box.querySelectorAll(CONTROLS)].some((c) => !own.some((o) => o === c || o.contains(c) || c.contains(o)) && isVisible(c))) return false;
    const label = [...box.querySelectorAll('legend,label')].find((l) => !own.some((o) => l.contains(o) || (l as HTMLLabelElement).control === o) && textOf(l));
    if (label) return starred(label);
    const text = rawBefore(box, first).trim();
    if (text) return STAR.test(text);
  }
  return false;
}
function rawBefore(root: Element, end: Element): string {
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEndBefore(end);
  return range.toString();
}

export const commonAncestor = (els: HTMLElement[]): HTMLElement => {
  let box = els[0]!.parentElement ?? els[0]!;
  while (!els.every((e) => box.contains(e)) && box.parentElement) box = box.parentElement;
  return box;
};
