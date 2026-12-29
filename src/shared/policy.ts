import { cleanLabel, norm } from './text';

const NEVER = /\b(password|passcode|pin code|ssn|social security|credit card|debit card|card number|cvv|cvc|security code|aadhaa?r|pan (card|number|no)|passport (number|no)|driver s? ?licen[cs]e|driving licen[cs]e|national id|government id|tax id|one time code|verification code|captcha)\b/;
const POSTAL_PIN = /\b(postal|zip|area|address) ?\/? ?pin code\b|^pin code$/;
const HONEYPOT = /\b(leave (this )?(field |box |it )?(blank|empty)|(do not|don t) (fill|complete|enter)|honeypot)\b/;
const SENSITIVE = /\b(gender|sex|pronouns?|race|racial|ethnic\w*|hispanic|latin[oax]|veteran|military|disabilit\w+|disabled|sexual orientation|lgbt\w*|transgender|religion|marital|age|date of birth|criminal|convict\w*|felony|background check|sponsor\w*|visa|authori[sz]\w+ to work|work authori[sz]ation|right to work|eligible to work|citizen\w*|permanent resident|accommodations?|adjustments?|accessib\w+|employment agreements?|post employment|restrictive covenants?|immigration|salary|compensation|ctc|pay|wages?|remuneration|notice period|relocat\w+|non compete|(?:18|21) (?:years? (?:old|of age)|or (?:older|over|above))|agree|consent|certify|acknowledge|attest|declare|privacy)\b/;

const EEO_SECTION = /\b(self identif\w*|equal (employment )?opportunity|eeoc?|demographic\w*|diversity|voluntary|disabilit\w+|veteran\w*)\b/;

/** Passwords, card details and government IDs: not filled, not stored, not reported. */
export const isNeverField = (label: string, inputType: string, autocomplete: string): boolean => {
  const l = norm(cleanLabel(label));
  return inputType === 'password' || /^(cc-|one-time-code|current-password|new-password)/.test(autocomplete) || (NEVER.test(l) && !POSTAL_PIN.test(l));
};
export const isHoneypotLabel = (label: string): boolean => HONEYPOT.test(norm(label));
/** Answers that give a personal question away when its label is vague, including any "prefer not to say". */
const SENSITIVE_OPTION = /^(male|female|man|woman|non ?binary|asian|white|black)\b|\b(african american|pacific islander|prefer not|rather not|decline|not to (say|disclose|answer|identify)|(don t|do not) (wish|want) to (answer|say|disclose))\b/;
export const isSensitiveOption = (option: string): boolean => SENSITIVE_OPTION.test(norm(option)) || isSensitive(option);
/** Everything under an equal opportunity heading is sensitive, even if the question itself looks harmless. */
export const isSensitiveSection = (section: string): boolean => EEO_SECTION.test(norm(section));
/** Uploads that take my resume. Not cover letters, and not "autofill from resume" tools. */
export const isResumeLabel = (label: string): boolean => {
  const l = norm(cleanLabel(label));
  return /\b(resume|cv|curriculum vitae)\b/.test(l) && !isAutofillTool(l) && !/\bcover letter\b/.test(l);
};
/** Uploads for a cover letter only. One that takes a resume as well is left to me. */
export const isCoverLetterLabel = (label: string): boolean => {
  const l = norm(cleanLabel(label));
  return /\b(cover(ing)? letter|motivation(al)? letter|letter of motivation)\b/.test(l) && !/\b(resume|cv|curriculum vitae)\b/.test(l) && !isAutofillTool(l);
};
export const isAutofillTool = (label: string): boolean => /\b(auto ?fill|auto ?complete|parse|import)\b/.test(norm(label));
/** Only a value I set myself may answer these. */
export const isSensitive = (label: string): boolean => SENSITIVE.test(norm(label));
