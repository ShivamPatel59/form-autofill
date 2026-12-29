import { describe, expect, it } from 'vitest';
import type { Field } from '../../src/shared/fields';
import { emptyLearned, learn, mergeLearned, storable, styleExamples, withLearned, type Learned, type Occasion } from '../../src/shared/learned';
import { keyOf, learnable, type Observation } from '../../src/shared/learned-keys';
import { profileSchema } from '../../src/shared/profile';
import { mapFields } from '../../src/shared/rules';
import { buildExport, parseImport } from '../../src/shared/transfer';
import { defaultSettings } from '../../src/shared/settings';

const field = (label: string, over: Partial<Field> = {}): Field => ({ id: label, kind: 'text', label, options: [], required: false, section: '', group: '', inputType: 'text', autocomplete: '', placeholder: '', ...over });
const at = (over: Partial<Occasion> = {}): Occasion => ({ submitted: true, site: 'a.example', company: 'Globex', role: 'Engineer', now: '2027-01-01T00:00:00Z', ...over });
const typed = (f: Field, value: string, filled: Observation['filled'] = null): Observation => ({ field: f, values: value ? [value] : [], filled, changed: true });
const left = (f: Field, value: string, source: 'profile' | 'ai' | 'learned'): Observation => ({ field: f, values: [value], filled: { values: [value], source }, changed: false });
const size = field('T-shirt size');
const only = (l: Learned) => Object.values(l.answers)[0];
const known = learn(emptyLearned(), [typed(size, 'M')], at());

describe('learning rules', () => {
  it('new, corrected, confirmed, cleared', () => {
    expect(only(known)).toMatchObject({ values: ['M'], source: 'user', timesConfirmed: 0, timesCorrected: 0, firstSeenSite: 'a.example' });
    const fixed = learn(known, [typed(size, 'L', { values: ['M'], source: 'learned' })], at({ site: 'b.example' }));
    expect(only(fixed)).toMatchObject({ values: ['L'], timesCorrected: 1, firstSeenSite: 'a.example' });
    expect(only(learn(fixed, [left(size, 'L', 'learned')], at()))).toMatchObject({ timesConfirmed: 1 });
    expect(only(learn(fixed, [typed(size, '', { values: ['L'], source: 'learned' })], at()))).toBeUndefined();
  });
  it('leaving without submitting saves what I typed, but confirms and deletes nothing', () => {
    const leave = at({ submitted: false });
    expect(only(learn(emptyLearned(), [typed(size, 'M')], leave))).toMatchObject({ values: ['M'] });
    expect(learn(known, [left(size, 'M', 'learned')], leave)).toEqual(known);
    expect(learn(known, [typed(size, '', { values: ['M'], source: 'learned' })], leave)).toEqual(known);
  });
  it('an untouched profile value is not copied', () => expect(learn(emptyLearned(), [left(field('City'), 'Pune', 'profile')], at())).toEqual(emptyLearned()));
  it('a correction of a profile value is', () => expect(only(learn(emptyLearned(), [typed(field('City'), 'Mumbai', { values: ['Pune'], source: 'profile' })], at()))).toMatchObject({ values: ['Mumbai'], timesCorrected: 1 }));
});

describe('never learned', () => {
  it.each([
    [field('Password', { inputType: 'password' })], [field('SSN')], [field('Aadhaar number')], [field('Resume', { kind: 'file' })], [field('I agree to the terms', { kind: 'checkbox' })], [field('Phone')],
    [field('Company', { section: 'Work Experience' })], [field('Start date', { section: 'Education' })], [field('School')], [field('Please specify')], [field('Other')], [field('If yes, explain')], [field('Leave this field blank')],
    [field('Will you require sponsorship?', { kind: 'radio' })], [field('Are you authorized to work in the country you are applying to?', { kind: 'radio' })],
  ])('$label', (f) => { expect(learnable(f)).toBe(false); expect(learn(emptyLearned(), [typed(f, 'Yes')], at())).toEqual(emptyLearned()); });
  it('ID and card numbers under a harmless label, and ambiguous dates', () => {
    for (const v of ['4111 1111 1111 1111', 'my card 4111-1111-1111-1111', 'ABCDE1234F', '1234 5678 9012', '123456789012', '123-45-6789', '03/04/2027', ' ']) expect(storable([v]), v).toBe(false);
    for (const v of ['2400000', '2027-04-03', '98765 43210', 'Yes', 'Order 1234567']) expect(storable([v]), v).toBe(true);
  });
  it('sensitive answers are learned once I give them, when the question is specific', () => {
    for (const l of ['Gender', 'Will you require sponsorship to work in India?', 'Notice period', 'Expected salary (INR)']) expect(learnable(field(l)), l).toBe(true);
  });
});

