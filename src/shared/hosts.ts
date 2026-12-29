// Only the addresses applicants use, not the recruiter side of the same companies (hire.lever.co, app.greenhouse.io).
const APPLY_SITES = /(^|\.)((job-)?boards(\.eu)?\.greenhouse\.io|jobs(\.eu)?\.lever\.co|jobs\.ashbyhq\.com|myworkdayjobs\.com|myworkdaysite\.com|apply\.workable\.com|icims\.com|jobs\.smartrecruiters\.com|taleo\.net|recruitee\.com|ats\.rippling\.com|avature\.net)$/;
export const isApplySite = (hostname: string): boolean => APPLY_SITES.test(hostname);
