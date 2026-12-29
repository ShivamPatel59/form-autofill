import type { BrowserContext, Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, mockGroq, test } from './extension';
import { BASE, color, done, noSubmit, open, panel, press, PROFILE, saveResume, state } from './helpers';

const GREENHOUSE = {
  first_name: 'Alex', last_name: 'Rivera', email: 'alex@example.com', country: 'India +91', phone: '98765 43210', q_linkedin: 'https://linkedin.com/in/alexr',
  resume: '', cover_letter: '', q_dutch: '', q_sponsor_here: '', q_auth_us: '', q_auth_india: 'Yes', q_residence: 'India', 'school--0': 'State University', 'degree--0': "Bachelor's Degree",
  'end-month--0': 'May', 'end-year--0': '2023', gender: '', veteran_status: 'I am not a protected veteran',
};

test('Greenhouse: fills standard fields, leaves the rest, and undoes it all', async ({ context, options }) => {
  const page = await open(context, options, 'greenhouse.html');
  await page.locator('#first_name').waitFor();
  const before = await state(page);
  await press(options, page, 'popup-fill');
  await done(page);
  expect(await state(page)).toEqual(GREENHOUSE); // React's own state, not just what the inputs show
  expect(await color(page, '#email')).toBe('green');
  for (const id of ['#country', '#q_auth_india', '#q_residence']) expect(await color(page, id), id).toBe('green');
  for (const id of ['#q_auth_us', '#q_sponsor_here', '#q_dutch', '#gender']) expect(await color(page, id)).toBe('orange');
  await noSubmit(page);

  // A second Fill recognises everything it filled before, dropdowns included.
  const counts = await panel(page).innerText();
  await press(options, page, 'popup-fill');
  await expect(panel(page)).toContainText('Filling…');
  await done(page);
  expect(await panel(page).innerText()).toBe(counts);

  await panel(page).getByRole('button', { name: 'Undo fill' }).click();
  await expect(panel(page)).toContainText('Undone');
  const after = await state(page);
  const text = ['first_name', 'last_name', 'email', 'phone', 'q_linkedin', 'school--0', 'end-year--0'];
  for (const id of text) expect(after[id]).toBe(before[id]);
  // react-select has no way to go back to empty here, and the panel says so instead of pretending.
  const stuck = Object.keys(after).filter((k) => after[k] !== before[k]);
  if (stuck.length) await expect(panel(page)).toContainText(`except ${stuck.length} field`);
  await noSubmit(page);
});

test('Lever: labels that wrap the field, and the location picker', async ({ context, options }) => {
  const page = await open(context, options, 'lever.html');
  await press(options, page, 'popup-fill');
  await done(page);
  await expect(page.locator('[name=name]')).toHaveValue('Alex Rivera');
  await expect(page.locator('[name=email]')).toHaveValue('alex@example.com');
  await expect(page.locator('[name=phone]')).toHaveValue('+91 98765 43210');
  await expect(page.locator('#location-input')).toHaveValue('Pune, Maharashtra, IND');
  await expect(page.locator('#selected-location')).toHaveValue(/Maharashtra/);
  await expect(page.locator('[name=org]')).toHaveValue('Acme');
  await expect(page.locator('[name="urls[LinkedIn]"]')).toHaveValue('https://linkedin.com/in/alexr');
  await expect(page.locator('[name="urls[GitHub]"]')).toHaveValue('https://github.com/alexr');
  await expect(page.locator('[name="urls[Portfolio]"]')).toHaveValue('');
  // Authorization and sponsorship name no country, so nothing may be chosen.
  expect(await page.locator('input:checked').count()).toBe(0);
  expect(await color(page, '[name="urls[Portfolio]"]')).toBe('orange');
  await noSubmit(page);
  await press(options, page, 'popup-undo');
  await expect(panel(page)).toContainText('Undone. Your previous values are back.');
  await expect(page.locator('[name=name]')).toHaveValue('');
  await expect(page.locator('#location-input')).toHaveValue('');
});