it('keys: same question in other words for known fields, exact wording otherwise', () => {
  expect(keyOf(field('LinkedIn URL'))).toBe(keyOf(field('LinkedIn Profile *')));
  expect(keyOf(field('Expected salary (USD)'))).not.toBe(keyOf(field('Expected salary (INR)')));
  expect(keyOf(field('Notice period (days)'))).not.toBe(keyOf(field('Notice period (weeks)')));
  expect(keyOf(field('Will you require sponsorship to work in India?'))).not.toBe(keyOf(field('Will you require sponsorship to work in Canada?')));
  expect(keyOf(field('Name', { section: 'Reference' }))).not.toBe(keyOf(field('Name')));
  expect(keyOf(size)).toBe('text|t shirt size');
});

describe('long answers', () => {
  const about = field('Tell us about yourself', { kind: 'textarea' });
  const why = field('Why do you want to work here?', { kind: 'textarea' });
  const long = 'I build billing systems and like careful work. '.repeat(5).trim();
  const save = (f: Field, text: string, o = at()) => learn(emptyLearned(), [typed(f, text)], o);
  it('are samples, and reusable only when they fit any company', () => {
    expect(save(about, long).samples).toMatchObject([{ answer: long, company: 'Globex', source: 'user', reusable: true }]);
    expect(save(about, long).answers).toEqual({});
    expect(save(about, `${long} Globex appeals to me.`).samples[0]!.reusable).toBe(false);
    expect(save(why, long).samples[0]!.reusable).toBe(false);
    expect(save(why, 'I like Globex.').samples[0]!.reusable).toBe(false); // short, but about this company
    expect(save(field('What makes a good test?', { kind: 'textarea' }), long, at({ company: '' })).samples[0]!.reusable).toBe(false);
  });
  it('AI text I left alone is kept, but not as an example of my style', () => {
    const l = learn(emptyLearned(), [left(about, long, 'ai')], at());
    expect(l.samples).toMatchObject([{ source: 'ai' }]);
    expect(styleExamples(l, 'Tell us about yourself')).toEqual([]);
    expect(learn(emptyLearned(), [left(about, long, 'ai')], at({ submitted: false }))).toEqual(emptyLearned());
  });
  it('the closest questions are chosen as examples', () => {
    const l: Learned = { answers: {}, samples: ['Why us', 'Describe a hard project', 'Describe your team', 'Your hobbies'].map((question, i) => ({ key: question, question, answer: 'x', company: '', role: '', date: `${i}`, source: 'user', reusable: false })) };
    expect(styleExamples(l, 'Describe a project you led').map((s) => s.question)).toEqual(['Describe a hard project', 'Describe your team', 'Your hobbies']);
  });
  it('are reused on another form', () => {
    expect(withLearned([about], [{ id: about.id, do: 'needs-you', reason: '' }], save(about, long))).toMatchObject([{ do: 'fill', values: [long], source: 'learned' }]);
    expect(withLearned([why], [{ id: why.id, do: 'needs-you', reason: '' }], save(why, long))).toMatchObject([{ do: 'needs-you' }]);
  });
});

describe('using what was learned', () => {
  const p = profileSchema.parse({ links: { linkedin: 'old' }, contact: { email: 'a@example.com' } });
  const use = (l: Learned, f: Field) => { const a = withLearned([f], mapFields([f], p), l)[0]!; return a.do === 'fill' ? [a.values[0], a.source] : null; };
  it('beats the profile, unless switched off', () => {
    const l = learn(emptyLearned(), [typed(field('LinkedIn URL'), 'new', { values: ['old'], source: 'profile' })], at());
    expect(use(l, field('LinkedIn Profile'))).toEqual(['new', 'learned']);
    only(l)!.disabled = true;
    expect(use(l, field('LinkedIn Profile'))).toEqual(['old', 'profile']);
  });
  it('fits dates, numbers and length to the field, or stays out', () => {
    const start = learn(emptyLearned(), [typed(field('When could you begin?', { inputType: 'date' }), '2027-02-01')], at());
    expect(use(start, field('When could you begin?', { placeholder: 'DD/MM/YYYY' }))).toEqual(['01/02/2027', 'learned']);
    expect(use(known, field('T-shirt size', { inputType: 'number' }))).toBeNull();
    const l = learn(emptyLearned(), [typed(field('Favourite tool'), 'PostgreSQL')], at());
    expect(use(l, field('Favourite tool', { maxlength: 4 }))).toBeNull();
  });
  it('is not confused by names like "constructor"', () => expect(use(emptyLearned(), field('constructor'))).toBeNull());
});

it('export and import keep learned answers; the later answer wins; IDs are refused', () => {
  const r = parseImport(JSON.stringify(buildExport(profileSchema.parse({}), defaultSettings(), known)));
  expect(r.kind === 'export' && r.learned).toEqual(known);
  const newer = learn(known, [typed(size, 'XL')], at({ now: '2027-02-01T00:00:00Z' }));
  expect(only(mergeLearned(known, newer))!.values).toEqual(['XL']);
  expect(only(mergeLearned(newer, known))!.values).toEqual(['XL']);
  const bad = structuredClone(known); only(bad)!.values = ['4111 1111 1111 1111'];
  expect(mergeLearned(emptyLearned(), bad)).toEqual(emptyLearned());
});
