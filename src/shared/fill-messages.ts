import type { Job } from '../content/job';
import type { Observation } from './learned-keys';
import type { Action, Field } from './fields';

export interface FrameReport {
  green: number; blue: number;
  /** How many of the green ones the AI matched to a profile entry. */
  matched: number;
  /** Rules are done; what the AI is doing now, in words. */
  working: string | null;
  /** Something worth telling the user, such as why the AI step didn't run. */
  note: string | null;
  /** Still waiting for the user, in page order. */
  orange: { id: string; required: boolean }[];
  /** Already had a value and was left alone. */
  kept: number;
  /** An empty cover letter upload, by field id. */
  letter: string | null;
  wall: string | null;
  busy: boolean;
  /** Dropdowns and similar that Undo could not reset. */
  notUndone?: number;
}
export interface Summary {
  runId: string;
  green: number; blue: number; matched: number; working: string | null; note: string | null; orange: number; orangeRequired: number; kept: number;
  wall: string | null; busy: boolean; undone: boolean; notUndone: number; letter: boolean;
}

/** Service worker to a page's frames. */
export type ToContent =
  | { type: 'fill'; runId: string; overwrite: boolean; force: boolean }
  | { type: 'undo' }
  | { type: 'focus-field'; id: string }
  | { type: 'attach-letter'; runId: string; id: string; name: string; base64: string }
  | { type: 'panel'; summary: Summary }
  /** Asks a frame which job its page is about. */
  | { type: 'get-job' }
  /** Answers with the last run's id, so the popup can tell whether a stored summary belongs to this page. */
  | { type: 'ping' };

/** A page's frame to the service worker. */
export type FromContent =
  | { type: 'map-fields'; runId: string; fields: Field[] }
  /** All fields on the page, and which of them are still open. */
  | { type: 'match-rest'; runId: string; fields: Field[]; open: string[] }
  /** Required fields left open, now with the choices their menus offer. */
  | { type: 'deduce'; runId: string; fields: Field[]; open: string[] }
  | { type: 'write-answer'; runId: string; field: Field }
  | { type: 'learn'; stage: 'draft' | 'leave' | 'submit'; seen: Observation[]; site: string; company: string; role: string }
  | { type: 'get-resume'; runId: string }
  | { type: 'row-counts'; runId: string }
  /** A known application site asks whether it may learn from forms filled by hand. */
  | { type: 'may-learn' }
  | { type: 'report'; runId: string; report: FrameReport }
  | { type: 'panel-next' } | { type: 'panel-undo' } | { type: 'panel-fill-anyway' } | { type: 'panel-letter' };
export type MapReply = Action[] | null;
export type MatchReply = { actions: Action[]; write: string[]; deduce: string[]; note: string | null } | null;
export type DeduceReply = { actions: Action[]; error?: string } | null;
export interface RowCounts { work: number; education: number }
export type WriteReply = { answer: string | null; error?: string } | null;
/** No reply at all means the page has changed since. */
export type AttachReply = { error?: string } | null;
export type JobReply = Job | null;
/** Bytes as base64, because extension messages are JSON. */
export type ResumeReply = { name: string; type: string; base64: string } | null;

/** Popup to the service worker. */
export type FromPopup = { type: 'popup-fill'; tabId: number; overwrite: boolean } | { type: 'popup-undo'; tabId: number };

export const summaryKey = (tabId: number) => `summary:${tabId}`;
