import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import '../shared/ui.css';
import { summaryKey, type FromPopup, type Summary, type ToContent } from '../shared/fill-messages';
import { loadProfile, loadSettings } from '../shared/storage';
import './popup.css';

function Popup() {
  const [tabId, setTabId] = useState<number>();
  const [overwrite, setOverwrite] = useState(false);
  const [ready, setReady] = useState(true);
  const [summary, setSummary] = useState<Summary>();
  const [error, setError] = useState('');

  useEffect(() => {
    void loadSettings().then((s) => setOverwrite(s.overwriteByDefault));
    void loadProfile().then((p) => setReady(!!(p.contact.firstName && p.contact.email)));
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => setTabId(tab?.id));
  }, []);
  useEffect(() => {
    if (tabId === undefined) return;
    const key = summaryKey(tabId);
    void Promise.all([
      chrome.storage.session.get(key),
      chrome.tabs.sendMessage(tabId, { type: 'ping' } satisfies ToContent, { frameId: 0 }).catch(() => null),
    ]).then(([stored, runId]) => {
      const last = stored[key] as Summary | undefined;
      if (last && last.runId === runId) setSummary(last); // otherwise it is about a page this tab has left
    });
    const watch = (changes: Record<string, chrome.storage.StorageChange>) => { if (changes[key]) setSummary(changes[key].newValue as Summary | undefined); };
    chrome.storage.session.onChanged.addListener(watch);
    return () => chrome.storage.session.onChanged.removeListener(watch);
  }, [tabId]);

  const ask = async (msg: FromPopup) => {
    setError('');
    const reply = (await chrome.runtime.sendMessage(msg)) as { ok: boolean } | undefined;
    if (!reply?.ok) setError("This page can't be filled. Chrome blocks extensions on its own pages and the Web Store.");
  };
  const filled = summary && !summary.undone && summary.green + summary.blue > 0;
  return (
    <main>
      <h1>Job Autofill</h1>
      <button class="primary fill" disabled={tabId === undefined || !ready || summary?.busy} onClick={() => void ask({ type: 'popup-fill', tabId: tabId!, overwrite })}>
        {summary?.busy ? 'Filling…' : 'Fill this page'}
      </button>
      {!ready && <p class="error">Save your name and email in options first.</p>}
      {error && <p class="error" role="alert">{error}</p>}
      <label><input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.currentTarget.checked)} />Overwrite existing values</label>
      {summary && !summary.undone && !summary.busy && (
        <ul>
          <li><span><i class="dot green" />From profile and past answers</span><span>{summary.green}</span></li>
          <li><span><i class="dot blue" />Written by AI</span><span>{summary.blue}</span></li>
          <li><span><i class="dot orange" />Needs you</span><span>{summary.orange}</span></li>
        </ul>
      )}
      {summary && !summary.undone && !!summary.matched && <p class="muted">{summary.matched} matched by AI (dashed outline). Check {summary.matched === 1 ? 'it' : 'them'}.</p>}
      {summary && !summary.undone && summary.note && <p class="muted">{summary.note}</p>}
      {summary?.wall && <p>{summary.wall}</p>}
      <p class="muted">{(!summary?.undone && summary?.working) || 'Review everything, then submit it yourself.'}</p>
      <div class="foot">
        <button disabled={!filled} onClick={() => void ask({ type: 'popup-undo', tabId: tabId! })}>Undo fill</button>
        <button class="link" onClick={() => chrome.runtime.openOptionsPage()}>Open options</button>
      </div>
    </main>
  );
}
render(<Popup />, document.getElementById('app')!);
