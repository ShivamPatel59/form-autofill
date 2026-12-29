import { describe, expect, it } from 'vitest';
import { emptyProfile } from '../../src/shared/profile';
import { defaultSettings } from '../../src/shared/settings';
import { buildExport, parseImport } from '../../src/shared/transfer';

const formFiller = {
  _meta: { schema_version: 1 },
  personal: { first_name: 'Alex', last_name: 'Rivera', full_name: 'Alex Rivera', languages_spoken: ['English'] },
  contact: { email: 'alex@example.com', phone: '5550100', alternate_phone: '5550199' },
  education: [{ degree: 'B.Tech', institution: 'State', end_year: 2023 }, { degree: null }],
  employment: { total_experience_years: 2.5, current: { company: 'Acme', title: 'Engineer', start_date: '2023-07' }, history: [{ company: 'Beta', summary: 'APIs' }] },
  skills: { technical: ['SQL'], tools: ['SQL', 'Git'] },
  preferences: { willing_to_relocate: null, preferred_locations: ['Pune', 'Remote'] },
  compensation: { expected_ctc: 100, notice_period_negotiable: false },
  sensitive: { _note: 'x', gender: null, work_authorization: 'Citizen' },
  custom: { coding_profiles: { leetcode: 'alex' } },
};

describe('import and export', () => {
  it('round-trips an export', () => {
    const profile = emptyProfile();
    profile.contact.firstName = 'Alex';
    expect(parseImport(JSON.stringify(buildExport(profile, defaultSettings())))).toEqual({ kind: 'export', profile, settings: defaultSettings(), learned: { answers: {}, samples: [] } });
  });
  it('converts a form-filler profile', () => {
    const r = parseImport(JSON.stringify(formFiller));
    if (r.kind !== 'form-filler') throw new Error('wrong kind');
    expect(r.profile.work).toMatchObject([{ company: 'Acme', current: true }, { company: 'Beta', current: false, description: 'APIs' }]);
    expect(r.profile.education).toHaveLength(1);
    expect(r.profile.education![0]).toMatchObject({ degree: 'B.Tech', endDate: '2023' });
    expect(r.profile.skills).toEqual(['SQL', 'Git']);
    expect(r.profile.yearsExperience).toBe('2.5');
    expect(r.profile.preferences).toMatchObject({ relocation: '', locations: 'Pune, Remote', expectedSalary: '100' });
  });
  it('reports values it has no field for, instead of dropping or guessing them', () => {
    const r = parseImport(JSON.stringify(formFiller));
    if (r.kind !== 'form-filler') throw new Error('wrong kind');
    expect(r.skipped.sort()).toEqual(['compensation.notice_period_negotiable', 'contact.alternate_phone', 'custom.coding_profiles.leetcode', 'sensitive.work_authorization']);
    expect(r.profile.authorization).toEqual([]);
  });
  it.each(['nope', '[]', 'null', '{}', '{"app":"job-autofill","version":1,"profile":{"skills":"x"}}'])('rejects %s', (t) => {
    expect(() => parseImport(t)).toThrow();
  });
});
