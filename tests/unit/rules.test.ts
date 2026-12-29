import { describe, expect, it } from 'vitest';
import { countriesIn, countryCode } from '../../src/shared/countries';
import { datePart, formatDate, parseDate } from '../../src/shared/dates';
import type { Field } from '../../src/shared/fields';
import { chooseLocation, chooseOption } from '../../src/shared/options';
import { isHoneypotLabel, isNeverField, isSensitive } from '../../src/shared/policy';
import { profileSchema } from '../../src/shared/profile';
import { mapFields } from '../../src/shared/rules';

const profile = profileSchema.parse({
  contact: { firstName: 'Alex', middleName: 'J', lastName: 'Rivera', email: 'a@example.com', phoneCountryCode: '+91', phone: '98765' },
  address: { city: 'Pune', state: 'MH', country: 'India', postalCode: '411001' },
  links: { linkedin: 'li', github: 'gh', portfolio: 'site' },
  yearsExperience: '3',
  work: [{ company: 'Acme', title: 'Engineer', current: true, startDate: '2023-07' }, { company: 'Beta', title: 'Intern', startDate: '2022-01', endDate: '2022-06' }],
  education: [{ institution: 'State', degree: 'B.Tech', endDate: '2023' }],
  authorization: [{ country: 'India', authorized: 'yes', needsSponsorship: 'no' }, { country: 'USA', authorized: 'no', needsSponsorship: 'yes' }, { country: 'Canada', authorized: 'yes' }],
  preferences: { currency: 'INR', currentSalary: '1000000', expectedSalary: '2000000', noticePeriod: '60 days', relocation: 'Yes', jobSource: 'LinkedIn' },
  eeo: { gender: 'Decline to self-identify' },
});
const field = (label: string, over: Partial<Field> = {}): Field => ({
  id: 'x', kind: 'text', label, options: [], required: false, section: '', group: '', inputType: 'text', autocomplete: '', placeholder: '', ...over,
});
const answer = (label: string, over: Partial<Field> = {}) => {
  const a = mapFields([field(label, over)], profile)[0]!;
  return a.do === 'fill' ? a.values[0] : null;
};

describe('labels that map', () => {
  it.each([
    ['First Name *', 'Alex'], ['Your legal first name', 'Alex'], ['Surname', 'Rivera'], ['Full name✱', 'Alex Rivera'], ['Name', 'Alex Rivera'], ['Full legal name', 'Alex J Rivera'],
    ['Email Address', 'a@example.com'], ['Confirm your email', 'a@example.com'], ['Phone number', '+91 98765'], ['Mobile', '+91 98765'],
    ['LinkedIn Profile (URL)', 'li'], ['Link to your GitHub', 'gh'], ['GitHub URL', 'gh'], ['Personal website', 'site'], ['Portfolio URL (if applicable)', 'site'],
    ['City', 'Pune'], ['ZIP / Postal Code', '411001'], ['Pin code', '411001'], ['Current location', 'Pune, MH, India'], ['What is your current country of residence?', 'India'],
    ['Current company', 'Acme'], ['Current or most recent employer', 'Acme'], ['Job title', 'Engineer'], ['How many years of professional experience do you have?', '3'],
    ['How did you hear about this position?', 'LinkedIn'], ['What is your notice period?', '60 days'], ['Notice period (in days)', '60'],
    ['Expected salary', 'INR 2000000'], ['What are your salary expectations?', 'INR 2000000'], ['Current CTC (INR)', '1000000'], ['Are you willing to relocate?', 'Yes'], ['Gender', 'Decline to self-identify'],
  ])('%s', (label, value) => expect(answer(label)).toBe(value));

  it('uses autocomplete only when the label says nothing', () => {
    expect(answer('Primer nombre', { autocomplete: 'given-name' })).toBe('Alex');
    expect(answer('Last name', { autocomplete: 'given-name' })).toBe('Rivera');
  });
});

describe('labels that must be left to me', () => {
  it.each([
    'Do you have experience with GitHub?', 'How many years of experience do you have with Python?', 'Company you are applying to', 'Reference name', "Manager's email", 'Emergency contact phone',
    'Preferred name', 'Expected salary (USD)', 'Expected monthly salary', 'Desired salary (in LPA)', 'Are you willing to relocate to Berlin?', 'Why do you want to work here?',
    'Name of your university', 'Pronouns', 'Are you a veteran?', 'Have you ever been convicted of a crime?',
  ])('%s', (label) => expect(answer(label)).toBeNull());
  it('uploads and single tick boxes', () => {
    expect(answer('Resume', { kind: 'file' })).toBeNull();
    expect(answer('Name', { kind: 'checkbox' })).toBeNull();
  });
  it('a value that would be cut off', () => expect(answer('Full name', { maxlength: 5 })).toBeNull());
  it('a current job I no longer have', () => {
    const past = profileSchema.parse({ work: [{ company: 'Beta', endDate: '2022' }] });
    expect(mapFields([field('Current company')], past)[0]!.do).toBe('needs-you');
    expect(mapFields([field('Most recent company')], past)[0]).toMatchObject({ values: ['Beta'] });
  });
});

