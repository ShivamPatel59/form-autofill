import { useEffect, useState } from 'preact/hooks';
import { send } from '../shared/messages';
import { emptyProfile, mergeProfile } from '../shared/profile';
import { mergeLearned } from '../shared/learned';
import { deleteResume } from '../shared/resume-store';
import { DEFAULT_MAPPING_MODEL, DEFAULT_WRITING_MODEL, defaultSettings, type Settings } from '../shared/settings';
import { eraseStorage, loadApiKey, loadLearned, loadProfile, loadSettings, saveApiKey, saveSettings, updateLearned } from '../shared/storage';
import { buildExport, parseImport } from '../shared/transfer';
import type { Draft } from './profile-tab';

type Note = { text: string; bad?: boolean } | null;
const Status = ({ note }: { note: Note }) => (note ? <p role="status" class={`notice ${note.bad ? 'error' : ''}`}>{note.text}</p> : null);

export function SettingsTab() {
  const [settings, setSettings] = useState<Settings>(defaultSettings());
  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [note, setNote] = useState<Note>(null);
  useEffect(() => {
    void loadSettings().then(setSettings);
    void loadApiKey().then((k) => setHasKey(!!k));
  }, []);
  const change = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    void saveSettings(next);
  };
  const storeKey = async (value: string) => {
    await saveApiKey(value);
    setKey('');
    setHasKey(!!value.trim());
    setNote({ text: value.trim() ? 'Key saved in this browser.' : 'Key removed.' });
  };
  const test = async () => {
    setNote({ text: 'Checking…' });
    try { setNote({ text: `Key works. Models: ${(await send('test-key', {})).models.join(', ')}.` }); }
    catch (e) { setNote({ text: (e as Error).message, bad: true }); }
  };
  return (
    <>
      <section aria-label="API key">
        <h2>Groq API key</h2>
        <p class="muted">Stored only in this browser, never exported, and sent only to Groq. Create a free key at console.groq.com/keys.</p>
        <label class="field"><span>{hasKey ? 'A key is saved. Paste a new one to replace it.' : 'Paste your key'}</span>
          <input type="password" autocomplete="off" value={key} onInput={(e) => setKey(e.currentTarget.value)} />
        </label>
        <div class="row" style="margin-top:10px">
          <button class="primary" disabled={!key.trim()} onClick={() => void storeKey(key)}>Save key</button>
          <button disabled={!hasKey} onClick={() => void test()}>Test key and models</button>
          {hasKey && <button class="danger" onClick={() => void storeKey('')}>Remove key</button>}
        </div>
        <Status note={note} />
      </section>
      <section aria-label="Models">
        <h2>Models</h2>
        <p class="muted">Clear a box to go back to the default.</p>
        <div class="grid">
          <label class="field"><span>Mapping fields and matching questions</span>
            <input value={settings.mappingModel} placeholder={DEFAULT_MAPPING_MODEL} onChange={(e) => change({ mappingModel: e.currentTarget.value.trim() || DEFAULT_MAPPING_MODEL })} /></label>
          <label class="field"><span>Reading resumes and writing answers</span>
            <input value={settings.writingModel} placeholder={DEFAULT_WRITING_MODEL} onChange={(e) => change({ writingModel: e.currentTarget.value.trim() || DEFAULT_WRITING_MODEL })} /></label>
        </div>
      </section>
      <section aria-label="Behaviour">
        <h2>Behaviour</h2>
        <p class="muted">Learning always works on pages where you press Fill. The last setting also covers forms you fill by hand on Greenhouse, Lever, Ashby, Workday and similar sites.</p>
        <label class="check"><input type="checkbox" checked={settings.writeAnswers} onChange={(e) => change({ writeAnswers: e.currentTarget.checked })} />Answer questions with AI, using my work history</label>
        <p class="muted">This covers open questions, and required fields that follow from your profile, such as years with a tool. For these, Groq gets the question, the job description, and your summary, work history, projects, education, skills, languages and certifications, plus up to 3 of your own past long answers as style examples. Cover letters you ask for work the same way. It never gets your contact details, address, salary or equal opportunity answers.</p>
        <label class="check"><input type="checkbox" checked={settings.overwriteByDefault} onChange={(e) => change({ overwriteByDefault: e.currentTarget.checked })} />Overwrite fields that already have a value</label>
        <label class="check"><input type="checkbox" checked={settings.learnOnKnownSites} onChange={(e) => change({ learnOnKnownSites: e.currentTarget.checked })} />Learn from forms I fill by hand on known application sites</label>
      </section>
    </>
  );
}

export function DataTab({ draft, setDraft, openProfile }: { draft: Draft; setDraft: (d: Draft) => void; openProfile: () => void }) {
  const [note, setNote] = useState<Note>(null);
  const [confirming, setConfirming] = useState(false);
  const exportJson = async () => {
    const [profile, settings, learned] = await Promise.all([loadProfile(), loadSettings(), loadLearned()]);
    const url = URL.createObjectURL(new Blob([JSON.stringify(buildExport(profile, settings, learned), null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `job-autofill-export-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNote({ text: 'Exported your saved profile, settings and learned answers. The file holds personal data, so keep it private.' });
  };
  const importJson = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const result = parseImport(await file.text());
      if (result.kind === 'export') {
        await saveSettings(result.settings);
        await updateLearned((mine) => mergeLearned(mine, result.learned));
        setDraft({ profile: result.profile, dirty: true, fresh: [] });
        setNote({ text: 'Settings and learned answers restored. Your profile is loaded but not saved yet: check it on the Profile tab, then save.' });
      } else {
        const { profile, filled, kept } = mergeProfile(draft.profile, result.profile, false);
        setDraft({ profile, dirty: draft.dirty || filled.length > 0, fresh: filled });
        setNote({
          text: `Loaded ${filled.length} fields and sections from form-filler. They are not saved yet: check them on the Profile tab, then save.`
            + (kept.length ? `\nKept your existing values for: ${kept.join(', ')}.` : '')
            + (result.skipped.length ? `\nNot imported, no matching field: ${result.skipped.join(', ')}.` : ''),
        });
      }
    } catch (e) { setNote({ text: (e as Error).message, bad: true }); }
    input.value = '';
  };
  const erase = async () => {
    await Promise.all([eraseStorage(), deleteResume()]);
    setDraft({ profile: emptyProfile(), dirty: false, fresh: [] });
    setConfirming(false);
    setNote({ text: 'Everything was erased.' });
  };
  return (
    <>
      <section aria-label="Export and import">
        <h2>Export and import</h2>
        <p class="muted">Exports include your profile, settings and learned answers. They leave out the API key and the resume file.</p>
        <div class="row"><button onClick={() => void exportJson()}>Export JSON</button></div>
        <label class="field" style="margin-top:14px"><span>Import a Job Autofill export, or form-filler's data/profile.json</span>
          <input type="file" accept=".json,application/json" onChange={(e) => void importJson(e.currentTarget)} /></label>
        <Status note={note} />
        {draft.dirty && <p class="notice"><button class="link" onClick={openProfile}>Review the profile</button></p>}
      </section>
      <section aria-label="Erase">
        <h2>Erase everything</h2>
        <p class="muted">Deletes the profile, resume, learned answers, settings and API key from this browser.</p>
        {confirming ? (
          <div class="row"><span>This can't be undone.</span><button class="danger" onClick={() => void erase()}>Yes, erase everything</button><button onClick={() => setConfirming(false)}>Cancel</button></div>
        ) : <button class="danger" onClick={() => setConfirming(true)}>Erase everything</button>}
      </section>
    </>
  );
}
