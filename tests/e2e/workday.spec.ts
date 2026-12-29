import { expect, test } from './extension';
import { color, done, noSubmit, open, panel, press, PROFILE, saveResume } from './helpers';

const TWO = {
  ...PROFILE,
  work: [{ company: 'Acme', title: 'Engineer', location: 'Pune', startDate: '2023-07', current: true, description: 'Built invoice APIs' }, { company: 'Beta', title: 'Intern', location: 'Mumbai', startDate: 'Jan 2022', endDate: '2022-06', description: 'Wrote tests' }],
  education: [{ institution: 'State University', degree: 'B.Tech', startDate: '2019', endDate: '2023-05' }],
};
const read = (page: import('@playwright/test').Page) => page.evaluate(() => [...document.querySelectorAll('.rows > div')].map((r) => [
  r.querySelector('h4')!.textContent, ...[...r.querySelectorAll<HTMLInputElement>('input:not([placeholder]),textarea')].map((i) => (i.type === 'checkbox' ? i.checked : i.value)),
  ...[...r.querySelectorAll('.pick,li')].map((x) => x.textContent)]));

test('Workday-like page: adds a row per job and school, and fills dates, pickers and lists', async ({ context, options }) => {
  await saveResume(options);
  const page = await open(context, options, 'workday.html', TWO);
  await press(options, page, 'popup-fill');
  await done(page);
  expect(await read(page)).toEqual([
    ['Work Experience 1', 'Engineer', 'Acme', 'Pune', true, '7', '2023', 'Built invoice APIs'],
    ['Work Experience 2', 'Intern', 'Beta', 'Mumbai', false, '1', '2022', '6', '2022', 'Wrote tests'],
    ['Education 1', '2019', '2023', 'State University', "Bachelor's Degree"],
  ]);
  await expect(page.locator('#files')).toHaveText('Alex Rivera.pdf');
  expect(await page.evaluate(() => (window as never as { __web?: boolean }).__web)).toBeUndefined(); // other Add buttons are left alone
  await expect(panel(page)).not.toContainText('need you (');
  expect(await color(page, '#jobTitle1')).toBe('green');

  // A second Fill adds nothing and changes nothing.
  const before = await read(page);
  await press(options, page, 'popup-fill');
  await page.waitForTimeout(300);
  await done(page);
  expect(await read(page)).toEqual(before);

  await press(options, page, 'popup-undo');
  await expect(panel(page)).toContainText('3 added job or education entries stay on the page');
  await expect(page.locator('#jobTitle1')).toHaveValue('');
  await expect(page.locator('.pick')).toHaveText('Select One');
  await noSubmit(page);
});
