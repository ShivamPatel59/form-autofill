import type { BrowserContext, Page } from '@playwright/test';
import { expect, mockGroq, test } from './extension';
import { BASE, color, done, noSubmitByExtension, open, panel, press } from './helpers';

const learned = (options: Page) => options.evaluate(async () => ((await chrome.storage.local.get('learned')).learned ?? { answers: {}, samples: [] }) as { answers: Record<string, any>; samples: any[] });
const values = async (options: Page) => Object.fromEntries(Object.values((await learned(options)).answers).map((a) => [a.label, a.values.join('; ')]));

/** A small form for a made-up company. */
const form = (company: string, extra = '') => `<!doctype html><html lang="en"><head><title>Engineer at ${company}</title></head><body><h1>Engineer</h1><form action="/sent">
  <label for="fn">First name</label><input id="fn"><label for="em">Email</label><input id="em">
  <label for="size">T-shirt size</label><select id="size"><option value="">Select</option><option>Small</option><option>Medium</option><option>Large</option></select>
  <fieldset><legend>Which shift suits you?</legend><label><input type="radio" name="s" value="1"> Early</label><label><input type="radio" name="s" value="2"> Late</label></fieldset>
  <fieldset><legend>Will you require visa sponsorship?</legend><label><input type="radio" name="v" value="1"> Yes</label><label><input type="radio" name="v" value="0"> No</label></fieldset>
  <label for="snack">Favourite snack</label><input id="snack">
  <label for="ref">Membership code</label><input id="ref">
  <label for="ssn">Social security number</label><input id="ssn">
  <label for="about">Tell us about yourself</label><textarea id="about"></textarea>
  <label for="why">Why do you want to join us?</label><textarea id="why"></textarea>
  <label><input type="checkbox" id="terms"> I agree to the terms</label>${extra}
  <button>Submit application</button></form><script src="/guard.js"></script></body></html>`;
async function openForm(context: BrowserContext, options: Page, company: string, extra = '') {
  await context.route(`${BASE}/form/${company}`, (r) => r.fulfill({ contentType: 'text/html', body: form(company, extra) }));
  return open(context, options, `form/${company}`);
}
const ABOUT = 'I build billing systems and I like work where being careful pays off. Most of my time goes into invoices, ledgers and the odd migration that nobody else wants to touch.';
const WHY = 'Moving freight means thousands of small invoices, and I have spent years making those come out right. I would like to do that where it is the main job and not an afterthought.';

test('a correction on Lever is used on a different company\'s Ashby form', async ({ context, options }) => {
  const lever = await open(context, options, 'lever.html');
  await press(options, lever, 'popup-fill');
  await done(lever);
  await lever.locator('[name="urls[LinkedIn]"]').click();
  await lever.keyboard.press('ControlOrMeta+a');
  await lever.keyboard.type('https://linkedin.com/in/corrected');
  await lever.getByRole('button', { name: /submit/i }).last().click();
  await expect.poll(() => values(options)).toEqual({ 'LinkedIn URL': 'https://linkedin.com/in/corrected' });

  const ashby = await open(context, options, 'ashby.html');
  await press(options, ashby, 'popup-fill');
  await done(ashby);
  await expect(ashby.getByLabel('LinkedIn Profile')).toHaveValue('https://linkedin.com/in/corrected');
  await expect(ashby.locator('#_systemfield_email')).toHaveValue('alex@example.com');
  await noSubmitByExtension(ashby);
});

