import type { Job } from '../content/job';

/** Which upload a letter belongs to. Kept per form tab until that tab or Chrome closes. */
export interface LetterContext { runId: string; frameId: number; fieldId: string; job: Job | null; letterTab?: number }
export interface LetterView { name: string; contact: string; title: string; company: string; url: string; hasDescription: boolean; /** What I had written before. */ text: string | null; aiOn: boolean }

export const letterKey = (tabId: number) => `letter:${tabId}`;
export const letterTextKey = (tabId: number) => `letter-text:${tabId}`;

export const wholeLetter = (body: string, name: string, company: string): string =>
  `Dear ${company ? `${company} hiring team` : 'hiring team'},\n\n${body.trim().replace(/\n+/g, '\n\n')}\n\nSincerely,\n${name}`;
