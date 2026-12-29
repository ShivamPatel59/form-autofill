import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { send } from '../shared/messages';
import { mergeProfile, type Profile } from '../shared/profile';
import { prepareResume } from '../shared/resume-text';
import { deleteResume, isPdf, loadResume, saveResume, type StoredResume } from '../shared/resume-store';
import { readPdf } from './pdf-text';

export interface Draft { profile: Profile; dirty: boolean; fresh: string[] }
type Update = (fn: (p: Profile) => void) => void;

type Def = { label: string; type?: 'text' | 'long' | 'check'; options?: string[]; list?: string[]; hint?: string };
type Defs<T> = { [K in keyof T]?: Def };

const YES_NO = ['', 'yes', 'no'];
const DECLINE = 'Decline to self-identify';

function Field({ def, value, fresh, onChange }: { def: Def; value: unknown; fresh?: boolean; onChange: (v: never) => void }) {
  const set = onChange as (v: unknown) => void;
  if (def.type === 'check') {
    return <label class="check"><input type="checkbox" checked={!!value} onChange={(e) => set(e.currentTarget.checked)} />{def.label}</label>;
  }
  const cls = fresh ? 'new' : '';
  const v = value as string;
  const listId = def.list && `list-${def.label.replace(/\W+/g, '-')}`;
  return (
    <label class={`field ${def.type === 'long' ? 'wide' : ''}`}>
      <span>{def.label}</span>
      {def.type === 'long' ? <textarea class={cls} value={v} onInput={(e) => set(e.currentTarget.value)} />
        : def.options ? (
          <select class={cls} value={v} onChange={(e) => set(e.currentTarget.value)}>
            {def.options.map((o) => <option key={o} value={o}>{o ? o[0]!.toUpperCase() + o.slice(1) : 'Not set'}</option>)}
          </select>
        ) : <input class={cls} value={v} placeholder={def.hint} list={listId} onInput={(e) => set(e.currentTarget.value)} />}
      {listId && <datalist id={listId}>{def.list!.map((o) => <option key={o} value={o} />)}</datalist>}
    </label>
  );
}

function Fields<T extends object>({ defs, value, isFresh, onChange }: {
  defs: Defs<T>; value: T; isFresh?: (k: string) => boolean; onChange: (k: keyof T, v: never) => void;
}) {
  return (
    <div class="grid">
      {(Object.entries(defs) as [string, Def][]).map(([k, def]) => (
        <Field key={k} def={def} value={value[k as keyof T]} fresh={isFresh?.(k)} onChange={(v) => onChange(k as keyof T, v)} />
      ))}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ComponentChildren }) {
  return <section aria-label={title}><h2>{title}</h2>{note && <p class="muted">{note}</p>}{children}</section>;
}

function Rows<T extends object>({ name, defs, rows, blank, fresh, onChange }: {
  name: string; defs: Defs<T>; rows: T[]; blank: T; fresh?: boolean; onChange: (fn: (rows: T[]) => void) => void;
}) {
  return (
    <>
      {rows.map((row, i) => (
        <div class="entry" key={i}>
          <div class="entry-head">
            <strong>{name} {i + 1}</strong>
            <span class="row">
              {i > 0 && <button onClick={() => onChange((r) => { r.splice(i - 1, 0, ...r.splice(i, 1)); })}>Move up</button>}
              <button class="danger" onClick={() => onChange((r) => { r.splice(i, 1); })}>Remove</button>
            </span>
          </div>
          <Fields defs={defs} value={row} isFresh={() => !!fresh} onChange={(k, v) => onChange((r) => { r[i]![k] = v; })} />
        </div>
      ))}
      <button onClick={() => onChange((r) => { r.push({ ...blank }); })}>Add {name.toLowerCase()}</button>
    </>
  );
}

