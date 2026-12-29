import { emptyProfile, mergeProfile, profileSchema, type PartialProfile, type Profile } from './profile';
import { emptyLearned, learnedSchema, type Learned } from './learned';
import { settingsSchema, type Settings } from './settings';

export interface ExportFile { app: 'job-autofill'; version: 1; exportedAt: string; profile: Profile; settings: Settings; learned: Learned }

export const buildExport = (profile: Profile, settings: Settings, learned: Learned = emptyLearned()): ExportFile => ({
  app: 'job-autofill', version: 1, exportedAt: new Date().toISOString(), profile, settings, learned,
});

export type ImportResult =
  | { kind: 'export'; profile: Profile; settings: Settings; learned: Learned }
  | { kind: 'form-filler'; profile: PartialProfile; skipped: string[] };

export function parseImport(text: string): ImportResult {
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Error('That file is not valid JSON.'); }
  const obj = (json ?? {}) as Record<string, unknown>;
  if (obj.app === 'job-autofill') {
    const profile = profileSchema.safeParse(obj.profile);
    const settings = settingsSchema.safeParse(obj.settings ?? {});
    const learned = learnedSchema.safeParse(obj.learned ?? {}); // absent in exports made before version 0.6.0
    if (obj.version !== 1 || !profile.success || !settings.success || !learned.success) throw new Error('This export is damaged or from an incompatible version.');
    return { kind: 'export', profile: profile.data, settings: settings.data, learned: learned.data };
  }
  if (typeof obj.personal === 'object' && typeof obj.contact === 'object') return fromFormFiller(obj);
  throw new Error('Not recognised. Use a Job Autofill export or a form-filler profile.json.');
}

/** Converts form-filler's data/profile.json. Anything with a value that has no home here is reported, not dropped silently. */
export function fromFormFiller(src: Record<string, unknown>): ImportResult & { kind: 'form-filler' } {
  const used = new Set<string>();
  const raw = (path: string): unknown => {
    used.add(path);
    return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined | null)?.[k], src);
  };
  const text = (v: unknown): string => (v === null || v === undefined ? '' : Array.isArray(v) ? v.map(text).filter(Boolean).join(', ') : String(v));
  const get = (path: string) => text(raw(path));
  const yesNo = (path: string) => { const v = raw(path); return v === true ? 'Yes' : v === false ? 'No' : text(v); };
  const rows = (path: string) => ((raw(path) as Record<string, unknown>[] | null) ?? []);
  const list = (path: string) => ((raw(path) as unknown[] | null) ?? []).map(text).filter(Boolean);

  const profile: PartialProfile = {
    contact: {
      firstName: get('personal.first_name'), middleName: get('personal.middle_name'), lastName: get('personal.last_name'),
      preferredName: get('personal.preferred_name'), email: get('contact.email'), phone: get('contact.phone'),
      phoneCountryCode: get('contact.phone_country_code'), dateOfBirth: get('personal.date_of_birth'), nationality: get('personal.nationality'),
    },
    address: {
      line1: get('address.line1'), line2: get('address.line2'), city: get('address.city'), state: get('address.state'),
      postalCode: get('address.postal_code'), country: get('address.country'),
    },
    links: {
      linkedin: get('links.linkedin'), github: get('links.github'), portfolio: get('links.portfolio'), twitter: get('links.twitter'),
    },
    summary: get('application_answers.summary'),
    yearsExperience: get('employment.total_experience_years'),
    skills: [...new Set(['technical', 'programming_languages', 'frameworks', 'tools'].flatMap((k) => list(`skills.${k}`)))],
    languages: list('personal.languages_spoken').map((name) => ({ name, level: '' })),
    education: rows('education').map((e) => ({
      institution: text(e.institution), degree: text(e.degree), field: text(e.field_of_study),
      startDate: text(e.start_year), endDate: text(e.end_year), grade: text(e.grade), location: text(e.location),
    })),
    projects: rows('projects').map((p) => ({
      name: text(p.name), url: text(p.url),
      description: [text(p.summary), text(p.technologies) && `Technologies: ${text(p.technologies)}`].filter(Boolean).join('\n'),
    })),
    certifications: rows('certifications').map((c) => ({ name: text(c.name), issuer: text(c.issuer), date: text(c.year) })),
    preferences: {
      workMode: get('preferences.work_mode'), relocation: yesNo('preferences.willing_to_relocate'),
      locations: get('preferences.preferred_locations'), earliestStart: get('preferences.earliest_start_date'),
      noticePeriod: get('compensation.notice_period'), currency: get('compensation.currency'),
      currentSalary: get('compensation.current_ctc'), expectedSalary: get('compensation.expected_ctc'),
      jobSource: get('application_answers.how_did_you_hear'),
    },
    eeo: {
      gender: get('sensitive.gender'), ethnicity: get('sensitive.ethnicity'), veteran: yesNo('sensitive.veteran_status'),
      disability: yesNo('sensitive.disability'), sexualOrientation: get('sensitive.sexual_orientation'),
    },
  };

  const current = {
    company: get('employment.current.company'), title: get('employment.current.title'),
    location: get('employment.current.location'), startDate: get('employment.current.start_date'),
    endDate: '', current: true, description: '',
  };
  profile.work = [
    ...(current.company || current.title ? [current] : []),
    ...rows('employment.history').map((w) => ({
      company: text(w.company), title: text(w.title), location: text(w.location), startDate: text(w.start_date),
      endDate: text(w.end_date), current: false, description: text(w.summary),
    })),
  ];
  // The example file ships rows full of nulls; keep only rows with something in them.
  const keep = <T extends object>(r: T[]) => r.filter((row) => Object.values(row).some((v) => typeof v === 'string' && v !== ''));
  profile.work = keep(profile.work);
  profile.education = keep(profile.education!);
  profile.projects = keep(profile.projects!);
  profile.certifications = keep(profile.certifications!);

  // full_name is first + last; documents are uploaded separately.
  for (const p of ['_meta', 'documents', 'personal.full_name', 'sensitive._note']) used.add(p);
  const skipped: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (used.has(path) || v === null || v === '' || (Array.isArray(v) && !v.length)) return;
    if (typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v!)) walk(x, path ? `${path}.${k}` : k);
    else skipped.push(path);
  };
  walk(src, '');
  return { kind: 'form-filler', profile: mergeProfile(emptyProfile(), profile, true).profile, skipped };
}
