import type { BrowserContext, Page } from '@playwright/test';
import { expect, mockGroq, test } from './extension';
import { BASE, color, done, noSubmit, open, panel, press, PROFILE, saveResume, state } from './helpers';

const BODY = 'At Acme I work as an engineer.\n\nThe billing work at Globex suits me.';
const reply = (answer: string, can_answer = true) => (b: any) => (b.response_format.json_schema.name === 'matches' ? JSON.stringify({ fields: [] }) : JSON.stringify({ facts_used: [], can_answer, answer }));
const form = (accept: string) => `<!doctype html><html><head><title>Engineer at Globex</title><script type="application/ld+json">{"@type":"JobPosting","title":"Engineer","description":"${"Run billing. ".repeat(30)}","hiringOrganization":{"name":"Globex"}}</script></head><body><form>
  <label for="fn">First name</label><input id="fn"><div><label for="cv">Resume</label><input type="file" id="cv"></div><div><label for="cl">Cover letter</label><input type="file" id="cl" accept="${accept}"></div>
  <button>Submit application</button></form><script src="/guard.js"></script></body></html>`;
async function openForm(context: BrowserContext, options: Page, accept = '.pdf') {
  await context.route(`${BASE}/letter-form`, (r) => r.fulfill({ contentType: 'text/html', body: form(accept) }));
  return open(context, options, 'letter-form');
}
const draft = async (context: BrowserContext, page: Page) => {
  const opened = context.waitForEvent('page');
  await panel(page).getByRole('button', { name: 'Draft a cover letter' }).click();
  return opened;
};
const fileIn = (page: Page, id: string) => page.locator(id).evaluate(async (el: HTMLInputElement) => (el.files![0] ? { name: el.files![0].name, type: el.files![0].type, start: (await el.files![0].text()).slice(0, 5) } : null));

test('cover letter: drafted on request, edited by me, attached as a PDF, undone', async ({ context, options }) => {
  await options.evaluate(() => chrome.storage.local.set({ groqApiKey: 'test' }));
  await saveResume(options);
  const seen = await mockGroq(context, [reply(BODY)]);
  const page = await openForm(context, options);
  await press(options, page, 'popup-fill');
  await done(page);
  expect(await color(page, '#cl')).toBe('orange');
  expect(seen.filter((s) => s.body.response_format.json_schema.name === 'answer')).toEqual([]); // nothing is drafted until I ask

  const letter = await draft(context, page);
  const text = letter.getByLabel(/^Letter\./);
  await expect(text).toHaveValue(`Dear Globex hiring team,\n\n${BODY}\n\nSincerely,\nAlex Rivera`);
  const sent = JSON.stringify(seen.at(-1)!.body);
  expect(sent).toContain('Run billing');
  for (const s of ['alex@example.com', '98765', 'alexr', 'Rivera', 'Pune', '2400000']) expect(sent, s).not.toContain(s);
  await text.fill(`${await text.inputValue()} (edited)`);
  await letter.reload();
  await expect(text).toHaveValue(/\(edited\)$/); // kept, and no second draft
  expect(seen.filter((s) => s.body.response_format.json_schema.name === 'answer')).toHaveLength(1);

  const saving = letter.waitForEvent('download');
  await letter.getByRole('button', { name: 'Download PDF' }).click();
  const saved = await saving;
  expect(saved.suggestedFilename()).toBe('Alex Rivera - Cover Letter - Globex.pdf');
  if (process.env.LETTER_OUT) { await saved.saveAs(`${process.env.LETTER_OUT}/letter.pdf`); await letter.screenshot({ path: `${process.env.LETTER_OUT}/page.png`, fullPage: true }); }

  await letter.getByRole('button', { name: 'Attach to the form' }).click();
  await expect(letter.getByRole('status')).toContainText('Attached.');
  expect(await fileIn(page, '#cl')).toEqual({ name: 'Alex Rivera - Cover Letter - Globex.pdf', type: 'application/pdf', start: '%PDF-' });
  expect((await fileIn(page, '#cv'))!.name).toBe('Alex Rivera.pdf');
  expect(await color(page, '#cl')).toBe('green');
  await expect(panel(page).getByRole('button', { name: 'Draft a cover letter' })).toHaveCount(0);

  await press(options, page, 'popup-undo');
  await expect(panel(page)).toContainText('Your previous values are back');
  expect(await fileIn(page, '#cl')).toBeNull();
  await letter.getByRole('button', { name: 'Attach to the form' }).click();
  await expect(letter.getByRole('status')).toContainText('The form has changed');
  expect(await fileIn(page, '#cl')).toBeNull();
  await noSubmit(page);
});

test('cover letter: an invented draft is refused, and a form that takes no PDF says so', async ({ context, options }) => {
  await options.evaluate(() => chrome.storage.local.set({ groqApiKey: 'test' }));
  await mockGroq(context, [reply('I worked at Google for 9 years.')]);
  const page = await openForm(context, options, '.docx');
  await press(options, page, 'popup-fill');
  await done(page);
  const letter = await draft(context, page);
  await expect(letter.getByRole('status')).toContainText("couldn't write this using only facts");
  await expect(letter.getByRole('button', { name: 'Attach to the form' })).toBeDisabled(); // only a greeting so far
  await letter.getByLabel(/^Letter\./).fill('My own words 😀');
  await expect(letter.getByRole('alert')).toContainText('😀');
  await letter.getByLabel(/^Letter\./).fill('My own words');
  await letter.getByRole('button', { name: 'Attach to the form' }).click();
  await expect(letter.getByRole('status')).toContainText("didn't take the PDF");
  expect(await fileIn(page, '#cl')).toBeNull();
  await noSubmit(page);
});

test('cover letter: Greenhouse, which removes the input, with AI writing switched off', async ({ context, options }) => {
  await options.evaluate(() => chrome.storage.local.set({ settings: { writeAnswers: false } }));
  await saveResume(options);
  const page = await open(context, options, 'greenhouse.html', PROFILE);
  await page.locator('#first_name').waitFor();
  await press(options, page, 'popup-fill');
  await done(page);
  const letter = await draft(context, page);
  await expect(letter.getByText('AI writing is switched off')).toBeVisible();
  await letter.getByLabel(/^Letter\./).fill('I wrote this myself.');
  await letter.getByRole('button', { name: 'Attach to the form' }).click();
  await expect(letter.getByRole('status')).toContainText('Attached.');
  expect((await state(page)).cover_letter).toMatch(/^Alex Rivera - Cover Letter.*\.pdf$/);
  expect((await state(page)).resume).toBe('Alex Rivera.pdf');
  await noSubmit(page);
});