test('Ashby: fills by label and leaves Yes/No sponsorship to me', async ({ context, options }) => {
  const page = await open(context, options, 'ashby.html');
  await press(options, page, 'popup-fill');
  await done(page);
  await expect(page.locator('#_systemfield_name')).toHaveValue('Alex Rivera');
  await expect(page.locator('#_systemfield_email')).toHaveValue('alex@example.com');
  await expect(page.getByLabel('LinkedIn Profile')).toHaveValue('https://linkedin.com/in/alexr');
  await expect(page.locator('[role=combobox]')).toHaveValue('');
  expect(await page.locator('[aria-pressed=true]').count()).toBe(0);
  expect(await color(page, '[class*=_yesno]')).toBe('orange');
  await noSubmit(page);
});

test('traps: decoys, IDs, prefilled values and unclear answers are left alone', async ({ context, options }) => {
  await saveResume(options);
  const page = await open(context, options, 'traps.html');
  await press(options, page, 'popup-fill');
  await done(page);
  const v = (id: string) => page.locator(`#${id}`).inputValue();
  expect(await v('fn')).toBe('Already here');
  expect(await v('ln')).toBe('Rivera');
  expect(await v('dob')).toBe('1999-04-05');
  expect(await v('country')).toBe('IN');
  await expect(page.locator('#li')).toHaveValue('https://linkedin.com/in/alexr'); // inside shadow DOM
  await expect(page.getByRole('radio', { name: 'Yes' })).toBeChecked();
  for (const id of ['search', 'hp1', 'hp2', 'hp3', 'hp4', 'hp5', 'ssn', 'aadhaar', 'short', 'gh_exp', 'ref', 'start', 'salary', 'stubborn']) expect(await v(id), id).toBe('');
  for (const id of ['ssn', 'aadhaar', 'hp4', 'fn']) expect(await color(page, `#${id}`), id).toBeNull();
  for (const id of ['short', 'start', 'salary', 'stubborn', 'gh_exp', 'terms', 'img']) expect(await color(page, `#${id}`), id).toBe('orange');
  expect(await page.locator('[name=g]:checked').count()).toBe(0);
  await expect(page.locator('#terms')).not.toBeChecked();
  await noSubmit(page);

  // Next: required first, which is the certification box. Answering it clears its outline.
  await panel(page).getByRole('button', { name: 'Next field that needs you' }).click();
  await expect(page.locator('#terms')).toBeFocused();
  await page.locator('#terms').check();
  await expect.poll(() => color(page, '#terms')).toBeNull();

  // Overwrite replaces my value; Undo brings it back.
  await press(options, page, 'popup-fill', true);
  await expect(page.locator('#fn')).toHaveValue('Alex');
  await done(page);
  expect(await color(page, '#ln')).toBe('green'); // still known as ours on the second run
  await press(options, page, 'popup-undo');
  await expect(page.locator('#fn')).toHaveValue('Already here');
  await expect(page.locator('#ln')).toHaveValue('');
  await expect(page.locator('#terms')).toBeChecked();
  await noSubmit(page);
});

test('a form embedded from another site is filled, with one panel on the outer page', async ({ context, options }) => {
  const page = await open(context, options, 'blank.html');
  await page.goto('http://localhost:5179/embedded.html'); // the form inside comes from 127.0.0.1, a different site
  const frame = page.frameLocator('#grnhse_iframe');
  await frame.locator('#first_name').waitFor();
  await press(options, page, 'popup-fill');
  await done(page);
  const inner = page.frames().find((f) => f.url().includes('greenhouse'))!;
  expect(await state(inner)).toEqual(GREENHOUSE);
  expect(await inner.evaluate(() => document.querySelector('[data-job-autofill]')!.shadowRoot!.querySelector('.panel'))).toBeNull();
  await noSubmit(inner);
});

test('sign-in walls stop the fill until I say otherwise', async ({ context, options }) => {
  const page = await open(context, options, 'walls.html');
  await press(options, page, 'popup-fill');
  await expect(panel(page)).toContainText('sign in or create an account');
  await expect(page.locator('#email')).toHaveValue('');
  await panel(page).getByRole('button', { name: 'Fill the other fields' }).click();
  await expect(page.locator('#email')).toHaveValue('alex@example.com');
  await expect(page.locator('#pw')).toHaveValue('');
  await noSubmit(page);
});