const CONTACT: Defs<Profile['contact']> = {
  firstName: { label: 'First name' }, middleName: { label: 'Middle name' }, lastName: { label: 'Last name' },
  preferredName: { label: 'Preferred name' }, email: { label: 'Email' }, phoneCountryCode: { label: 'Phone country code', hint: '+91' },
  phone: { label: 'Phone' }, dateOfBirth: { label: 'Date of birth', hint: 'YYYY-MM-DD' }, nationality: { label: 'Nationality' },
};
const ADDRESS: Defs<Profile['address']> = {
  line1: { label: 'Address line 1' }, line2: { label: 'Address line 2' }, city: { label: 'City' },
  state: { label: 'State or region' }, postalCode: { label: 'Postal code' }, country: { label: 'Country' },
};
const LINKS: Defs<Profile['links']> = {
  linkedin: { label: 'LinkedIn' }, github: { label: 'GitHub' }, portfolio: { label: 'Portfolio or website' }, twitter: { label: 'X / Twitter' },
};
const WORK: Defs<Profile['work'][number]> = {
  title: { label: 'Job title' }, company: { label: 'Company' }, location: { label: 'Location' },
  startDate: { label: 'Start date', hint: 'YYYY-MM' }, endDate: { label: 'End date', hint: 'YYYY-MM' },
  current: { label: 'I work here now', type: 'check' }, description: { label: 'What you did', type: 'long' },
};
const EDUCATION: Defs<Profile['education'][number]> = {
  institution: { label: 'School or university' }, degree: { label: 'Degree' }, field: { label: 'Field of study' },
  startDate: { label: 'Start date', hint: 'YYYY-MM' }, endDate: { label: 'End date', hint: 'YYYY-MM' },
  grade: { label: 'Grade or GPA' }, location: { label: 'Location' },
};
const PREFERENCES: Defs<Profile['preferences']> = {
  workMode: { label: 'Work mode', list: ['Remote', 'Hybrid', 'On-site'] }, relocation: { label: 'Willing to relocate', list: ['Yes', 'No'] },
  locations: { label: 'Preferred locations' }, noticePeriod: { label: 'Notice period' }, earliestStart: { label: 'Earliest start date' },
  currency: { label: 'Salary currency' }, currentSalary: { label: 'Current salary' }, expectedSalary: { label: 'Expected salary' },
  jobSource: { label: 'How did you hear about us?' },
};
const EEO: Defs<Profile['eeo']> = {
  gender: { label: 'Gender', list: ['Male', 'Female', 'Non-binary', DECLINE] }, pronouns: { label: 'Pronouns' },
  ethnicity: { label: 'Race or ethnicity', list: [DECLINE] }, hispanicLatino: { label: 'Hispanic or Latino', list: ['Yes', 'No', DECLINE] },
  veteran: { label: 'Veteran status', list: ['I am not a protected veteran', DECLINE] },
  disability: { label: 'Disability status', list: ['Yes', 'No', DECLINE] }, sexualOrientation: { label: 'Sexual orientation', list: [DECLINE] },
};

function ResumeSection({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const [resume, setResume] = useState<StoredResume | null>(null);
  const [busy, setBusy] = useState(false);
  const [overwrite, setOverwrite] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  // An import on another tab can change the draft while the AI is reading, so merge into the latest one.
  const latest = useRef(draft);
  latest.current = draft;
  useEffect(() => void loadResume().then(setResume), []);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    try { setResume(await saveResume(file)); setNote({ text: 'Resume saved.' }); }
    catch (e) { setNote({ text: (e as Error).message, bad: true }); }
  };
  const parse = async () => {
    setBusy(true);
    setNote({ text: 'Reading your resume. This can take a minute or two if the free limit is reached.' });
    try {
      const { text, urls } = await readPdf(resume!.data);
      if (text.replace(/\s/g, '').length < 100) throw new Error('No text found in this PDF. It may be a scanned image, which can\'t be read here.');
      const { text: safeText, local, restore } = prepareResume(text, urls);
      const ai = restore(await send('parse-resume', { text: safeText }));
      const parsed = { ...ai, contact: { ...ai.contact, ...local.contact }, links: { ...ai.links, ...local.links } };
      const { profile, filled, kept } = mergeProfile(latest.current.profile, parsed, overwrite);
      setDraft({ profile, dirty: latest.current.dirty || filled.length > 0, fresh: filled });
      setNote({
        text: `Filled ${filled.length} ${filled.length === 1 ? 'field or section' : 'fields and sections'}, highlighted below. Check them, then save.`
          + (kept.length ? `\nKept your existing values where the resume differed: ${kept.join(', ')}.` : ''),
      });
    } catch (e) { setNote({ text: (e as Error).message, bad: true }); }
    finally { setBusy(false); }
  };
  return (
    <Section title="Resume" note="The file stays in this browser. The button below sends its text to Groq, with your email, phone, LinkedIn, GitHub and ID numbers removed first. Your name, address and other profile links may still be in it.">
      <div class="row">
        <input type="file" aria-label="Upload resume" accept=".pdf,.doc,.docx" onChange={(e) => void upload(e.currentTarget.files?.[0])} />
        {resume && <span>Saved: <strong>{resume.name}</strong> ({Math.ceil(resume.size / 1024)} KB)</span>}
        {resume && <button class="danger" onClick={() => void deleteResume().then(() => { setResume(null); setNote(null); })}>Remove</button>}
      </div>
      <label class="check">
        <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.currentTarget.checked)} />
        Replace values I already have
      </label>
      {/* The form is inert while parsing, so the merge can't discard edits made in the meantime. */}
      <button class="primary" disabled={!resume || !isPdf(resume) || busy} onClick={() => void parse()}>Fill profile from resume with AI</button>
      {resume && !isPdf(resume) && <p class="notice muted">Only a PDF can be read. This file can still be attached to applications.</p>}
      {note && <p role="status" class={`notice ${note.bad ? 'error' : ''}`}>{note.text}</p>}
      {busy && <style>{'#profile-fields, .bar { opacity: .5; pointer-events: none; }'}</style>}
    </Section>
  );
}

