/** @jsxImportSource react */
// Rebuilt from the structure of a public Greenhouse form (2026-12-29), with real React state and the real react-select.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Select from 'react-select';

const state: Record<string, unknown> = ((window as never as { __state: object }).__state = {});

function Text({ id, label, required, type = 'text', autoComplete, start = '' }: { id: string; label: string; required?: boolean; type?: string; autoComplete?: string; start?: string }) {
  const [value, setValue] = useState(start);
  state[id] = value;
  return (
    <div className="input-wrapper">
      <label id={`${id}-label`} htmlFor={id} className="label">{label}{required && <span aria-hidden="true">*</span>}</label>
      <input id={id} className="input" aria-label={label} aria-required={!!required} type={type} maxLength={255} autoComplete={autoComplete} value={value} onChange={(e) => setValue(e.target.value)} />
    </div>
  );
}
function Pick({ id, label, required, options }: { id: string; label: string; required?: boolean; options: string[] }) {
  const [value, setValue] = useState<{ label: string; value: string } | null>(null);
  state[id] = value?.label ?? '';
  // The live site opens most menus on click only; Gender keeps react-select's own mouse-down behaviour.
  const [open, setOpen] = useState(false);
  const onClickOnly = id === 'gender' || id === 'q_auth_india' ? {} : { openMenuOnClick: false, menuIsOpen: open, onMenuClose: () => setOpen(false) };
  return (
    <div className="select__container">
      <label id={`${id}-label`} htmlFor={id} className="label select__label">{label}{required && <span aria-hidden="true">*</span>}</label>
      <div onClick={(e) => { if (!(e.target as Element).closest('[role=option]')) setOpen(true); }}><Select {...onClickOnly} inputId={id} instanceId={id} classNamePrefix="select" aria-labelledby={`${id}-label`} required={required} value={value} onChange={setValue}
        options={options.map((o) => ({ label: o, value: o }))}
        formatOptionLabel={(o, { context }) => (id === 'country' && context === 'value' ? <><div className="iti__flag" /><span>+{o.label.split('+')[1]}</span></> : o.label)} /></div>
    </div>
  );
}
// Like the live site, the input goes away once a file is chosen. A progress bar shows until the upload ends (never, with ?stuck), then the name.
function Upload({ id, label }: { id: string; label: string }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const choose = (file?: File) => { if (!file) return; setBusy(true); if (location.search !== '?stuck') setTimeout(() => { setBusy(false); setName(file.name); }, 1500); };
  state[id] = name;
  return (
    <div role="group" aria-labelledby={`upload-label-${id}`} aria-required="true" className="file-upload">
      <div id={`upload-label-${id}`} className="label">{label}<span className="required">*</span></div>
      {busy ? <div role="progressbar" style={{ width: 200, height: 8 }} /> : name ? <p>{name}</p> : <>
        <button type="button">Attach</button><label className="visually-hidden" htmlFor={id}>Attach</label>
        <input id={id} className="visually-hidden" type="file" accept=".pdf,.doc,.docx,.txt,.rtf" onChange={(e) => choose(e.target.files?.[0])} />
      </>}
    </div>
  );
}
const YN = ['Yes', 'No'];
const COUNTRIES = ['Canada', 'British Indian Ocean Territory', 'India', 'Indonesia', 'United Kingdom', 'United States'];

createRoot(document.getElementById('root')!).render(
  <form id="application-form" className="application--form">
    <Text id="first_name" label="First Name" required autoComplete="given-name" />
    <Text id="last_name" label="Last Name" required autoComplete="family-name" />
    <Text id="email" label="Email" required autoComplete="email" />
    <fieldset className="phone-input">
      <legend className="visually-hidden">Phone</legend>
      <Pick id="country" label="Country" required options={['Canada +1', 'British Indian Ocean Territory +246', 'India +91', 'United States +1']} />
      <div className="iti__hide" role="dialog"><input id="iti-0__search-input" type="search" role="combobox" aria-label="Search" /></div>
      <Text id="phone" label="Phone" required type="tel" autoComplete="off" />
    </fieldset>
    <Upload id="resume" label="Resume/CV" />
    <Upload id="cover_letter" label="Cover Letter" />
    <Text id="q_linkedin" label="LinkedIn Profile" />
    <Pick id="q_dutch" label="Are you fluent in Dutch?" required options={YN} />
    <Pick id="q_sponsor_here" label="Will you now or in the future require sponsorship for a visa to remain in your current location?" required options={YN} />
    <Pick id="q_auth_us" label="Are you legally authorized to work in the United States?" required options={YN} />
    <Pick id="q_auth_india" label="Are you legally authorized to work in India?" required options={YN} />
    <Pick id="q_residence" label="What is your current country of residence?" required options={COUNTRIES} />
    <h2>Education</h2>
    <Text id="school--0" label="School" />
    <Pick id="degree--0" label="Degree" options={["Associate's Degree", "Bachelor's Degree", "Master's Degree"]} />
    <Pick id="end-month--0" label="End date month" options={['January', 'May', 'June']} />
    <Text id="end-year--0" label="End date year" type="number" />
    <h2>Voluntary Self-Identification</h2>
    <Pick id="gender" label="Gender" options={['Male', 'Female', 'Decline To Self Identify']} />
    <Pick id="veteran_status" label="Veteran Status" options={['I am not a protected veteran', 'I identify as one or more of the classifications of a protected veteran', "I don't wish to answer"]} />
    <button type="submit">Submit application</button>
  </form>,
);