test('answers typed by hand are kept on leaving, reused elsewhere, and deleted only on submit', async ({ context, options }) => {
  const a = await openForm(context, options, 'Globex');
  await press(options, a, 'popup-fill');
  await done(a);
  await a.locator('#size').focus();
  await a.keyboard.type('Medium');
  await a.getByRole('radio', { name: 'Late' }).check();
  await a.getByRole('radio', { name: 'No', exact: true }).check();
  for (const [id, text] of [['snack', 'Dates'], ['ref', '4111 1111 1111 1111'], ['ssn', '123-45-6789'], ['about', ABOUT], ['why', WHY]] as const) { await a.locator(`#${id}`).click(); await a.keyboard.type(text); }
  await a.locator('#terms').check();
  await a.goto('about:blank'); // left without submitting, right after the last edit
  await expect.poll(() => values(options)).toEqual({ 'T-shirt size': 'Medium', 'Which shift suits you?': 'Late', 'Favourite snack': 'Dates' });
  const raw = JSON.stringify(await options.evaluate(async () => [await chrome.storage.local.get(), await chrome.storage.session.get()]));
  for (const secret of ['4111', '123-45']) expect(raw).not.toContain(secret);
  expect((await learned(options)).samples.map((s) => [s.question, s.company, s.reusable])).toEqual([['Tell us about yourself', 'Globex', true], ['Why do you want to join us?', 'Globex', false]]);

  const b = await openForm(context, options, 'Initech');
  await press(options, b, 'popup-fill');
  await done(b);
  await expect(b.locator('#size')).toHaveValue('Medium');
  await expect(b.getByRole('radio', { name: 'Late' })).toBeChecked();
  await expect(b.locator('#snack')).toHaveValue('Dates');
  await expect(b.locator('#about')).toHaveValue(ABOUT);
  await expect(b.locator('#why')).toHaveValue('');
  expect(await b.locator('[name=v]:checked').count()).toBe(0);
  await expect(b.locator('#terms')).not.toBeChecked();
  expect(await color(b, '#size')).toBe('green');
  await noSubmitByExtension(b);

  await b.locator('#snack').fill(''); // untrusted, so it must not count as me
  await b.locator('#snack').fill('Dates');
  await b.locator('#snack').click();
  for (let i = 0; i < 5; i++) await b.keyboard.press('Backspace');
  await b.waitForTimeout(700);
  expect(await values(options)).toHaveProperty('Favourite snack');
  await b.getByRole('button', { name: 'Submit application' }).click();
  await expect.poll(() => values(options)).not.toHaveProperty('Favourite snack');
  await b.getByRole('button', { name: 'Submit application' }).click(); // a second press counts once
  await b.waitForTimeout(300);
  expect(Object.values((await learned(options)).answers).map((x) => x.timesConfirmed)).toEqual([1, 1]);
});

test('Undo takes corrections back, and closing the tab keeps what was typed', async ({ context, options }) => {
  const page = await openForm(context, options, 'Hooli');
  await press(options, page, 'popup-fill');
  await done(page);
  await page.locator('#em').click();
  await page.keyboard.type('x');
  await page.waitForTimeout(700);
  await panel(page).getByRole('button', { name: 'Undo fill' }).click();
  await expect(panel(page)).toContainText('Undone');
  await page.locator('#snack').click();
  await page.keyboard.type('Figs');
  await page.waitForTimeout(700);
  await page.close();
  await expect.poll(() => values(options)).toEqual({ 'Favourite snack': 'Figs' });
});

test('my past answers guide the style of new ones', async ({ context, options }) => {
  await options.evaluate(() => chrome.storage.local.set({ groqApiKey: 'test', learned: { answers: {}, samples: [
    { key: 'a', question: 'Why do you want to join us?', answer: 'Mail me at old@example.com. I like small teams.', company: 'Hooli', role: '', date: '2026-01-01', source: 'user', reusable: false },
    { key: 'b', question: 'Why us?', answer: 'Written by a machine.', company: '', role: '', date: '2026-01-02', source: 'ai', reusable: false },
  ] } }));
  const seen = await mockGroq(context, [(b) => (b.response_format.json_schema.name === 'matches' ? JSON.stringify({ fields: (b.messages[1].content as string).split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)).map((l) => ({ saved: 0, field: l.field, entry: /^Why/.test(l.question) ? 'write' : 'none' })) })
    : JSON.stringify({ facts_used: [], can_answer: true, answer: 'I want to work on billing.' }))]);
  const page = await openForm(context, options, 'Globex');
  await press(options, page, 'popup-fill');
  await done(page);
  await expect(page.locator('#why')).toHaveValue('I want to work on billing.');
  const user = seen.at(-1)!.body.messages[1].content as string;
  expect(user).toContain('I like small teams.');
  expect(user).not.toContain('old@example.com');
  expect(user).not.toContain('Written by a machine');
});