test('a CAPTCHA that is shown stops the fill', async ({ context, options }) => {
  const page = await open(context, options, 'lever.html?captcha');
  await press(options, page, 'popup-fill');
  await expect(panel(page)).toContainText('This page has a CAPTCHA. Only you can complete it.');
  await expect(page.locator('[name=name]')).toHaveValue('');
});

test('nothing happens on a page until I press Fill', async ({ context, options }) => {
  const page = await open(context, options, 'lever.html');
  await page.locator('[name=name]').fill('typed by me');
  await page.waitForTimeout(700);
  expect(await page.locator('[data-job-autofill]').count()).toBe(0);
});

test('resume: attached first on Lever, and what the site reads from it is corrected', async ({ context, options }) => {
  await saveResume(options);
  const page = await open(context, options, 'lever.html');
  await press(options, page, 'popup-fill');
  await done(page);
  expect(await page.evaluate(() => (window as never as { __uploads: string[] }).__uploads)).toEqual(['Alex Rivera.pdf application/pdf 70000']);
  expect(await page.locator('#resume-upload-input').evaluate(async (el: HTMLInputElement) => [...new Uint8Array(await el.files![0]!.arrayBuffer())].every((b, i) => b === i % 256))).toBe(true);
  await expect(page.locator('[name=name]')).toHaveValue('Alex Rivera');
  await expect(page.locator('[name="urls[Portfolio]"]')).toHaveValue('https://from-resume.example'); // not in my profile, so the site's value stays
  await expect.poll(() => color(page, '.resume')).toBe('green');
  await noSubmit(page);
  await press(options, page, 'popup-undo');
  await expect(panel(page)).toContainText('Undone');
  await expect(page.locator('[name=name]')).toHaveValue('');
  expect(await page.locator('#resume-upload-input').evaluate((el: HTMLInputElement) => el.files!.length)).toBe(0);
});

test('resume: Greenhouse and Ashby, once only, never as a cover letter or into an autofill tool', async ({ context, options }) => {
  await saveResume(options);
  const gh = await open(context, options, 'greenhouse.html');
  await gh.locator('#first_name').waitFor();
  await press(options, gh, 'popup-fill');
  await done(gh);
  expect(await state(gh)).toEqual({ ...GREENHOUSE, resume: 'Alex Rivera.pdf' });
  await press(options, gh, 'popup-undo');
  await expect(panel(gh)).toContainText(/except \d+ field/); // the page offers no input to clear any more
  await noSubmit(gh);

  const ashby = await open(context, options, 'ashby.html');
  await ashby.evaluate(() => { const w = window as never as { __n: number }; w.__n = 0; document.querySelector('#_systemfield_resume')!.addEventListener('change', () => { w.__n++; }); });
  for (let i = 0; i < 2; i++) { await press(options, ashby, 'popup-fill'); await ashby.waitForTimeout(300); await done(ashby); }
  await expect(ashby.getByText('Alex Rivera.pdf')).toBeVisible();
  expect(await ashby.evaluate(() => (window as never as { __n: number }).__n)).toBe(1);
  expect(await ashby.locator('#autofill').evaluate((el: HTMLInputElement) => el.files!.length)).toBe(0);
  expect(await color(ashby, '#_systemfield_name')).toBe('green');
  await noSubmit(ashby);
});

test('resume: an upload that never finishes is handed back to me', async ({ context, options }) => {
  test.setTimeout(40_000);
  await saveResume(options);
  const page = await open(context, options, 'greenhouse.html?stuck');
  await page.locator('#first_name').waitFor();
  await press(options, page, 'popup-fill');
  await expect(panel(page)).toContainText('Review everything', { timeout: 30_000 });
  expect(await color(page, '#upload-label-resume')).toBe('orange');
  await expect(panel(page)).not.toContainText('already had a value');
  await expect(page.locator('#first_name')).toHaveValue('Alex');
});