describe('work authorization needs one named country that I answered for', () => {
  it.each([
    ['Are you legally authorized to work in India?', 'yes'], ['Are you authorized to work in the US?', 'no'], ['Will you now or in the future require sponsorship to work in the United States?', 'yes'],
    ['Do you require visa sponsorship to work in India?', 'no'], ['Are you authorized to work in India without sponsorship?', 'Yes'], ['Are you authorized to work in the U.S. without sponsorship?', 'No'],
    ['Are you authorized to work in Canada?', 'yes'],
    ['Are you authorized to work in Germany?', null], ['Are you authorized to work in the country for which you applied?', null], ['Will you require sponsorship?', null],
    ['Are you authorized to work in the US or Canada?', null], ['Will you require sponsorship to work in Canada?', null], ['Are you authorized to work in Canada without sponsorship?', null],
    ['Please contact us: are you authorized to work?', null],
  ])('%s -> %s', (label, value) => expect(answer(label, { kind: 'radio' })).toBe(value));
});

it('fills repeated rows from successive entries and stops when they run out', () => {
  const s = { section: 'Work Experience' };
  const got = mapFields([field('Company', s), field('Start date month', s), field('Company', s), field('End date year', s), field('End date year', s), field('Company', s)], profile);
  expect(got.map((a) => (a.do === 'fill' ? a.values[0] : null))).toEqual(['Acme', 'July', 'Beta', null, '2022', null]);
});

it('gives the national number when the form has its own country picker', () => {
  const g = { group: 'Phone' };
  expect(mapFields([field('Country', { ...g, kind: 'combobox' }), field('Phone', g)], profile)).toMatchObject([{ values: ['India', '+91'] }, { values: ['98765'] }]);
});

describe('chooseOption', () => {
  const pick = (options: string[], ...wanted: string[]) => options[chooseOption(options, wanted)] ?? null;
  it.each([
    [['Select...', 'India', 'British Indian Ocean Territory'], 'India', 'India'], [['United States of America', 'United Kingdom'], 'USA', 'United States of America'],
    [['Canada +1', 'United States +1', 'India +91'], 'India', 'India +91'], [['Male', 'Female'], 'male', 'Male'], [['Man', 'Woman'], 'Male', 'Man'],
    [['Yes, I am', 'No, I am not', 'Not sure'], 'no', 'No, I am not'], [['Yes', "I don't wish to answer"], 'Decline to self-identify', "I don't wish to answer"],
    [['0-2 years', '3-5 years', '6+ years'], '3', '3-5 years'], [['0-2 years', '3-5 years', '6+ years'], '8', '6+ years'],
    [['Yes, without sponsorship', 'Yes, with sponsorship', 'No'], 'yes', null], [['1-3', '3-5'], '3', null], [['Canada +1', 'United States +1'], '+1', null], [['Bachelor', 'Master'], 'B.Tech', 'Bachelor'], [["Bachelor's Degree", 'MBA', "Master's Degree"], 'MBA', 'MBA'], [['High School', 'Diploma'], 'B.Tech', null], [['Select a gender', 'X'], 'Select', null],
  ])('%j with %s -> %s', (options, wanted, expected) => expect(pick(options as string[], wanted as string)).toBe(expected));
});

it('chooses a location only when the country or state agrees', () => {
  const options = ['Pune, Huila, Colombia', 'Pune, Maharashtra, India'];
  expect(chooseLocation(options, 'Pune', ['India', 'MH'])).toBe(1);
  expect(chooseLocation(['Pune, Huila, COL', 'Pune, MH, IND'], 'Pune', ['India'])).toBe(1);
  expect(chooseLocation(options, 'Pune', ['France'])).toBe(-1);
  expect(chooseLocation(options, 'Pune', [])).toBe(-1);
});

it('never makes up part of a date', () => {
  expect(parseDate('Jul 2023')).toEqual({ y: 2023, m: 7 });
  expect(parseDate('03/04/2023')).toBeNull();
  expect(formatDate('2023-07', 'date', '')).toBeNull();
  expect(formatDate('July 5, 2023', 'date', '')).toBe('2023-07-05');
  expect(formatDate('2023-07', 'text', 'MM/YYYY')).toBe('07/2023');
  expect(formatDate('2023-07', 'text', 'DD/MM/YYYY')).toBeNull();
  expect(datePart('2023', 'month')).toEqual([]);
});

it('recognises countries without tripping over ordinary words', () => {
  expect(countryCode('India (+91)')).toBe('IN');
  expect(countriesIn('Why did you contact us?')).toEqual([]);
  expect(countriesIn('Work in the UK?')).toEqual(['GB']);
});

it('never-touch, honeypot and sensitive labels', () => {
  for (const l of ['Password', 'SSN', 'Aadhaar Number', 'PAN card', 'Passport number', 'Card number', "Driver's license"]) expect(isNeverField(l, 'text', ''), l).toBe(true);
  for (const l of ['Pin code', 'Postal pin code', 'Company', 'Phone']) expect(isNeverField(l, 'text', ''), l).toBe(false);
  expect(isHoneypotLabel('Leave this field blank')).toBe(true);
  for (const l of ['Expected salary', 'Do you require sponsorship?', 'Disability status', 'I agree to the privacy policy']) expect(isSensitive(l), l).toBe(true);
  expect(isSensitive('LinkedIn')).toBe(false);
});
