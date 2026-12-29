import { useEffect, useState } from 'preact/hooks';
import { emptyLearned, storable, type Learned } from '../shared/learned';
import { loadLearned, onLearnedChange, updateLearned } from '../shared/storage';
import { norm } from '../shared/text';

const day = (iso: string) => iso.slice(0, 10);

export function LearnedTab() {
  const [data, setData] = useState<Learned>(emptyLearned());
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const refresh = () => void loadLearned().then(setData);
    refresh();
    return onLearnedChange(refresh);
  }, []);
  const hit = (...texts: string[]) => norm(texts.join(' ')).includes(norm(query));
  const answers = Object.values(data.answers).filter((a) => hit(a.label, ...a.values)).sort((a, b) => b.lastUsed.localeCompare(a.lastUsed));
  const samples = data.samples.filter((s) => hit(s.question, s.answer, s.company)).reverse();
  /** Saves an edit, or says why not. Returns whether it was saved. */
  const edit = (values: string[], change: (l: Learned) => void): boolean => {
    if (!storable(values)) { setError('Not saved. Answers can\'t be empty, look like an ID or card number, or be a date such as 03/04/2027 (write 2027-04-03).'); return false; }
    setError('');
    void updateLearned((l) => { change(l); return l; });
    return true;
  };

  return (
    <>
      <section aria-label="Learned answers">
        <h2>Learned answers</h2>
        <p class="muted">What you typed or corrected on forms you filled. These are used before your profile, so if a profile change doesn't show up on a form, delete the old answer here.</p>
        <label class="field"><span>Search</span><input type="search" value={query} onInput={(e) => setQuery(e.currentTarget.value)} /></label>
        {error && <p class="notice error" role="alert">{error}</p>}
        {answers.length ? (
          <div class="scroll"><table>
            <thead><tr><th>Question</th><th>Your answer</th><th>Used</th><th>Don't reuse</th><th /></tr></thead>
            <tbody>
              {answers.map((a) => (
                <tr key={a.key} class={a.disabled ? 'off' : ''}>
                  <td>{a.label}<div class="muted">{[a.firstSeenSite, day(a.lastUsed)].filter(Boolean).join(', ')}</div></td>
                  <td><input aria-label={`Answer to ${a.label}`} value={a.values.join('; ')} onChange={(e) => {
                    const text = e.currentTarget.value;
                    const values = a.kind === 'checkgroup' ? text.split(';').map((v) => v.trim()).filter(Boolean) : [text.trim()];
                    if (!edit(values, (l) => { const x = l.answers[a.key]; if (x) Object.assign(x, { values, source: 'user' }); })) e.currentTarget.value = a.values.join('; ');
                  }} /></td>
                  <td title={`Confirmed ${a.timesConfirmed}, corrected ${a.timesCorrected}`}>{a.timesConfirmed}</td>
                  <td><input type="checkbox" aria-label={`Don't reuse ${a.label}`} checked={a.disabled} onChange={(e) => { const disabled = e.currentTarget.checked; edit(a.values, (l) => { const x = l.answers[a.key]; if (x) x.disabled = disabled; }); }} /></td>
                  <td><button class="link danger" aria-label={`Delete ${a.label}`} onClick={() => void updateLearned((l) => { delete l.answers[a.key]; return l; })}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        ) : <p>{query ? 'No answers match your search.' : 'Nothing yet. Fill a form, correct what needs it, and submit it.'}</p>}
      </section>
      <section aria-label="Long answers">
        <h2>Long answers</h2>
        <p class="muted">Used as style examples when AI writes a new answer. One is reused word for word only if the box below it is ticked.</p>
        {samples.map((s) => {
          const find = (l: Learned) => l.samples.find((x) => x.key === s.key && x.date === s.date);
          return (
            <div class="sample" key={s.key + s.date}>
              <strong>{s.question}</strong>
              <div class="muted">{[s.company, s.role, day(s.date), s.source === 'ai' ? 'written by AI, not used as a style example' : ''].filter(Boolean).join(', ')}</div>
              <textarea aria-label={`Answer to ${s.question}`} rows={4} value={s.answer} onChange={(e) => {
                const answer = e.currentTarget.value.trim();
                if (!edit([answer], (l) => { const x = find(l); if (x) Object.assign(x, { answer, source: 'user' }); })) e.currentTarget.value = s.answer;
              }} />
              <div class="row">
                <label class="check"><input type="checkbox" checked={s.reusable} onChange={(e) => { const reusable = e.currentTarget.checked; edit([s.answer], (l) => { const x = find(l); if (x) x.reusable = reusable; }); }} />Reuse word for word when asked again</label>
                <button class="link danger" aria-label={`Delete answer to ${s.question}`} onClick={() => void updateLearned((l) => ({ ...l, samples: l.samples.filter((x) => !(x.key === s.key && x.date === s.date)) }))}>Delete</button>
              </div>
            </div>
          );
        })}
        {!samples.length && <p>{query ? 'No long answers match your search.' : 'Nothing yet.'}</p>}
      </section>
    </>
  );
}
