import type { BrowserContext, Frame, Page } from '@playwright/test';
import { expect } from './extension';

export const BASE = 'http://127.0.0.1:5179';
export const PROFILE = {
  contact: { firstName: 'Alex', lastName: 'Rivera', email: 'alex@example.com', phoneCountryCode: '+91', phone: '98765 43210', dateOfBirth: '1999-04-05' },
  address: { city: 'Pune', state: 'Maharashtra', country: 'India' },
  links: { linkedin: 'https://linkedin.com/in/alexr', github: 'https://github.com/alexr' },
  work: [{ company: 'Acme', title: 'Engineer', startDate: '2023-07', current: true }],
  education: [{ institution: 'State University', degree: 'B.Tech', endDate: '2023-05' }],
  authorization: [{ country: 'India', authorized: 'yes', needsSponsorship: 'no' }],
  preferences: { currency: 'INR', expectedSalary: '2400000', earliestStart: '2027-02', relocation: 'Yes' },
  eeo: { veteran: 'I am not a protected veteran' },
};

/** Sends the same message as the popup's button, for the tab under test. */
export async function press(options: Page, page: Page, type: 'popup-fill' | 'popup-undo', overwrite = false) {
  const url = page.url();
  await options.evaluate(async ({ type, overwrite, url }) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === url || t.pendingUrl === url) ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]!;
    await chrome.runtime.sendMessage({ type, overwrite, tabId: tab.id });
  }, { type, overwrite, url });
}
export async function open(context: BrowserContext, options: Page, path: string, profile: object = PROFILE) {
  await options.evaluate((p) => chrome.storage.local.set({ profile: p }), profile);
  const page = await context.newPage();
  await page.goto(`${BASE}/${path}`);
  return page;
}
export const panel = (page: Page) => page.locator('[data-job-autofill] .panel');
export const done = (page: Page) => expect(panel(page)).toContainText('Review everything, then submit it yourself.', { timeout: 15_000 });
/** Colour of the outline drawn around an element, or null. */
export const color = (scope: Page | Frame, selector: string) => scope.evaluate((sel) => {
  const r = document.querySelector(sel)!.getBoundingClientRect();
  const x = r.left + Math.min(r.width / 2, 10), y = r.top + r.height / 2;
  const marks = [...document.querySelector('[data-job-autofill]')!.shadowRoot!.querySelectorAll<HTMLElement>('.mark')];
  return marks.find((m) => { const b = m.getBoundingClientRect(); return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; })?.dataset.color ?? null;
}, selector);
export const noSubmit = async (scope: Page | Frame) => expect(await scope.evaluate(() => (window as never as { __submits: string[] }).__submits)).toEqual([]);
export const state = (scope: Page | Frame) => scope.evaluate(() => (window as never as { __state: Record<string, string> }).__state);

/** Same check, under a name that is clear in tests where I press Submit myself later on. */
export const noSubmitByExtension = noSubmit;

export const saveResume = (options: Page, name = 'Alex Rivera.pdf', type = 'application/pdf') => options.evaluate(({ name, type }) => new Promise<void>((resolve, reject) => {
  const req = indexedDB.open('job-autofill', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('files');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const data = new Uint8Array(70_000).map((_, i) => i % 256).buffer; // larger than one encoding chunk
    const tx = req.result.transaction('files', 'readwrite');
    tx.objectStore('files').put({ name, type, size: data.byteLength, savedAt: '', data }, 'resume');
    tx.oncomplete = () => { req.result.close(); resolve(); };
  };
}), { name, type });
