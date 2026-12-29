import { describe, expect, it } from 'vitest';
import { actionsFromKeys, AI_KEYS, fieldsForAi } from '../../src/shared/ai-match';
import type { Field } from '../../src/shared/fields';
import { chooseMany } from '../../src/shared/options';
import { isResumeLabel } from '../../src/shared/policy';
import { profileSchema } from '../../src/shared/profile';

const p = profileSchema.parse({
  contact: { firstName: 'Alex', lastName: 'Rivera', email: 'a@example.com', preferredName: 'Lex' }, address: { city: 'Pune', state: 'MH', country: 'India' }, links: { github: 'https://github.com/a' },
  yearsExperience: '3', work: [{ company: 'Acme', title: 'Engineer', current: true }], education: [{ institution: 'State', degree: 'B.Tech', endDate: '2023-05' }],
  skills: ['SQL', 'Go'], languages: [{ name: 'English' }], preferences: { expectedSalary: '1' }, eeo: { gender: 'Male' },
});
let n = 0;
const field = (label: string, over: Partial<Field> = {}): Field => ({ id: `f${++n}`, kind: 'text', label, options: [], required: false, section: '', group: '', inputType: 'text', autocomplete: '', placeholder: '', ...over });
const given = (label: string, key: string, over: Partial<Field> = {}) => {
  const f = field(label, over);
  const a = actionsFromKeys([f], new Map([[f.id, key]]), p)[0];
  return a?.do === 'fill' ? a.values[0] : null;
};

describe('a match by the AI is still checked in code', () => {
  it.each([
    ['What should we call you?', 'preferredName', 'Lex'], ['Could you share your code repository?', 'github', 'https://github.com/a'], ['How many years have you been working professionally?', 'years', null],
    ['Total number of years of full-time work experience', 'years', '3'], ['Your present base', 'location', 'Pune, MH, India'], ['Tech you know', 'skills', 'SQL, Go'], ['When did you finish university?', 'graduationDate', '2023-05'],
    ['Years of experience with Kubernetes', 'years', null], ['Years managing people', 'years', null], ['Do you use GitHub?', 'github', null], ['Which city do you want to work in?', 'city', null], ['Country of birth', 'country', null],
    ['Skills you are expert in', 'skills', null], ['Programming languages', 'languages', null], ['Your native language', 'languages', null], ["Your manager's email", 'email', null], ['High school', 'school', null],
    ['Which company are you applying to?', 'company', null], ['Anything', 'none', null], ['Anything', 'gender', null], ['Anything', 'expectedSalary', null], ['Anything', 'constructor', null],
  ])('%s as %s -> %s', (label, key, value) => expect(given(label, key)).toBe(value));

  it('checks the value against the kind of box', () => {
    expect(given('Code', 'github', { inputType: 'url' })).toBe('https://github.com/a');
    expect(given('Handle', 'preferredName', { inputType: 'url' })).toBeNull();
    expect(given('Digits', 'preferredName', { inputType: 'number' })).toBeNull();
  });
  it('uses the latest school once', () => {
    const f = [field('School'), field('Alma mater')];
    expect(actionsFromKeys(f, new Map([[f[1]!.id, 'school']]), p)).toEqual([]);
  });
});

it('offers no sensitive profile entry to the AI', () => {
  expect(Object.keys(AI_KEYS).filter((k) => /salary|sponsor|authori|gender|pronoun|hispanic|ethnic|veteran|disab|orientation|birth|national|notice|reloc|earliest/i.test(k))).toEqual([]);
});

it('sends only open, unknown, harmless questions', () => {
  const f = [
    field('Email'), field('First name'), field('What should we call you?'), field('Already answered'), field('Desired pay'), field('Any adjustments we can make for your interview?'), field('Are you a Singapore permanent resident?'), field('Pick one', { kind: 'radio', options: ['Male', 'Female'] }),
    field('Choose', { kind: 'select', section: 'Equal Employment Opportunity' }), field('I promise', { kind: 'checkbox' }), field('Portfolio file', { kind: 'file' }), field(''),
  ];
  const open = new Set(f.filter((x) => x.label !== 'Already answered').map((x) => x.id));
  expect(fieldsForAi(f, open, p).map((x) => x.label)).toEqual(['What should we call you?']);
  const lone = field('Subscribe to our newsletter');
  expect(fieldsForAi([lone], new Set([lone.id]), p)).toEqual([]);
});

it('ticks only options that are exactly on the list', () => {
  expect(chooseMany(['React Native', 'React', 'JavaScript', 'English (ENG)'], ['react', 'Java', 'English'])).toEqual([1, 3]);
});

it('recognises resume uploads', () => {
  for (const l of ['Resume/CV *', 'Upload your CV', 'Curriculum Vitae']) expect(isResumeLabel(l), l).toBe(true);
  for (const l of ['Cover Letter', 'Autofill from resume', 'Portfolio', 'Transcript']) expect(isResumeLabel(l), l).toBe(false);
});
