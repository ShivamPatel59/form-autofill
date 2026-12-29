import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, mockGroq, test } from './extension';

const resume = {
  contact: { firstName: 'Alex', middleName: '', lastName: 'Rivera' },
  address: { line1: '', line2: '', city: 'Pune', state: '', postalCode: '', country: '' },
  links: { portfolio: '', twitter: '', other: [] },
  summary: '', yearsExperience: '',
  work: [{ company: 'Acme', title: 'Engineer', location: '', startDate: 'Jul 2023', endDate: '', current: true, description: 'Built APIs' }],
  education: [], projects: [], skills: ['TypeScript', 'SQL'], languages: [], certifications: [],
};
/** A one-page PDF with real, extractable text. */
function makePdf(lines: string[]): Buffer {
  const stream = `BT /F1 11 Tf 14 TL 50 780 Td ${lines.map((l) => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out);
}
const pdf = {
  name: 'resume.pdf', mimeType: 'application/pdf',
  buffer: makePdf(['Alex Rivera', 'resume@example.com | +1 555 010 0199 | linkedin.com/in/alexr', 'Engineer at Acme, Jul 2023 to present', 'Built APIs in TypeScript and SQL for the billing team', 'Passport: K1234567']),
};

async function saveKey(options: Page) {
  await options.getByRole('tab', { name: 'Settings' }).click();
  await options.getByLabel('Paste your key').fill('test-key-123');
  await options.getByRole('button', { name: 'Save key' }).click();
  await expect(options.getByText('Key saved in this browser.')).toBeVisible();
  await options.getByRole('tab', { name: 'Profile' }).click();
}

test('profile edits are saved and survive a reload', async ({ options }) => {
  await options.getByLabel('First name').fill('Alex');
  await options.getByRole('button', { name: 'Add job' }).click();
  await options.getByLabel('Company').fill('Acme');
  await options.getByLabel('Skills, separated by commas').pressSequentially('Machine learning, Go');
  await options.getByRole('button', { name: 'Save profile' }).click();
  await expect(options.getByText('Profile saved.')).toBeVisible();
  await options.reload();
  await expect(options.getByLabel('First name')).toHaveValue('Alex');
  await expect(options.getByLabel('Company')).toHaveValue('Acme');
  await expect(options.getByLabel('Skills, separated by commas')).toHaveValue('Machine learning, Go');
});

test('resume parsing fills gaps, keeps my values, and saves only when I say so', async ({ context, options }) => {
  const seen = await mockGroq(context, ['{"broken":', JSON.stringify(resume)]);
  await options.getByLabel('Email').fill('mine@example.com');
  await saveKey(options);
  await options.getByLabel('Upload resume').setInputFiles(pdf);
  await options.getByRole('button', { name: 'Fill profile from resume with AI' }).click();

  await expect(options.getByLabel('First name')).toHaveValue('Alex');
  await expect(options.getByLabel('Email')).toHaveValue('mine@example.com');
  await expect(options.getByText('Kept your existing values where the resume differed: contact.email.')).toBeVisible();
  await expect(options.getByLabel('Job title')).toHaveValue('Engineer');

  // First answer was invalid, so exactly one retry.
  expect(seen).toHaveLength(2);
  expect(seen[0]!.headers.authorization).toBe('Bearer test-key-123');
  expect(seen[0]!.body.model).toBe('openai/gpt-oss-120b');
  expect(seen[0]!.body.response_format.json_schema.strict).toBe(true);

  // Contact details are read locally and never leave the browser.
  await expect(options.getByLabel('Phone', { exact: true })).toHaveValue('555 010 0199');
  await expect(options.getByLabel('LinkedIn')).toHaveValue('linkedin.com/in/alexr');
  const sent = JSON.stringify(seen.map((r) => r.body));
  expect(sent).toContain('Built APIs in TypeScript');
  for (const secret of ['resume@example.com', 'mine@example.com', '555 010', 'alexr', 'K1234567']) expect(sent).not.toContain(secret);

  // Nothing is stored until I press Save.
  const stored = () => options.evaluate(async () => (await chrome.storage.local.get('profile')).profile);
  expect(await stored()).toBeUndefined();
  await options.getByRole('button', { name: 'Save profile' }).click();
  await expect(options.getByText('Profile saved.')).toBeVisible();
  expect(await stored()).toMatchObject({ contact: { firstName: 'Alex' } });
});

test('waits out the per-minute limit, but stops at the daily one', async ({ context, options }) => {
  const seen = await mockGroq(context, [{ status: 429, headers: { 'retry-after': '1' } }, JSON.stringify(resume), { status: 429, headers: { 'retry-after': '3600' } }]);
  await saveKey(options);
  await options.getByLabel('Upload resume').setInputFiles(pdf);
  const button = options.getByRole('button', { name: 'Fill profile from resume with AI' });
  await button.click();
  await expect(options.getByLabel('First name')).toHaveValue('Alex');
  await button.click();
  await expect(options.getByText("You have reached Groq's free limit. Try again in about 60 min.")).toBeVisible();
  expect(seen).toHaveLength(3);
});

test('a scanned PDF is rejected before anything is sent', async ({ context, options }) => {
  const seen = await mockGroq(context, ['{}']);
  await saveKey(options);
  await options.getByLabel('Upload resume').setInputFiles({ ...pdf, buffer: makePdf([]) });
  await options.getByRole('button', { name: 'Fill profile from resume with AI' }).click();
  await expect(options.getByText('No text found in this PDF.')).toBeVisible();
  expect(seen).toHaveLength(0);
});

test('an Anthropic key from the old version is deleted, not sent to Groq', async ({ context, options }) => {
  await options.evaluate(() => chrome.storage.local.set({ apiKey: 'old', settings: { writingModel: 'claude-sonnet-5-6' } }));
  // The cleanup runs when the service worker starts, so stop it and wake it with a message.
  const cdp = await context.newCDPSession(options);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  const stored = () => options.evaluate(async () => {
    await chrome.runtime.sendMessage({ type: 'test-key' });
    return (await chrome.storage.local.get('apiKey')).apiKey;
  });
  await expect.poll(stored).toBeUndefined();
  await options.reload();
  await options.getByRole('tab', { name: 'Settings' }).click();
  await expect(options.getByLabel('Reading resumes and writing answers')).toHaveValue('openai/gpt-oss-120b');
});

test('a missing key gives a clear message', async ({ options }) => {
  await options.getByLabel('Upload resume').setInputFiles(pdf);
  await options.getByRole('button', { name: 'Fill profile from resume with AI' }).click();
  await expect(options.getByText('Add your Groq API key in Settings first.')).toBeVisible();
});

test('export leaves out the API key, and erase clears everything', async ({ options }) => {
  await options.evaluate(() => chrome.storage.local.set({ groqApiKey: 'test-key-123', profile: { contact: { firstName: 'Alex' } } }));
  await options.reload();
  await options.getByLabel('Upload resume').setInputFiles(pdf);
  await expect(options.getByText('Resume saved.')).toBeVisible();
  await options.getByRole('tab', { name: 'Data' }).click();
  const download = options.waitForEvent('download');
  await options.getByRole('button', { name: 'Export JSON' }).click();
  const text = await readFile(await (await download).path(), 'utf8');
  expect(text).toContain('Alex');
  expect(text).not.toContain('test-key-123');
  await options.getByRole('button', { name: 'Erase everything' }).click();
  await options.getByRole('button', { name: 'Yes, erase everything' }).click();
  await expect(options.getByText('Everything was erased.')).toBeVisible();
  expect(await options.evaluate(() => chrome.storage.local.get(null))).toEqual({});
  await options.reload();
  await expect(options.getByRole('button', { name: 'Fill profile from resume with AI' })).toBeDisabled();
});

test('popup asks for a profile before filling', async ({ context, extensionId, options }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/src/popup/index.html`);
  await expect(page.getByText('Save your name and email in options first.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fill this page' })).toBeDisabled();
  await options.evaluate(() => chrome.storage.local.set({ profile: { contact: { firstName: 'Alex', email: 'a@example.com' } } }));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Fill this page' })).toBeEnabled();
});
