import { z } from 'zod';

// What the AI returns for a resume. Strict mode needs every field present, so "" means absent.
// Email, phone, LinkedIn and GitHub are missing on purpose: they are read locally and never sent.
const s = z.string();
export const aiResumeSchema = z.object({
  contact: z.object({ firstName: s, middleName: s, lastName: s }),
  address: z.object({ line1: s, line2: s, city: s, state: s, postalCode: s, country: s }),
  links: z.object({
    portfolio: s, twitter: s, other: z.array(z.object({ label: s, url: s })),
  }),
  summary: s,
  yearsExperience: s,
  work: z.array(z.object({
    company: s, title: s, location: s, startDate: s, endDate: s, current: z.boolean(), description: s,
  })),
  education: z.array(z.object({
    institution: s, degree: s, field: s, startDate: s, endDate: s, grade: s, location: s,
  })),
  projects: z.array(z.object({ name: s, url: s, description: s })),
  skills: z.array(s),
  languages: z.array(z.object({ name: s, level: s })),
  certifications: z.array(z.object({ name: s, issuer: s, date: s })),
});
export type AiResume = z.infer<typeof aiResumeSchema>;
