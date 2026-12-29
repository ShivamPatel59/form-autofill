import type { Summary } from '../shared/fill-messages';

export type Color = 'green' | 'blue' | 'orange';
interface Mark { target: HTMLElement; color: Color; node: HTMLElement }

const CSS = `
:host { all: initial; }
.mark { position: fixed; pointer-events: none; border: 2px solid; border-radius: 6px; box-sizing: border-box; }
.green { border-color: #1a8f4c; } .blue { border-color: #2467d6; } .orange { border-color: #d97706; }
.mark.ai { border-style: dashed; }
.flash { animation: flash .5s 3 alternate; } @keyframes flash { to { box-shadow: 0 0 0 6px #d9770666; } }
.panel { position: fixed; right: 16px; bottom: 16px; width: 270px; pointer-events: auto; background: #fff; color: #1b1f26;
  border: 1px solid #c9ced6; border-radius: 12px; box-shadow: 0 8px 28px #0003; padding: 14px; font: 13px/1.45 system-ui, sans-serif; }
.head { display: flex; justify-content: space-between; align-items: center; font-weight: 600; font-size: 14px; }
.row { display: flex; gap: 8px; align-items: center; margin-top: 6px; }
.dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
.dot.green { background: #1a8f4c; } .dot.blue { background: #2467d6; } .dot.orange { background: #d97706; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
button { font: inherit; color: inherit; padding: 6px 10px; border: 1px solid #c9ced6; border-radius: 7px; background: #fff; cursor: pointer; }
button:hover { border-color: #2467d6; } button:focus-visible { outline: 2px solid #2467d6; outline-offset: 1px; }
.close { border: 0; padding: 2px 6px; } .note { margin: 10px 0 0; } .muted { color: #5b6472; }
@media (prefers-color-scheme: dark) { .panel, button { background: #1e2126; color: #e8eaee; border-color: #444a55; } .muted { color: #a0a8b5; } }
@media (prefers-reduced-motion: reduce) { .flash { animation: none; box-shadow: 0 0 0 6px #d9770666; } }
`;

export class Overlay {
  private host = document.createElement('div');
  private root = this.host.attachShadow({ mode: 'open' });
  private marks = new Map<string, Mark>();
  private panel: HTMLElement | null = null;
  private timer = 0;

  constructor(private onPanel: (action: 'next' | 'undo' | 'fill-anyway' | 'letter') => void) {
    this.host.setAttribute('data-job-autofill', '');
    this.host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    const style = document.createElement('style');
    style.textContent = CSS;
    this.root.append(style);
  }

  private attach() { if (!this.host.isConnected) document.documentElement.append(this.host); }

  mark(id: string, target: HTMLElement, color: Color, byAi = false) {
    this.attach();
    const node = this.marks.get(id)?.node ?? document.createElement('div');
    node.className = `mark ${color}${byAi ? ' ai' : ''}`;
    node.dataset.color = color;
    this.root.append(node);
    this.marks.set(id, { target, color, node });
    if (!this.timer) {
      this.timer = window.setInterval(this.place, 250);
      addEventListener('scroll', this.place, { capture: true, passive: true });
      addEventListener('resize', this.place, { passive: true });
    }
    this.place();
  }

  private place = () => {
    for (const { target, node } of this.marks.values()) {
      const r = target.getBoundingClientRect();
      const shown = target.isConnected && r.width > 0 && r.height > 0;
      node.style.display = shown ? 'block' : 'none';
      if (shown) Object.assign(node.style, { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` });
    }
  };

  unmark(id: string) { this.marks.get(id)?.node.remove(); this.marks.delete(id); }

  clearMarks() {
    for (const id of [...this.marks.keys()]) this.unmark(id);
    clearInterval(this.timer);
    this.timer = 0;
    removeEventListener('scroll', this.place, { capture: true });
    removeEventListener('resize', this.place);
  }

  flash(id: string) {
    const node = this.marks.get(id)?.node;
    if (!node) return;
    node.classList.remove('flash');
    void node.offsetWidth; // restart the animation
    node.classList.add('flash');
  }

  showPanel(s: Summary) {
    this.attach();
    this.panel?.remove();
    const panel = (this.panel = document.createElement('div'));
    panel.className = 'panel';
    panel.setAttribute('role', 'status');
    const el = (tag: string, cls: string, text = '') => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
    const button = (text: string, run: () => void, cls = '') => {
      const b = el('button', cls, text) as HTMLButtonElement;
      b.type = 'button';
      b.addEventListener('click', (e) => { if (e.isTrusted) run(); }); // the page itself can't press these
      return b;
    };
    const head = el('div', 'head', 'Job Autofill');
    const close = button('✕', () => { this.panel?.remove(); this.panel = null; }, 'close');
    close.setAttribute('aria-label', 'Close');
    head.append(close);
    panel.append(head);
    const line = (color: Color, text: string) => { const r = el('div', 'row'); r.append(el('span', `dot ${color}`), el('span', '', text)); panel.append(r); };
    const actions = el('div', 'actions');
    const total = s.green + s.blue + s.orange + s.kept;

    if (s.undone) {
      panel.append(el('p', 'note', s.notUndone ? `Undone, except ${s.notUndone} field${s.notUndone === 1 ? '' : 's'} this page wouldn't let me reset. Check ${s.notUndone === 1 ? 'it' : 'them'} yourself.` : 'Undone. Your previous values are back.'));
      if (s.note) panel.append(el('p', 'note', s.note));
    } else if (s.busy) {
      panel.append(el('p', 'note', 'Filling…'));
    } else if (s.wall && !total) {
      panel.append(el('p', 'note', s.wall));
      actions.append(button('Fill the other fields', () => this.onPanel('fill-anyway')));
    } else if (!total) {
      panel.append(el('p', 'note', 'No fields to fill on this page.'));
    } else {
      line('green', `${s.green} filled from your profile and past answers`);
      if (s.matched) panel.append(el('p', 'note muted', `${s.matched} of these ${s.matched === 1 ? 'was' : 'were'} matched by AI (dashed outline). Check ${s.matched === 1 ? 'it' : 'them'}.`));
      if (s.blue) line('blue', `${s.blue} answered by AI, please check`);
      line('orange', `${s.orange} need${s.orange === 1 ? 's' : ''} you${s.orangeRequired ? ` (${s.orangeRequired} required)` : ''}`);
      if (s.kept) panel.append(el('p', 'note muted', `${s.kept} already had a value and ${s.kept === 1 ? 'was' : 'were'} left alone.`));
      if (s.wall) panel.append(el('p', 'note', s.wall));
      if (s.orange) actions.append(button('Next field that needs you', () => this.onPanel('next')));
      if (s.letter) actions.append(button('Draft a cover letter', () => this.onPanel('letter')));
      if (s.green + s.blue) actions.append(button('Undo fill', () => this.onPanel('undo')));
      if (s.note) panel.append(el('p', 'note muted', s.note));
      panel.append(el('p', 'note', s.working ?? 'Review everything, then submit it yourself.'));
    }
    if (actions.childElementCount) panel.append(actions);
    this.root.append(panel);
  }
}
