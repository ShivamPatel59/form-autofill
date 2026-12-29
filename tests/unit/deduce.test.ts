import { describe, expect, it } from 'vitest';
import { checked, yearsWith, type Deduction } from '../../src/background/deduce';
import { factsFrom } from '../../src/background/write-answer';
import { deducible } from '../../src/shared/ai-match';
import { candidates } from '../../src/shared/field-type';
import type { Field } from '../../src/shared/fields';
import { profileSchema } from '../../src/shared/profile';
import { mapFields } from '../../src/shared/rules';

const field = (label: string, over: Partial<Field> = {}): Field => ({ id: label, kind: 'text', label, options: [], required: true, section: '', group: '', inputType: 'text', autocomplete: '', placeholder: '', ...over });

describe('values suit the box they go into', () => {
  it.each([
    ['24,00,000', { inputType: 'number' }, ['2400000']], ['3+ years', { inputType: 'number', label: 'Years of experience' }, ['3']], ['2.5', { inputType: 'number', label: 'Years with Go' }, ['2.5', '2']],
    ['60 days', { inputType: 'number', label: 'Notice in months' }, []], ['Python', { inputType: 'number' }, []], ['Rs. 5', { inputMode: 'numeric' }, []],
    ['github.com/alexr', { inputType: 'url' }, ['https://github.com/alexr']], ['Alex', { inputType: 'url' }, []], ['Alex', { inputType: 'email' }, []],
    ['+91 98765 43210', { inputType: 'tel', maxlength: 10 }, ['9876543210']], ['+91 98765 43210', { inputType: 'tel' }, ['+91 98765 43210', '+919876543210', '919876543210', '9876543210']],
    ['5 April 1999', { inputType: 'date' }, ['1999-04-05']], ['1999-04', { inputType: 'date' }, []], ['05/04/1999', { placeholder: 'DD/MM/YYYY' }, ['05/04/1999']], ['1999-04-05', { placeholder: 'MM/DD/YYYY' }, ['04/05/1999']],
    ['Hello', { maxlength: 3 }, []], ['Hi', { minlength: 5 }, []],
  ] as [string, Partial<Field>, string[]][])('%s in %o', (value, over, want) => expect(candidates(value, field('Value', over))).toEqual(want));
});

const p = profileSchema.parse({
  contact: { firstName: 'Alex' }, skills: ['PostgreSQL', 'Node.js', 'C++'], languages: [{ name: 'English', level: 'fluent' }],
  work: [{ company: 'Acme', title: 'Engineer', startDate: '2023-01', endDate: '2025-07', description: 'Built APIs in Python and React.' }, { company: 'Beta', title: 'Intern', startDate: '2022-07', endDate: '2023-04', description: 'Python scripts.' }],
  education: [{ institution: 'State University', degree: 'B.Tech', field: 'Computer Science', endDate: '2022-05' }, { institution: 'Other', degree: 'M.Tech', endDate: '2099-05' }],
});
const facts = factsFrom(p);
const said = (over: Partial<Deduction>): Deduction => ({ known: true, values: [], evidence: '', years_of: '', ...over });
const got = (f: Field, d: Partial<Deduction>, saved?: string) => { const a = checked(f, said(d), facts, p, saved); return a?.do === 'fill' ? a.values : null; };
const yn = { kind: 'radio' as const, options: ['Yes', 'No'] };

describe('years are calculated here from my job dates', () => {
  it('counts overlapping jobs once', () => { expect(yearsWith('Python', p)).toBe(3); expect(yearsWith('React', p)).toBe(2.5); expect(yearsWith('Rust', p)).toBeNull(); expect(yearsWith('', p)).toBe(3); });
  it.each([
    ['How many years of React experience do you have?', { inputType: 'number' }, { years_of: 'React', values: ['9'] }, ['2']],
    ['Years of experience with Python', { kind: 'select', options: ['0-1', '1-2', '2-4', '5+'] }, { years_of: 'Python' }, ['2-4']],
    ['Do you have 3+ years of Python experience?', yn, { years_of: 'Python', values: ['Yes'] }, ['Yes']],
    ['Do you have 5+ years of Python experience?', yn, { years_of: 'Python', values: ['Yes'] }, null],
    ['Years of Rust experience', {}, { years_of: 'Rust', values: ['4'] }, null],
    ['Years of Rust experience', {}, { years_of: 'Python', values: ['4'] }, null],
    ['Years of experience managing people', {}, { years_of: 'total' }, null],
    ['Do you have at least 2 years of professional experience?', yn, { years_of: 'total' }, ['Yes']],
  ] as [string, Partial<Field>, Partial<Deduction>, string[] | null][])('%s', (label, over, d, want) => expect(got(field(label, over), d)).toEqual(want));
});

