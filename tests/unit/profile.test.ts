import { describe, expect, it } from 'vitest';
import { emptyProfile, mergeProfile, profileSchema } from '../../src/shared/profile';

describe('mergeProfile', () => {
  it('fills empty fields and never erases with empty values', () => {
    const base = emptyProfile();
    base.contact.phone = '123';
    const r = mergeProfile(base, { contact: { firstName: 'Alex', phone: '' }, skills: [] }, true);
    expect(r.profile.contact).toMatchObject({ firstName: 'Alex', phone: '123' });
    expect(r.filled).toEqual(['contact.firstName']);
    expect(base.contact.firstName).toBe('');
  });
  it('keeps existing values and reports conflicts unless told to overwrite', () => {
    const base = emptyProfile();
    base.contact.email = 'mine@example.com';
    base.skills = ['Go'];
    const incoming = { contact: { email: 'resume@example.com' }, skills: ['Rust'] };
    const kept = mergeProfile(base, incoming, false);
    expect(kept.profile).toEqual(base);
    expect(kept.kept).toEqual(['contact.email', 'skills']);
    const replaced = mergeProfile(base, incoming, true);
    expect(replaced.profile.contact.email).toBe('resume@example.com');
    expect(replaced.profile.skills).toEqual(['Rust']);
  });
  it('does not report identical values as conflicts', () => {
    const base = emptyProfile();
    base.skills = ['Go'];
    expect(mergeProfile(base, { skills: ['Go'] }, false)).toMatchObject({ filled: [], kept: [] });
  });
});

it('upgrades an older stored profile by filling in missing fields', () => {
  const p = profileSchema.parse({ contact: { firstName: 'Alex' }, work: [{ company: 'Acme' }] });
  expect(p.work[0]).toMatchObject({ company: 'Acme', title: '', current: false });
  expect(p.eeo.gender).toBe('');
});