test('Learned answers tab: search, edit, switch off, delete', async ({ context, options }) => {
  const page = await openForm(context, options, 'Globex');
  await press(options, page, 'popup-fill');
  await done(page);
  for (const [id, text] of [['snack', 'Dates'], ['about', ABOUT]] as const) { await page.locator(`#${id}`).click(); await page.keyboard.type(text); }
  await page.getByRole('button', { name: 'Submit application' }).click();
  await options.bringToFront();
  await options.getByRole('tab', { name: 'Learned answers' }).click();
  const answer = options.getByLabel('Answer to Favourite snack');
  await expect(answer).toHaveValue('Dates');
  await expect(options.getByLabel('Answer to Tell us about yourself', { exact: true })).toHaveValue(ABOUT);
  await answer.fill('4111 1111 1111 1111');
  await answer.blur();
  await expect(options.getByRole('alert')).toContainText('Not saved');
  await expect(answer).toHaveValue('Dates');
  await answer.fill('Figs');
  await answer.blur();
  await expect.poll(() => values(options)).toEqual({ 'Favourite snack': 'Figs' });
  await options.getByLabel("Don't reuse Favourite snack").check();
  await expect.poll(async () => Object.values((await learned(options)).answers)[0].disabled).toBe(true);
  await options.getByLabel('Search').fill('zebra');
  await expect(options.getByText('No answers match your search.')).toBeVisible();
  await options.getByLabel('Search').fill('snack');
  await options.getByRole('button', { name: 'Delete Favourite snack' }).click();
  await expect.poll(() => values(options)).toEqual({});
});

test('a reworded question reuses my answer, asks Groq without showing it, and is known after I submit', async ({ context, options }) => {
  await options.evaluate(() => chrome.storage.local.set({ groqApiKey: 'test', learned: { samples: [], answers: Object.fromEntries([
    ['text|which snack do you like best', 'Which snack do you like best?', 'SecretDates'], ['text|what is your expected snack salary', 'What is your expected snack salary?', '999'], ['text|which snack did you like before', 'Which snack did you like before?', 'Figs'],
  ].map(([key, label, value]) => [key, { key, label, kind: 'text', options: [], values: [value], source: 'user', timesConfirmed: 0, timesCorrected: 0, lastUsed: '2026-01-01', firstSeenSite: '', disabled: false }])) } }));
  const seen = await mockGroq(context, [(b) => {
    const lines = (b.messages[1].content as string).split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
    const saved = lines.find((l) => l.saved)?.saved ?? 0;
    return JSON.stringify({ fields: lines.filter((l) => l.field).map((l) => ({ field: l.field, entry: 'none', saved: /snack/.test(l.question) ? saved : /code/.test(l.question) ? 7 : 0 })) });
  }]);
  const page = await openForm(context, options, 'Globex');
  await press(options, page, 'popup-fill');
  await done(page);
  await expect(page.locator('#snack')).toHaveValue('SecretDates');
  await expect(page.locator('#ref')).toHaveValue(''); // a saved number that was never offered
  await expect(panel(page)).toContainText('1 of these was matched by AI');
  const sent = JSON.stringify(seen[0]!.body);
  expect(sent).toContain('Which snack do you like best?');
  for (const s of ['SecretDates', 'snack salary', 'like before']) expect(sent, s).not.toContain(s);
  await page.getByRole('button', { name: 'Submit application' }).click();
  await expect.poll(() => values(options)).toMatchObject({ 'Favourite snack': 'SecretDates' });
});

test('forms filled by hand on a known site are learned without pressing Fill, unless switched off or signing in', async ({ context, options }) => {
  const url = 'https://jobs.lever.co/globex/1/apply';
  const serve = (extra = '') => context.route(url, (r) => r.fulfill({ contentType: 'text/html', body: form('Globex', extra).replace('/guard.js', 'about:blank') }));
  const visit = async (snack: string) => {
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForTimeout(300);
    await page.locator('#snack').click();
    await page.keyboard.type(snack);
    expect(await page.locator('[data-job-autofill]').count()).toBe(0);
    await page.goto('about:blank');
    await page.waitForTimeout(500);
  };
  await serve();
  await visit('Dates');
  await expect.poll(() => values(options)).toEqual({ 'Favourite snack': 'Dates' });
  await context.unroute(url);
  await serve('<label>Password <input type="password"></label>');
  await visit('Figs');
  expect(await values(options)).toEqual({ 'Favourite snack': 'Dates' });
  await context.unroute(url);
  await serve();
  await options.getByRole('tab', { name: 'Settings' }).click();
  await options.getByLabel('Learn from forms I fill by hand on known application sites').uncheck();
  await visit('Nuts');
  expect(await values(options)).toEqual({ 'Favourite snack': 'Dates' });
});
