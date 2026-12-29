import { z } from 'zod';

// "" means "not provided". Every field is optional from the user's point of view.
const str = z.string().default('');

export const workSchema = z.object({
  company: str, title: str, location: str, startDate: str, endDate: str,
  current: z.boolean().default(false), description: str,
});
export const educationSchema = z.object({
  institution: str, degree: str, field: str, startDate: str, endDate: str, grade: str, location: str,
});
export const projectSchema = z.object({ name: str, url: str, description: str });
export const languageSchema = z.object({ name: str, level: str });
export const certificationSchema = z.object({ name: str, issuer: str, date: str });
export const linkSchema = z.object({ label: str, url: str });
// Per country, because "authorized in India" says nothing about the US.
export const authorizationSchema = z.object({
  country: str, authorized: z.enum(['', 'yes', 'no']).default(''),
  needsSponsorship: z.enum(['', 'yes', 'no']).default(''), status: str,
});

export const profileSchema = z.object({
  contact: z.object({
    firstName: str, middleName: str, lastName: str, preferredName: str, email: str,
    phoneCountryCode: str, phone: str, dateOfBirth: str, nationality: str,
  }).prefault({}),
  address: z.object({ line1: str, line2: str, city: str, state: str, postalCode: str, country: str }).prefault({}),
  links: z.object({ linkedin: str, github: str, portfolio: str, twitter: str, other: z.array(linkSchema).default([]) }).prefault({}),
  summary: str,
  yearsExperience: str,
  work: z.array(workSchema).default([]),
  education: z.array(educationSchema).default([]),
  projects: z.array(projectSchema).default([]),
  skills: z.array(z.string()).default([]),
  languages: z.array(languageSchema).default([]),
  certifications: z.array(certificationSchema).default([]),
  authorization: z.array(authorizationSchema).default([]),
  preferences: z.object({
    workMode: str, relocation: str, locations: str, noticePeriod: str, earliestStart: str,
    currency: str, currentSalary: str, expectedSalary: str, jobSource: str,
  }).prefault({}),
  eeo: z.object({
    gender: str, pronouns: str, ethnicity: str, hispanicLatino: str, veteran: str, disability: str, sexualOrientation: str,
  }).prefault({}),
});

export type Profile = z.infer<typeof profileSchema>;
export const emptyProfile = (): Profile => profileSchema.parse({});

/** Recursive partial: what a resume or an import can contribute. */
export type PartialProfile = {
  [K in keyof Profile]?: Profile[K] extends unknown[] | string ? Profile[K] : Partial<Profile[K]>;
};

export interface MergeResult { profile: Profile; filled: string[]; kept: string[] }

const isEmpty = (v: unknown) => v === '' || v === undefined || v === null || (Array.isArray(v) && v.length === 0);

/**
 * Merge incoming values into a profile. Empty incoming values never erase anything.
 * Without `overwrite`, values that already exist win, and real conflicts are listed in `kept`.
 */
export function mergeProfile(base: Profile, incoming: PartialProfile, overwrite: boolean): MergeResult {
  const profile = structuredClone(base);
  const filled: string[] = [];
  const kept: string[] = [];
  const put = (target: Record<string, unknown>, key: string, value: unknown, path: string) => {
    if (isEmpty(value) || JSON.stringify(target[key]) === JSON.stringify(value)) return;
    if (!isEmpty(target[key]) && !overwrite) { kept.push(path); return; }
    target[key] = structuredClone(value);
    filled.push(path);
  };
  for (const [key, value] of Object.entries(incoming)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const section = (profile as unknown as Record<string, Record<string, unknown>>)[key]!;
      for (const [k, v] of Object.entries(value)) put(section, k, v, `${key}.${k}`);
    } else {
      put(profile as unknown as Record<string, unknown>, key, value, key);
    }
  }
  return { profile, filled, kept };
}