export function ProfileTab({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const p = draft.profile;
  const update: Update = (fn) => {
    const profile = structuredClone(p);
    fn(profile);
    setDraft({ ...draft, profile, dirty: true });
  };
  const fresh = (path: string) => draft.fresh.includes(path);
  const group = <K extends 'contact' | 'address' | 'links' | 'preferences' | 'eeo'>(key: K, defs: Defs<Profile[K]>) => (
    <Fields defs={defs} value={p[key]} isFresh={(k) => fresh(`${key}.${k}`)} onChange={(k, v) => update((x) => { x[key][k] = v; })} />
  );
  return (
    <>
      <ResumeSection draft={draft} setDraft={setDraft} />
      <div id="profile-fields">
        <Section title="Contact">{group('contact', CONTACT)}</Section>
        <Section title="Address">{group('address', ADDRESS)}</Section>
        <Section title="Links">
          {group('links', LINKS)}
          <Rows name="Other link" defs={{ label: { label: 'Name' }, url: { label: 'URL' } }} rows={p.links.other} fresh={fresh('links.other')}
            blank={{ label: '', url: '' }} onChange={(fn) => update((x) => fn(x.links.other))} />
        </Section>
        <Section title="About you">
          <Fields<Pick<Profile, 'summary' | 'yearsExperience'>> defs={{ yearsExperience: { label: 'Years of experience' }, summary: { label: 'Professional summary', type: 'long' } }}
            value={p} isFresh={fresh} onChange={(k, v) => update((x) => { x[k] = v; })} />
        </Section>
        <Section title="Work history" note="Most recent first. The first entry is used as your current company and title.">
          <Rows name="Job" defs={WORK} rows={p.work} fresh={fresh('work')} onChange={(fn) => update((x) => fn(x.work))}
            blank={{ company: '', title: '', location: '', startDate: '', endDate: '', current: false, description: '' }} />
        </Section>
        <Section title="Education" note="Highest or most recent first.">
          <Rows name="Education" defs={EDUCATION} rows={p.education} fresh={fresh('education')} onChange={(fn) => update((x) => fn(x.education))}
            blank={{ institution: '', degree: '', field: '', startDate: '', endDate: '', grade: '', location: '' }} />
        </Section>
        <Section title="Projects">
          <Rows name="Project" defs={{ name: { label: 'Name' }, url: { label: 'URL' }, description: { label: 'Description', type: 'long' } }}
            rows={p.projects} fresh={fresh('projects')} blank={{ name: '', url: '', description: '' }} onChange={(fn) => update((x) => fn(x.projects))} />
        </Section>
        <Section title="Skills">
          <SkillsField value={p.skills} fresh={fresh('skills')} onChange={(v) => update((x) => { x.skills = v; })} />
        </Section>
        <Section title="Languages">
          <Rows name="Language" defs={{ name: { label: 'Language' }, level: { label: 'Level', list: ['Native', 'Fluent', 'Professional', 'Conversational', 'Basic'] } }}
            rows={p.languages} fresh={fresh('languages')} blank={{ name: '', level: '' }} onChange={(fn) => update((x) => fn(x.languages))} />
        </Section>
        <Section title="Certifications">
          <Rows name="Certification" defs={{ name: { label: 'Name' }, issuer: { label: 'Issuer' }, date: { label: 'Date' } }}
            rows={p.certifications} fresh={fresh('certifications')} blank={{ name: '', issuer: '', date: '' }} onChange={(fn) => update((x) => fn(x.certifications))} />
        </Section>
        <Section title="Work authorization" note="One entry per country. Questions about a country you haven't listed are left for you.">
          <Rows name="Country" rows={p.authorization} onChange={(fn) => update((x) => fn(x.authorization))}
            defs={{ country: { label: 'Country name' }, authorized: { label: 'Authorized to work', options: YES_NO }, needsSponsorship: { label: 'Needs sponsorship', options: YES_NO }, status: { label: 'Visa or status' } }}
            blank={{ country: '', authorized: '', needsSponsorship: '', status: '' }} />
        </Section>
        <Section title="Preferences" note="Anything left empty here is never guessed on a form.">{group('preferences', PREFERENCES)}</Section>
        <Section title="Equal opportunity answers (optional)" note="Leave empty to always answer these yourself.">{group('eeo', EEO)}</Section>
      </div>
    </>
  );
}

/** Keeps the raw text while typing, so commas and trailing spaces aren't eaten mid-word. */
function SkillsField({ value, fresh, onChange }: { value: string[]; fresh: boolean; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  const split = (t: string) => t.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  useEffect(() => { if (split(text).join() !== value.join()) setText(value.join(', ')); }, [value]);
  return <Field def={{ label: 'Skills, separated by commas', type: 'long' }} value={text} fresh={fresh}
    onChange={(v: string) => { setText(v); onChange(split(v)); }} />;
}
