import { describe, expect, it } from 'vitest';
import type { Field } from '../../src/shared/fields';
import { isApplySite } from '../../src/shared/hosts';
import { emptyLearned, type Learned } from '../../src/shared/learned';
import { profileSchema } from '../../src/shared/profile';
import { sameSubject, similarQuestions } from '../../src/shared/reworded';
import { mapFields } from '../../src/shared/rules';

const field = (label: string, over: Partial<Field> = {}): Field => ({ id: label, kind: 'text', label, options: [], required: false, section: '', group: '', inputType: 'text', autocomplete: '', placeholder: '', ...over });

it('knows application sites, not the recruiter side or lookalikes', () => {
  for (const h of ['boards.greenhouse.io', 'job-boards.eu.greenhouse.io', 'jobs.lever.co', 'jobs.ashbyhq.com', 'acme.wd5.myworkdayjobs.com', 'careers-acme.icims.com']) expect(isApplySite(h), h).toBe(true);
  for (const h of ['app.greenhouse.io', 'hire.lever.co', 'app.ashbyhq.com', 'evil-myworkdayjobs.com', 'jobs.lever.co.evil.example', 'example.com']) expect(isApplySite(h), h).toBe(false);
});

describe('reworded questions', () => {
  it.each([
    ['Which editor do you use?', 'What editor do you prefer?', true], ['Have you worked at Globex?', 'Have you worked at Initech?', false], ['Can you work weekends?', 'Can you not work weekends?', false],
    ['Do you have 3 years of Go?', 'Do you have 5 years of Go?', false], ['Office in India?', 'Office in Canada?', false], ['Teams you have led before', 'Teams you lead', false], ['Favourite Snack Food', 'Favourite snack food', true],
  ])('%s / %s -> %s', (a, b, same) => expect(sameSubject(a, b)).toBe(same));
  it('offers related, harmless, switched-on questions of the same sort only', () => {
    const a = (label: string, kind = 'text', over = {}) => ({ key: `${kind}|${label}`, label, kind, options: [], values: ['x'], source: 'user' as const, timesConfirmed: 0, timesCorrected: 0, lastUsed: '', firstSeenSite: '', disabled: false, ...over });
    const list = [a('Which editor do you use daily?'), a('Editor salary expectation'), a('Which editor theme?', 'choice'), a('Editor of choice', 'text', { disabled: true }), a('Favourite colour'), { ...a('Your editor link'), key: 'text|@portfolio' }];
    const store: Learned = { ...emptyLearned(), answers: Object.fromEntries(list.map((x) => [x.key, x])) };
    expect(similarQuestions(field('Preferred editor'), store).map((s) => s.question)).toEqual(['Which editor do you use daily?']);
  });
});

describe('repeating rows', () => {
  const p = profileSchema.parse({ address: { city: 'Pune', country: 'India' }, work: [{ company: 'A', location: 'X', startDate: '2023-07', current: true, description: 'd' }, { company: 'B', startDate: '2022-01', endDate: '2022-06' }] });
  const got = (...f: Field[]) => mapFields(f, p).map((a) => (a.do === 'fill' ? a.values[0] : a.do));
  const w = (n: number) => ({ section: `Work Experience ${n}` });
  it('follow the number in the heading, even when an earlier row has no such field', () => expect(got(field('Company', w(2)), field('To Year', w(2)), field('From Month', w(1)))).toEqual(['B', '2022', 'July']));
  it('a current job has no end date, and its box may be ticked', () => {
    const box = { kind: 'checkbox' as const };
    expect(got(field('To Month', w(1)), field('I currently work here', { ...w(1), ...box }), field('I currently work here', { ...w(2), ...box }), field('I agree', { ...w(1), ...box }))).toEqual(['skip', 'Yes', 'skip', 'needs-you']);
  });
  it('never put my home address in a job', () => expect(got(field('Location', w(1)), field('Location', w(2)), field('City', w(1)), field('City'))).toEqual(['X', 'needs-you', 'needs-you', 'Pune']));
});