const UNUSUAL = { ...PROFILE, contact: { ...PROFILE.contact, preferredName: 'Lex' }, yearsExperience: '3', languages: [{ name: 'English', level: 'Fluent' }, { name: 'Hindi', level: 'Native' }] };
/** Stands in for the model: over-eager on purpose, so the checks in code are what is being tested. */
const eager = (body: any) => {
  const lines = (body.messages[1].content as string).split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as { field: number; question: string });
  const pick = (q: string) => (/call you/.test(q) ? 'preferredName' : /GitHub|open source/.test(q) ? 'github' : /Python/.test(q) ? 'years' : /education/.test(q) ? 'degree' : /Tongues/.test(q) ? 'languages' : 'none');
  return JSON.stringify({ fields: lines.map((l) => ({ saved: 0, field: l.field, entry: pick(l.question) })) });
};
const withKey = (options: Page) => options.evaluate(() => chrome.storage.local.set({ groqApiKey: 'test-key-123' }));

test('AI matching: fills unusual fields, sends no personal data, and asks nothing sensitive', async ({ context, options }) => {
  await withKey(options);
  const seen = await mockGroq(context, [eager]);
  const page = await open(context, options, 'unusual.html', UNUSUAL);
  await press(options, page, 'popup-fill');
  await done(page);
  const v = (id: string) => page.locator(`#${id}`).inputValue();
  expect([await v('call'), await v('open'), await v('edu')]).toEqual(['Lex', 'https://github.com/alexr', "Bachelor's Degree"]);
  expect(await page.locator('[name=l]').evaluateAll((l) => l.map((x) => (x as HTMLInputElement).checked))).toEqual([true, false, true]);
  // Wrong picks by the model are refused in code.
  for (const id of ['use', 'py', 'why', 'pay', 'visa', 'eeo']) { expect(await v(id), id).toBe(''); expect(await color(page, `#${id}`), id).toBe('orange'); }
  await expect(page.locator('#consent')).not.toBeChecked();
  await expect(panel(page)).toContainText('3 of these were matched by AI');

  expect(seen).toHaveLength(1);
  expect(seen[0]!.body.model).toBe('openai/gpt-oss-20b');
  const sent = JSON.stringify(seen[0]!.body);
  for (const secret of ['Alex', 'Rivera', 'Lex', 'example.com', '98765', 'Pune', 'India', 'Hindi"', 'State University', 'B.Tech', 'Acme', 'alexr', '2400000', '127.0.0.1']) expect(sent, secret).not.toContain(secret);
  for (const question of ['base pay', 'visa', 'option that fits', 'Group A', 'Keep me posted', 'First name']) expect(sent, question).not.toContain(question);
  const user = seen[0]!.body.messages[1].content as string;
  expect(user.match(/<\/untrusted_data>/g)).toHaveLength(1); // the page can't close the block early
  expect(user.endsWith('</untrusted_data>')).toBe(true);

  await press(options, page, 'popup-undo');
  await expect(panel(page)).toContainText('Undone. Your previous values are back.');
  expect(await page.locator('[name=l]:checked').count()).toBe(0);
  await press(options, page, 'popup-fill');
  await expect(page.locator('#call')).toHaveValue('Lex');
  expect(seen).toHaveLength(1); // remembered, no second request
  await noSubmit(page);
});

test('AI matching: what I type meanwhile wins, and Undo cancels it', async ({ context, options }) => {
  await withKey(options);
  let release = () => {};
  const page = await open(context, options, 'unusual.html', UNUSUAL);
  await context.route('https://api.groq.com/**', async (route) => {
    if (route.request().postDataJSON().response_format.json_schema.name === 'deductions') return route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: '{"fields":[]}' } }] } });
    await new Promise<void>((r) => { release = r; });
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: eager(route.request().postDataJSON()) } }] } });
  });
  const waiting = () => expect(panel(page)).toContainText('Matching the rest with AI…');
  const asked = () => context.waitForEvent('request', (r) => r.url().includes('groq'));
  let request = asked();
  await press(options, page, 'popup-fill');
  await waiting(); await request;
  await page.locator('#call').fill('Typed by me');
  await page.waitForTimeout(100); release();
  await done(page);
  await expect(page.locator('#call')).toHaveValue('Typed by me');
  await expect(page.locator('#open')).toHaveValue('https://github.com/alexr');

  await options.evaluate(() => chrome.storage.session.remove('ai-matches'));
  await press(options, page, 'popup-undo');
  await expect(panel(page)).toContainText('Undone');
  request = asked();
  await press(options, page, 'popup-fill');
  await waiting(); await request;
  await panel(page).getByRole('button', { name: 'Undo fill' }).click();
  await expect(panel(page)).toContainText('Undone');
  await page.waitForTimeout(100); release();
  await page.waitForTimeout(500);
  await expect(page.locator('#open')).toHaveValue('');
  await expect(panel(page)).toContainText('Undone');
});

