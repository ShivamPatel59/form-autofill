import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { loadProfile, saveProfile } from '../shared/storage';
import '../shared/ui.css';
import './options.css';
import { LearnedTab } from './learned-tab';
import { DataTab, SettingsTab } from './other-tabs';
import { ProfileTab, type Draft } from './profile-tab';

const TABS = ['Profile', 'Learned answers', 'Settings', 'Data'] as const;

function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Profile');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState('');
  const load = () => loadProfile().then((profile) => setDraft({ profile, dirty: false, fresh: [] }));
  useEffect(() => void load().catch(() => setStatus('Could not read your saved profile.')), []);
  useEffect(() => {
    if (!draft?.dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [draft?.dirty]);

  if (!draft) return <main>{status || 'Loading…'}</main>;
  const save = async () => {
    try {
      await saveProfile(draft.profile);
      setDraft({ ...draft, dirty: false, fresh: [] });
      setStatus('Profile saved.');
    } catch { setStatus('Saving failed. Your edits are still here.'); }
  };
  const edit = (d: Draft) => { setStatus(''); setDraft(d); };
  return (
    <main>
      <h1>Job Autofill</h1>
      <nav role="tablist">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}
      </nav>
      {/* Stays mounted so a resume parse in progress survives switching tabs. */}
      <div hidden={tab !== 'Profile'}><ProfileTab draft={draft} setDraft={edit} /></div>
      {tab === 'Learned answers' && <LearnedTab />}
      {tab === 'Settings' && <SettingsTab />}
      {tab === 'Data' && <DataTab draft={draft} setDraft={edit} openProfile={() => setTab('Profile')} />}
      {(tab === 'Profile' || draft.dirty) && (
        <div class="bar">
          <span class="muted" role="status">{draft.dirty ? 'Unsaved profile changes' : status}</span>
          {draft.dirty && <button onClick={() => void load()}>Discard</button>}
          <button class="primary" disabled={!draft.dirty} onClick={() => void save()}>Save profile</button>
        </div>
      )}
    </main>
  );
}
render(<App />, document.getElementById('app')!);
