import { expect, mockGroq, test } from './extension';
import { BASE, color, done, noSubmit, open, panel, press, PROFILE } from './helpers';

const MENU = (id: string, label: string, options: string[]) => `<div><label id="${id}-l">${label}</label><button type="button" id="${id}" aria-haspopup="listbox" aria-labelledby="${id}-l" data-options='${JSON.stringify(options)}'>Select...</button></div>`;
const HTML = `<!doctype html><html><head><title>Engineer at Globex</title><style>.req::after { content: " *"; }</style></head><body><h1>Engineer</h1><form>
  <div><label for="fn">First name</label><input id="fn"></div><div><label for="em">Email *</label><input id="em" type="email"></div>
  <div><label for="ph">Phone *</label><input id="ph" type="tel" pattern="[0-9]{10}"></div>
  <div><label for="gh">GitHub *</label><input id="gh" type="url"></div>
  <div><label for="yr" class="req">Years of Python experience</label><input id="yr" type="number" min="0" max="50"></div>
  <div><label for="cap">Years of React experience *</label><input id="cap" type="number" max="1"></div>
  <fieldset><legend>Have you used PostgreSQL? *</legend><label><input type="radio" name="pg" value="1"> Yes</label><label><input type="radio" name="pg" value="0"> No</label></fieldset>
  <div><label for="many">Tools you have used *</label><select id="many" multiple><option>PostgreSQL</option><option>Kafka</option><option>Python</option></select></div>
  ${MENU('menu', 'Do you have experience with Python? *', ['Yes', 'No'])}
  ${MENU('visa', 'Do you require visa sponsorship? *', ['Yes', 'No'])}
  ${MENU('opt', 'Do you know Python well enough?', ['Yes', 'No'])}
  <div><label for="kafka">Main message queue *</label><input id="kafka"></div><button>Submit application</button></form><script src="/guard.js"></script>
  <script>window.opened = []; document.querySelectorAll('[aria-haspopup]').forEach((b) => b.addEventListener('click', () => {
    const old = document.getElementById(b.id + '-list'); if (old) { old.remove(); return; }
    window.opened.push(b.id);
    const ul = document.createElement('ul'); ul.id = b.id + '-list'; ul.setAttribute('role', 'listbox'); b.setAttribute('aria-controls', ul.id);
    for (const o of JSON.parse(b.dataset.options)) { const li = document.createElement('li'); li.setAttribute('role', 'option'); li.textContent = o; li.onclick = () => { b.textContent = o; ul.remove(); }; ul.append(li); }
    b.after(ul);
  }));</script></body></html>`;

test('required fields: AI works them out from my profile, with proof and the right type', async ({ context, options }) => {
  await options.evaluate(() => chrome.storage.local.set({ groqApiKey: 'test' }));
  const ANSWERS: Record<string, object> = {
    'Years of Python experience': { years_of: 'Python' }, 'Years of React experience': { years_of: 'React' }, 'Have you used PostgreSQL?': { values: ['Yes'], evidence: 'PostgreSQL' },
    'Tools you have used': { values: ['PostgreSQL', 'Kafka', 'Python'] }, 'Do you have experience with Python?': { values: ['Yes'], evidence: 'Python' }, 'Main message queue': { values: ['Kafka'], evidence: 'Python' },
  };
  const seen = await mockGroq(context, [(b) => {
    if (b.response_format.json_schema.name === 'matches') return JSON.stringify({ fields: [] });
    const lines = (b.messages[1].content as string).split('\n').filter((l) => l.startsWith('{"field"')).map((l) => JSON.parse(l));
    return JSON.stringify({ fields: lines.map((l) => ({ field: l.field, known: true, values: [], evidence: '', years_of: '', ...ANSWERS[l.question] })) });
  }], true);
  await context.route(`${BASE}/required`, (r) => r.fulfill({ contentType: 'text/html', body: HTML }));
  const page = await open(context, options, 'required', { ...PROFILE, links: { github: 'github.com/alexr' }, skills: ['PostgreSQL', 'Python'], work: [{ company: 'Acme', title: 'Engineer', startDate: '2020-01', endDate: '2023-07', description: 'Python and React APIs' }] });
  await press(options, page, 'popup-fill');
  await done(page);

  const value = (id: string) => page.locator(`#${id}`).inputValue();
  expect(await value('ph')).toBe('9876543210'); // the box allows exactly ten digits
  expect(await value('gh')).toBe('https://github.com/alexr');
  expect(await value('yr')).toBe('3');
  expect(await value('cap')).toBe(''); // 3 is over this box's maximum
  await expect(page.getByLabel('Yes')).toBeChecked();
  expect(await page.locator('#many').evaluate((s: HTMLSelectElement) => [...s.selectedOptions].map((o) => o.text))).toEqual(['PostgreSQL', 'Python']);
  await expect(page.locator('#menu')).toHaveText('Yes');
  await expect(page.locator('#visa')).toHaveText('Select...');
  expect(await value('kafka')).toBe('');
  expect(await color(page, '#menu')).toBe('blue');
  expect(await color(page, '#visa')).toBe('orange');
  expect(await page.evaluate(() => (window as never as { opened: string[] }).opened.includes('visa'))).toBe(false);
  await expect(page.locator('[role=listbox]')).toHaveCount(0);
  await expect(panel(page)).toContainText('4 answered by AI, please check');
  await expect(panel(page)).toContainText('(3 required)');

  const asked = JSON.stringify(seen.filter((s) => s.body.response_format.json_schema.name === 'deductions').map((s) => s.body));
  for (const s of ['alex@example.com', '98765', 'alexr', 'Pune', 'sponsorship', 'well enough']) expect(asked, s).not.toContain(s);
  const calls = seen.length;
  await press(options, page, 'popup-undo');
  await expect(panel(page)).toContainText('Undone');
  expect(await page.locator('#many').evaluate((s: HTMLSelectElement) => s.selectedOptions.length)).toBe(0);
  expect(await value('yr')).toBe('');
  await press(options, page, 'popup-fill');
  await done(page);
  expect(await value('yr')).toBe('3');
  expect(seen.length).toBe(calls); // remembered, so filling again is free
  await noSubmit(page);
});
