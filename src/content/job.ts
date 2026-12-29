export interface Job { url: string; title: string; company: string; description: string }

const MAX_DESCRIPTION = 6_000;
const tidy = (s: string) => s.replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

function plain(root: Element): string {
  const copy = root.cloneNode(true) as Element;
  copy.querySelectorAll('script,style,noscript,template,svg,iframe,form,nav,header,footer,aside,dialog,[aria-hidden=true],[contenteditable],[data-job-autofill],[class*=cookie i],[id*=cookie i],[class*=consent i],[id*=consent i]').forEach((n) => n.remove());
  copy.querySelectorAll('p,div,li,br,h1,h2,h3,h4,h5,h6,section,tr').forEach((n) => n.append('\n'));
  return tidy(copy.textContent ?? '');
}
const fromHtml = (html: string) => {
  const parse = (s: string) => new DOMParser().parseFromString(s, 'text/html').body;
  const once = parse(html);
  return plain(/<\w+[^>]*>/.test(once.textContent ?? '') ? parse(once.textContent!) : once); // some sites escape the HTML twice
};

function posting(doc: Document): Record<string, any> | undefined {
  const all = [...doc.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => {
    try { const data = JSON.parse(s.textContent ?? ''); return [data, data?.['@graph']].flat(2); } catch { return []; }
  });
  return all.find((x) => x && [x['@type']].flat().includes('JobPosting'));
}

export function readJob(doc: Document, url: string): Job {
  const data = posting(doc);
  const meta = (p: string) => doc.querySelector<HTMLMetaElement>(`meta[property="${p}"]`)?.content ?? '';
  const main = doc.querySelector('main,[role=main]') ?? doc.body;
  const text = data?.description ? fromHtml(String(data.description)) : main ? plain(main) : '';
  const org = data?.hiringOrganization;
  return {
    url,
    title: tidy(String(data?.title ?? (doc.querySelector('h1')?.textContent || meta('og:title') || doc.title))).slice(0, 200),
    company: tidy(String((typeof org === 'string' ? org : org?.name) ?? (doc.title.match(/(?: at | @ )([^|–-]+)$/)?.[1] || meta('og:site_name')))).slice(0, 100),
    description: text.length >= 300 ? text.slice(0, MAX_DESCRIPTION) : '', // less than that is page furniture, not a job
  };
}

let remembered: { url: string; job: Promise<Job> } | undefined;
/** Looked up once per address. */
export function findJob(): Promise<Job> {
  if (remembered?.url !== location.href) remembered = { url: location.href, job: lookUp() };
  return remembered.job;
}

/** The job this form is for. Lever and similar show the description only on the page before ".../apply". */
async function lookUp(): Promise<Job> {
  const here = readJob(document, location.href);
  const parent = location.pathname.replace(/\/(apply|application)\/?$/, '');
  if (posting(document)?.description || parent === location.pathname) return here;
  try {
    const res = await fetch(location.origin + parent, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok || !/html/.test(res.headers.get('content-type') ?? '')) return here;
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const there = readJob(doc, location.href);
    return posting(doc)?.description || there.description.length > here.description.length ? there : here;
  } catch { return here; }
}