describe('an AI answer is used only with proof from my profile', () => {
  const pg = 'Do you have experience with PostgreSQL?';
  it('yes needs evidence that names the thing asked about', () => {
    expect(got(field(pg, yn), { values: ['Yes'], evidence: 'Skills: PostgreSQL' })).toEqual(['Yes']);
    expect(got(field('Do you have experience with Kafka?', yn), { values: ['Yes'], evidence: 'Skills: PostgreSQL' })).toBeNull();
    expect(got(field(pg, yn), { values: ['Yes'], evidence: 'Ten years of PostgreSQL' })).toBeNull();
    expect(got(field(pg, yn), { known: false, values: ['Yes'], evidence: 'Skills: PostgreSQL' })).toBeNull();
  });
  it('never a no, an invented level, two choices or something not offered', () => {
    expect(got(field(pg, yn), { values: ['No'], evidence: 'Skills: PostgreSQL' })).toBeNull();
    expect(got(field('PostgreSQL proficiency', { kind: 'select', options: ['Beginner', 'Expert'] }), { values: ['Expert'], evidence: 'PostgreSQL' })).toBeNull();
    expect(got(field('English level', { kind: 'select', options: ['Basic', 'Fluent'] }), { values: ['Fluent'], evidence: 'English (fluent)' })).toEqual(['Fluent']);
    expect(got(field(pg, yn), { values: ['Yes', 'No'], evidence: 'PostgreSQL' })).toBeNull();
    expect(got(field(pg, yn), { values: ['Maybe'], evidence: 'PostgreSQL' })).toBeNull();
  });
  it('ticks only options my profile names', () => expect(got(field('Which have you used?', { kind: 'checkgroup', options: ['PostgreSQL', 'Kafka', 'C++', 'C'] }), { values: ['PostgreSQL', 'Kafka', 'C++', 'C'] })).toEqual(['PostgreSQL', 'C++']));
  it('degree options must be the same level', () => {
    const deg = field('Degree', { kind: 'select', options: ['Bachelors', 'Masters'] });
    expect(got(deg, { values: ['Bachelors'], evidence: 'B.Tech' }, 'B.Tech')).toEqual(['Bachelors']);
    expect(got(deg, { values: ['Masters'], evidence: 'B.Tech' }, 'B.Tech')).toBeNull();
  });
  it('short text can’t bring in new facts or the wrong type', () => {
    expect(got(field('Most used database'), { values: ['PostgreSQL'], evidence: 'PostgreSQL' })).toEqual(['PostgreSQL']);
    expect(got(field('Most used database'), { values: ['Oracle'], evidence: 'PostgreSQL' })).toBeNull();
    expect(got(field('Team size', { inputType: 'number' }), { values: ['PostgreSQL'], evidence: 'PostgreSQL' })).toBeNull();
  });
});

it('asks only about required, harmless questions that facts can answer', () => {
  const fs = [field('Main database'), field('Optional tool', { required: false }), field('Expected salary in Python', { kind: 'select', options: ['1'] }), field('Are you at least 18 years old?', yn), field('Do you need visa sponsorship?', yn), field('Are you willing to travel?', yn), field('Rate your Python from 1 to 5'), field('Which databases?', { kind: 'multiselect', options: ['PostgreSQL'] }), field('Reference name', { section: 'References' })];
  expect(deducible(fs, new Set(fs.map((f) => f.id)), p).map((x) => x.field.label)).toEqual(['Main database', 'Which databases?']);
});
it('highest education ignores a degree that isn’t finished', () => expect(mapFields([field('Highest level of education', { kind: 'select', options: ["Bachelor's", "Master's"] })], p)[0]).toMatchObject({ do: 'fill', values: ['B.Tech'] }));
it('compares a country in the question with the one I live in', () => {
  const me = profileSchema.parse({ address: { country: 'India' } });
  const ask = (l: string, who = me) => { const a = mapFields([field(l, yn)], who)[0]!; return a.do === 'fill' ? a.values[0] : a.do; };
  expect(['Are you currently based out of the Netherlands?', 'Do you live in India?', 'Are you based in Pune, India?', 'Are you based in EMEA?'].map((l) => ask(l))).toEqual(['No', 'Yes', 'needs-you', 'needs-you']);
  expect(ask('Do you live in India?', profileSchema.parse({}))).toBe('needs-you');
});
