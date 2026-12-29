# Form Autofill (personal)

A Chrome extension that fills job applications from my own profile and past answers, using a free AI model on Groq for what it can't map. It never submits anything.

**Status:** version 1.2. Standard fields are filled by fixed rules, your resume is attached, AI matches unusual questions to your profile, and AI writes answers to open questions. It learns from what you type and correct. Workday support is basic and has only been tested on an imitation page, not a real Workday form.

## Install

1. `npm install`, then `npm run build`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose this project's `dist` folder.
4. After any rebuild, click the reload icon on the extension's card.

Needs Chrome 123 or later.

## Add your API key

1. Create a free key at [console.groq.com/keys](https://console.groq.com/keys).
2. In your Groq account's **Data Controls** settings, opt out of data retention if you want none of your requests logged.
3. In the extension's options, open **Settings**, paste the key and click **Save key**.
4. Click **Test key and models**. It uses no tokens.

The key is stored only in this browser (`chrome.storage.local`), unencrypted, and is never exported. It is sent only to `api.groq.com`.

The free plan allows roughly 100 requests a day and 8,000 tokens a minute per model. If the per-minute limit is hit, the extension waits and continues. At the daily limit it stops and tells you.

## Set up your profile

1. In options, on the **Profile** tab, upload your resume and click **Fill profile from resume with AI**.
2. Check the highlighted fields, edit anything, and click **Save profile**. Nothing is stored before that.
3. Add what a resume doesn't hold: work authorization per country, preferences, and any equal opportunity answers you want filled.

To share nothing with Groq, skip step 1 and type your profile, or import one on the **Data** tab.

## Fill an application

1. Open the application form and click the extension's icon, then **Fill this page**. Or press `Alt+Shift+F` (`Option+Shift+F` on a Mac). Change the shortcut at `chrome://extensions/shortcuts`.
2. Check the outlines. **Green** came from your profile or an answer you gave before. **Dashed green** also came from your profile, but AI chose which entry fits, so check it. **Blue** was written by AI, so read it before you submit. **Orange** needs you.
3. Use **Next field that needs you** to jump through the orange ones, required fields first.
4. Review everything, then submit it yourself. On a form with several steps, press Fill again on each step.

- **Resume:** the file saved in options is attached first. Many sites upload it the moment it is attached, before you submit. If the site then fills fields from it, your profile's values replace the ones it got wrong. Cover letters are left to you.
- **Written answers:** open questions such as "Why do you want to work here?" are answered one at a time, up to 6 per form. The free limit allows roughly two a minute, so several can take a few minutes. You can type elsewhere meanwhile, and anything you type is kept. If your profile doesn't hold the answer, the question stays orange. The more detail in your work and project descriptions, the better the answers. Turn this off in Settings.
- Fields that already have a value are kept, unless you tick **Overwrite existing values** in the popup. Attached files and ticked lists are always kept.
- **Undo fill** puts your previous values back. Some dropdowns can't be emptied again; the panel says how many.
- If the page shows a CAPTCHA or a sign-in form, filling stops and says so. **Fill the other fields** continues without touching the CAPTCHA or password.
- Work authorization and sponsorship are filled only when the question names one country that is in your profile.

## Required fields

After the fixed rules and AI matching, AI looks at the required fields that are still empty and answers those your work history, education, skills or languages settle. They are outlined in blue; check them.

- **Proof needed:** each answer must be backed by words in your profile, checked by the extension itself. It never answers "No", never picks a skill level your profile doesn't state, and never ticks a tool you haven't listed.
- **Years with a tool** are calculated on your computer from the dates of jobs whose title or description names it, rounded down. That assumes you used it for the whole job, so correct it if not.
- **Still yours:** work authorization, visa, salary, notice period, age, equal opportunity, consent boxes, and what you're willing to do or prefer, unless they are in your profile or you answered them before.
- **The right kind of value:** before typing, each value is checked against the box: number, date, email, link, phone, length, minimum, maximum and pattern. It is rewritten to fit where that is safe, such as "24,00,000" to 2400000, and otherwise the field is left for you.

To get more fields filled, name your tools in your job descriptions and skills, and complete your profile.

## Cover letters

When a form has an empty cover letter upload, the panel shows **Draft a cover letter** after you press Fill. It opens a page beside the form with an AI draft based only on your profile and the job description.

1. Read and edit the letter. It goes out under your name.
2. Click **Attach to the form**, or **Download PDF** to keep a copy.
3. Check the form and submit it yourself.

Your text is kept until you close the form's tab or Chrome. The PDF uses one simple font for Latin letters: emoji and scripts such as Devanagari can't be shown, and the page tells you if there are any. Uploads that ask for a resume and cover letter in one file, or don't accept PDFs, are left to you.

## Workday and repeating sections

- **Workday:** sign in yourself, then press Fill on each step. The extension never presses "Save and Continue".
- **Job and education rows:** if a form has "Add" buttons for these, Fill adds one row per entry in your profile, up to 6 of each. Undo empties the added rows but leaves them on the page.
- Skills pickers that take several values, and Add buttons for websites, languages or certificates, are left to you.

## What it learns

After you press Fill on a page, the extension remembers what you type or change there, and uses it on the next form.

On Greenhouse, Lever, Ashby, Workday, Workable, iCIMS, SmartRecruiters, Taleo, Recruitee, Rippling and Avature it also learns from forms you fill by hand, without pressing Fill. Turn that off in Settings with **Learn from forms I fill by hand on known application sites**. Nothing is learned while a password box is showing.

**Reworded questions:** with a Groq key, a question that asks the same thing in other words gets your saved answer. Check these; they are counted in the panel as matched by AI. Once you submit one, the new wording is remembered too.

- **You type or correct an answer:** saved when you submit or leave the page. Your latest answer wins, also over your profile.
- **You leave a learned or AI-written answer as it is and submit:** counted as confirmed.
- **You clear a learned answer and submit:** forgotten.
- **Long answers** are kept as style examples for new AI drafts. One is reused word for word only if it fits any company, such as "Tell us about yourself".

Never saved: passwords, card and government ID numbers, tick boxes such as "I agree", files, phone numbers (change those in your profile), and entries in repeating job or education rows. "Will you require sponsorship?" is saved only if the question names one country, because the right answer differs per country.

See, search, edit, switch off or delete everything on the **Learned answers** tab. If a profile change doesn't show up on forms, an older learned answer is probably winning: delete it there.

Your short learned answers never leave this browser. Long answers, and the wording of saved questions, can go to Groq as described below.

## What leaves this browser

Three things are sent to Groq, and only to Groq:

**1. Questions the rules don't recognise, when you press Fill.** Groq gets the question, its options, the headings around it, and the names of your profile fields. It never gets the values: it answers "this is the GitHub link", and the extension looks the link up on your computer. Questions about salary, work authorization, notice period, health, gender and similar are recognised by keywords and not sent. To spot reworded questions, up to 30 of your saved questions with similar words go along, without your answers and without the sensitive ones. This is one request per form, remembered until you close Chrome. Without a Groq key, this step is skipped.

**2. For each question the AI answers:** the question and its choices, the job's title, company and description, and from your profile: summary, total years, work history, projects, education, skills, languages and certifications. Emails, phone numbers, LinkedIn and GitHub profile links and ID numbers inside those texts are removed first. Up to 3 of your own past long answers go along as style examples, cleaned the same way. Your name, contact details, address, salary, work authorization and equal opportunity answers are not included. A cover letter you ask for is sent the same way; your name, contact details, greeting and signature are added on your computer. Turn this off in Settings with **Answer questions with AI, using my work history**.

**3. Your resume's text, when you fill your profile from it.** That happens only when you click the button on the Profile tab. The PDF is read on your computer. Your email, phone, LinkedIn, GitHub, and ID numbers that look like a PAN, Aadhaar, SSN or passport number are taken out first. That matching is pattern-based, so an unusual format could be missed. GitHub and LinkedIn usernames inside project links are swapped for placeholders and put back afterwards on your computer. Your name, address and other profile links, such as LeetCode, may still be in the text.

## Move your data

- **Export:** Data tab, **Export JSON**. It includes the profile, settings and learned answers, but not the API key or resume file.
- **Import:** Data tab, choose an export, or `data/profile.json` from the `form-filler` project. The profile loads as unsaved changes for you to review; settings and learned answers from an export apply right away, and never replace a newer learned answer.
- **Erase:** Data tab, **Erase everything**.

## Development

- `npm run build`: type-check and build into `dist`.
- `npm run demo`: opens a made-up application form at `http://127.0.0.1:5179/demo.html` for trying the extension by hand. Nothing is sent.
- `npm test`: unit tests.
- `npm run test:e2e`: browser tests against `dist`, with Groq mocked and the forms in `fixtures/` served locally on port 5179. Run `npx playwright install chromium` once first.
- `GROQ_API_KEY=... npm run test:prompts`: optional checks of the real AI's answers with a made-up applicant. Takes a few minutes on the free plan.
- `npm run check`: all of the above.