test('AI matching: a missing key or a used-up limit still leaves a normal fill', async ({ context, options }) => {
  const page = await open(context, options, 'unusual.html', UNUSUAL);
  await press(options, page, 'popup-fill');
  await done(page);
  await expect(panel(page)).toContainText('Add a Groq key in options to match more fields.');
  await expect(page.locator('#fn')).toHaveValue('Alex');
  await withKey(options);
  await mockGroq(context, [{ status: 429, headers: { 'retry-after': '3600' } }]);
  await press(options, page, 'popup-fill');
  await expect(panel(page)).toContainText("AI matching didn't run. You have reached Groq's free limit.");
  expect(await color(page, '#call')).toBe('orange');
});

const WRITER = {
  ...PROFILE, summary: 'Backend engineer who likes careful billing work. Reach me at alex@example.com.', skills: ['TypeScript', 'PostgreSQL'],
  work: [{ company: 'Acme', title: 'Engineer', startDate: '2023-07', current: true, description: 'Built invoice APIs in TypeScript for 40 clients' }],
  projects: [{ name: 'Ledgerly', url: 'https://github.com/alexr/ledgerly', description: 'Double-entry ledger on PostgreSQL' }],
};
const GOOD = 'At Acme I built invoice APIs in TypeScript for 40 clients. Globex needs the same care for its ledger API, and I want to do more of that work.';
/** A stand-in writer whose first drafts break the rules in different ways. */
const writer = (drafts: Record<string, { can_answer?: boolean; answer: string }[]>) => (body: any) => {
  const user = body.messages[1].content as string;
  if (body.response_format.json_schema.name === 'matches') {
    const lines = user.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as { field: number; question: string });
    return JSON.stringify({ fields: lines.map((l) => ({ saved: 0, field: l.field, entry: /editor/.test(l.question) ? 'none' : 'write' })) });
  }
  const [, next] = Object.entries(drafts).find(([q]) => user.includes(`Question: ${q}`))!;
  return JSON.stringify({ facts_used: [], can_answer: true, ...(next.length > 1 ? next.shift()! : next[0]!) });
};
const DRAFTS = () => ({
  'Why do you want': [{ answer: GOOD }],
  'Describe a project': [{ answer: 'Ledgerly is a double-entry ledger on PostgreSQL that I built because I like careful billing work and wanted to learn.' }, { answer: 'I built Ledgerly, a double-entry ledger on PostgreSQL.' }],
  'Tell us how you have run': [{ answer: 'I have run Kubernetes clusters for 20 years.' }],
  'Tell us about a time': [{ can_answer: false, answer: '' }],
});
/** The form at .../apply, with the job description only on the page before it, like Lever. */
async function openApply(context: BrowserContext, options: Page) {
  const serve = (path: string, file: string) => context.route(`${BASE}${path}`, async (r) => r.fulfill({ contentType: 'text/html', body: await readFile(`fixtures/${file}`, 'utf8') }));
  await serve('/globex/12345', 'job-page.html');
  await serve('/globex/12345/apply', 'open-questions.html');
  return open(context, options, 'globex/12345/apply', WRITER);
}

