import { describe, expect, it } from 'vitest';
import { factsFrom } from '../../src/background/write-answer';
import { limitsOf, problemsWith } from '../../src/shared/answer-check';
import { profileSchema } from '../../src/shared/profile';

const src = {
  facts: 'Engineer, Acme, 2023-07 to present. Built invoice APIs in TypeScript and Node.js for 40 clients.\nSkills: PostgreSQL, CI/CD', question: 'Why Globex?', company: 'Globex', title: 'Backend Engineer',
  job: 'Backend Engineer Globex. Run billing on Kubernetes. Team of 12. Ledger API.',
};
const ok = (a: string) => problemsWith(a, src, {});

describe('invented facts', () => {
  it.each([
    'At Acme I built invoice APIs in TypeScript for 40 clients.', "I've used PostgreSQL since July 2023, and I'd like to learn Kubernetes.", 'Globex runs billing on Kubernetes, which I want to learn. The team of 12 suits me.',
    "Acme's API work and CI/CD taught me care.", 'I worked with Node and TypeScript.', 'My work at Acme is close to what the Backend Engineer role at Globex needs.',
  ])('accepts: %s', (a) => expect(ok(a)).toEqual([]));
  it.each([
    ['I have run Kubernetes in production.', 'Kubernetes'], ['I worked at Google.', 'Google'], ['I built APIs for 400 clients.', '400'], ['I led a team of 12.', '12'], ['I have ten years of experience.', 'ten'], ['My experience with GraphQL helps.', 'GraphQL'], ['We won the Webby.', 'Webby'],
  ])('rejects: %s', (a, word) => expect(ok(a).join()).toContain(word));
  it.each(['Hello [Company]', 'See https://x.example', 'Write to a@b.example', '', '<b>Hi</b>'])('rejects placeholders, links and blanks: %s', (a) => expect(ok(a)).not.toEqual([]));
});

it('reads limits from the question and the field', () => {
  expect(limitsOf('Why us? (max 200 words)')).toEqual({ words: 200 });
  expect(limitsOf('In 150 words or less, why us?', 5000)).toEqual({ characters: 5000, words: 150 });
  expect(limitsOf('Answer in 100-200 words max')).toEqual({ words: 200 });
  expect(limitsOf('Up to 1,000 characters', 2000)).toEqual({ characters: 1000 });
  expect(limitsOf('Write at least 100 words')).toEqual({});
  expect(problemsWith('one two three', src, { words: 2 })).toHaveLength(1);
  expect(problemsWith('one two three', src, { characters: 5 })).toHaveLength(1);
});

it('leaves private details out of the facts', () => {
  const facts = factsFrom(profileSchema.parse({
    contact: { firstName: 'Alex', lastName: 'Rivera', email: 'a@example.com', phone: '98765 43210', dateOfBirth: '1999-04-05' }, address: { city: 'Pune' }, links: { linkedin: 'https://linkedin.com/in/alexr' },
    summary: 'Engineer. Call +91 98765 43210 or a@example.com, linkedin.com/in/alexr', work: [{ company: 'Acme', title: 'Engineer', location: 'Mumbai', startDate: '2023-07', current: true, description: 'Cut costs 30%' }],
    projects: [{ name: 'Ledgerly', url: 'https://github.com/alexr/ledgerly' }], preferences: { expectedSalary: '2400000' }, eeo: { gender: 'Male' }, authorization: [{ country: 'India', authorized: 'yes' }],
  }));
  expect(facts).toContain('Engineer, Acme, 2023-07 to present. Cut costs 30%');
  for (const s of ['Alex', 'Rivera', '98765', 'example.com', 'alexr', 'Pune', 'Mumbai', '1999', '2400000', 'Male', 'India']) expect(facts, s).not.toContain(s);
});
