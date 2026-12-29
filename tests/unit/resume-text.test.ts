import { expect, it } from 'vitest';
import { prepareResume } from '../../src/shared/resume-text';

it('takes contact details out of the text and keeps them locally', () => {
  const { text, local } = prepareResume('Alex | alex.r@mail.example.com | +91 98765 43210 | https://github.com/alexr', ['https://www.linkedin.com/in/alex-r/']);
  expect(local.contact).toEqual({ email: 'alex.r@mail.example.com', phoneCountryCode: '+91', phone: '98765 43210' });
  expect(local.links).toEqual({ linkedin: 'https://www.linkedin.com/in/alex-r/', github: 'https://github.com/alexr' });
  expect(text).not.toMatch(/alex\.r|98765|alexr|alex-r/);
});

it.each(['+919876543210', '9876543210', '(555) 010-0199', '+1-555-010-0199', '98765-43210'])('removes the phone number %s', (n) => {
  const r = prepareResume(`Call ${n} today`, []);
  expect(r.text).toBe('Call [phone removed] today');
  expect(`${r.local.contact!.phoneCountryCode}${r.local.contact!.phone}`.replace(/\D/g, '')).toBe(n.replace(/\D/g, ''));
});

it.each(['Jun 2021 - Aug 2023', '2019 - 2023', '06.2021 - 08.2023', '06/2021 - 08/2023', '2021-06-01 - 2023-08-01', 'Served 10,000,000 users', 'CGPA 8.75/10'])('leaves %s alone', (t) => {
  expect(prepareResume(t, []).text).toBe(t);
});

it.each(['ABCDE1234F', '1234 5678 9012', '123-45-6789', 'K1234567'])('removes the ID number %s without treating it as a phone', (id) => {
  const r = prepareResume(`ID ${id}`, []);
  expect(r.text).toBe('ID [ID removed]');
  expect(r.local.contact!.phone).toBe('');
});

it('hides usernames in project links and restores them in the answer', () => {
  const r = prepareResume('Alex Rivera https://github.com/alexr\nTool: https://github.com/alexr/tool\nhttps://linkedin.com/in/alex-r', []);
  expect(r.text).toContain('Tool: https://github.com/USERNAME1/tool');
  expect(r.text).toContain('Alex Rivera');
  expect(r.text).not.toMatch(/alexr|alex-r/);
  expect(r.restore({ projects: [{ url: 'https://github.com/USERNAME1/tool', n: true }] })).toEqual({ projects: [{ url: 'https://github.com/alexr/tool', n: true }] });
});

it('does not mistake a project link for my GitHub profile', () => {
  expect(prepareResume('Tool: https://github.com/someorg/tool', []).local.links!.github).toBe('');
});
