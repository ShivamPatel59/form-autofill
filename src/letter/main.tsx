import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { letterTextKey, wholeLetter, type LetterView } from '../shared/letter';
import { letterFileName, letterPdf, printable } from '../shared/letter-pdf';
import { send } from '../shared/messages';
import '../shared/ui.css';
import '../options/options.css';

const tabId = Number(new URLSearchParams(location.search).get('tab'));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

function App() {
  const [view, setView] = useState<LetterView | null>(null);
  const [text, setText] = useState('');
  const [undo, setUndo] = useState<string | null>(null);
  const [busy, setBusy] = useState<'draft' | 'attach' | null>(null);
  const [notice, setNotice] = useState('');

  const save = (v: LetterView, value: string) => {
    setText(value);
    void chrome.storage.session.set({ [letterTextKey(tabId)]: { url: v.url, text: value } });
  };
  async function draft(v: LetterView, before: string) {
    setBusy('draft');
    setNotice('');
    try {
      const { text: body } = await send('letter-draft', { tabId });
      if (body) { save(v, wholeLetter(body, v.name, v.company)); setUndo(before || null); }
      else setNotice("The AI couldn't write this using only facts from your profile. Try again, add more detail to your profile, or write it yourself.");
    } catch (e) { setNotice(message(e)); }
    setBusy(null);
  }
  useEffect(() => {
    send('letter-open', { tabId }).then((v) => {
      setView(v);
      setText(v.text ?? wholeLetter('', v.name, v.company));
      if (v.text === null && v.aiOn) void draft(v, '');
    }, (e) => setNotice(message(e)));
  }, []);

  if (!view) return <main><h1>Cover letter</h1><p role="status">{notice || 'Opening…'}</p></main>;
  const v = view;
  const letter = { name: v.name, contact: v.contact, body: text };
  const { missing } = printable(`${v.name}${v.contact}${text}`);
  const file = letterFileName(v.name, v.company);
  const { bytes, pages } = letterPdf(letter);
  const ready = !busy && !missing.length && text.trim() !== '' && text.trim() !== wholeLetter('', v.name, v.company).trim();

  function download() {
    const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }));
    Object.assign(document.createElement('a'), { href: url, download: file }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  async function attach() {
    setBusy('attach');
    setNotice('');
    try { await send('letter-attach', { tabId, name: file, base64: toBase64(bytes) }); setNotice('Attached. Check it on the form, then submit it yourself.'); } catch (e) { setNotice(message(e)); }
    setBusy(null);
  }

  return (
    <main>
      <h1>Cover letter{v.title && ` for ${v.title}`}{v.company && ` at ${v.company}`}</h1>
      <section>
        <p><strong>{v.name || 'Your name is missing from your profile'}</strong><br /><span class="muted">{v.contact}</span></p>
        <p class="muted">These lines go at the top of the PDF. They come from your profile and are not sent to the AI.</p>
        {!v.hasDescription && <p>No job description was found, so a draft will be general.</p>}
        {!v.aiOn && <p>AI writing is switched off in Settings, so write the letter here yourself.</p>}
        <label class="field"><span>Letter. Check every sentence: this goes out under your name.</span>
          <textarea style="min-height: 420px" value={text} disabled={busy !== null} onInput={(e) => { save(v, e.currentTarget.value); setUndo(null); }} />
        </label>
        <p class="muted" style="margin-top: 8px">{text.trim().split(/\s+/).length} words, {pages} {pages === 1 ? 'page' : 'pages'}. The PDF will be named “{file}”.</p>
        {missing.length > 0 && <p role="alert">The PDF can't show these characters: {missing.join(' ')}. Please replace them.</p>}
        <div class="row">
          <button class="primary" disabled={!ready} onClick={() => void attach()}>Attach to the form</button>
          <button disabled={!ready} onClick={download}>Download PDF</button>
          {v.aiOn && <button disabled={busy !== null} onClick={() => void draft(v, text)}>Write a new draft</button>}
          {undo !== null && <button disabled={busy !== null} onClick={() => { save(v, undo); setUndo(null); }}>Back to the previous text</button>}
        </div>
        <p class="notice" role="status">{busy === 'draft' ? 'Writing a draft with AI…' : busy === 'attach' ? 'Attaching…' : notice}</p>
      </section>
    </main>
  );
}

render(<App />, document.getElementById('app')!);