test('written answers: blue, within limits, from my facts only', async ({ context, options }) => {
  await withKey(options);
  const seen = await mockGroq(context, [writer(DRAFTS())]);
  const page = await openApply(context, options);
  await press(options, page, 'popup-fill');
  await done(page);
  await expect(page.locator('#why')).toHaveValue(GOOD);
  await expect(page.locator('#proud')).toHaveValue('I built Ledgerly, a double-entry ledger on PostgreSQL.'); // the first draft was over 90 characters
  await expect(page.locator('#k8s')).toHaveValue(''); // both drafts claimed something I never did
  await expect(page.locator('#fail')).toHaveValue('');
  expect(await Promise.all(['#fn', '#why', '#proud', '#k8s', '#fail', '#other'].map((s) => color(page, s)))).toEqual(['green', 'blue', 'blue', 'orange', 'orange', 'orange']);
  await expect(panel(page)).toContainText('2 answered by AI, please check');
  await expect(panel(page)).toContainText("doesn't have enough for AI to answer 2 questions");

  const writing = seen.filter((s) => s.body.response_format.json_schema.name === 'answer');
  expect(writing).toHaveLength(6);
  const user = writing[0]!.body.messages[1].content as string;
  expect(user).toContain('Company: Globex');
  expect(user).toContain('Own the ledger API');
  expect(user).toContain('Built invoice APIs');
  expect(user.match(/<\/untrusted_data>/g)).toHaveLength(1);
  for (const furniture of ['Site menu', 'cookies', 'Page furniture']) expect(user).not.toContain(furniture);
  expect(writing[0]!.body.model).toBe('openai/gpt-oss-120b');
  for (const secret of ['alex@example.com', '98765', 'alexr', 'Rivera', 'Maharashtra', '2400000', '1999', 'veteran']) expect(JSON.stringify(writing.map((w) => w.body)), secret).not.toContain(secret);

  await press(options, page, 'popup-undo');
  await expect(page.locator('#why')).toHaveValue('');
  await noSubmit(page);
});

test('written answers: my typing is never interrupted or replaced, and Undo stops the writing', async ({ context, options }) => {
  await withKey(options);
  const reply = writer(DRAFTS());
  const page = await openApply(context, options);
  let writes = 0;
  await context.route('https://api.groq.com/**', async (route) => {
    const body = route.request().postDataJSON();
    if (body.response_format.json_schema.name === 'deductions') return route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: '{"fields":[]}' } }] } });
    if (body.response_format.json_schema.name === 'answer') { writes++; await new Promise((r) => setTimeout(r, 700)); }
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { content: reply(body) } }] } });
  });
  await press(options, page, 'popup-fill');
  await expect(panel(page)).toContainText('Writing answer 1 of 4 with AI…');
  await page.locator('#fail').pressSequentially('I once shipped a bug on a Friday and fixed it on Saturday.', { delay: 25 }); // the first answer arrives meanwhile
  await expect(page.locator('#why')).toHaveValue(GOOD);
  await expect(page.locator('#fail')).toHaveValue('I once shipped a bug on a Friday and fixed it on Saturday.');
  await expect(page.locator('#fail')).toBeFocused();
  await press(options, page, 'popup-undo');
  await expect(panel(page)).toContainText('Undone');
  await page.waitForTimeout(200); // a request already on its way may still land
  const at = writes;
  await page.waitForTimeout(1500);
  expect(writes).toBe(at);
  await expect(page.locator('#proud')).toHaveValue('');
  await expect(page.locator('#fail')).toHaveValue('I once shipped a bug on a Friday and fixed it on Saturday.');
});

test('written answers: the off switch, and a used-up limit', async ({ context, options }) => {
  await withKey(options);
  await options.getByRole('tab', { name: 'Settings' }).click();
  await options.getByLabel('Answer questions with AI, using my work history').uncheck();
  const seen = await mockGroq(context, [writer(DRAFTS()), { status: 429, headers: { 'retry-after': '3600' } }]);
  const page = await openApply(context, options);
  await press(options, page, 'popup-fill');
  await done(page);
  expect(seen).toHaveLength(1); // matching only
  expect(await color(page, '#why')).toBe('orange');
  await options.getByLabel('Answer questions with AI, using my work history').check();
  await press(options, page, 'popup-fill');
  await expect(panel(page)).toContainText("Some answers weren't written. You have reached Groq's free limit.");
  expect(seen).toHaveLength(2); // stopped at the first refusal
});
