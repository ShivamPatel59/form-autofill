import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../../dist', import.meta.url));

export const test = base.extend<{ context: BrowserContext; extensionId: string; options: Page }>({
  // Bundled Chromium: branded Chrome no longer accepts --load-extension.
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium', headless: true, args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(new URL(worker.url()).host);
  },
  options: async ({ context, extensionId }, use) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/src/options/index.html`);
    await use(page);
  },
});
export { expect } from '@playwright/test';

export type Answer = string | ((body: any) => string) | { status: number; headers?: Record<string, string> };
/** Fake Groq API. Returns the requests it saw; `answers` are the successive replies. */
export async function mockGroq(context: BrowserContext, answers: Answer[], deductions?: true) {
  const seen: { headers: Record<string, string>; body: any }[] = [];
  await context.route('https://api.groq.com/**', async (route) => {
    // Tests that aren't about required fields needn't care that they are asked about.
    if (deductions === undefined && route.request().postDataJSON()?.response_format?.json_schema?.name === 'deductions') return route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"fields":[]}' } }] } });
    seen.push({ headers: await route.request().allHeaders(), body: route.request().postDataJSON() });
    const next = answers[Math.min(seen.length, answers.length) - 1]!;
    const answer = typeof next === 'function' ? next(route.request().postDataJSON()) : next;
    if (typeof answer !== 'string') return route.fulfill({ ...answer, json: { error: { message: 'limited' } } });
    await route.fulfill({ json: { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: answer } }] } });
  });
  return seen;
}
