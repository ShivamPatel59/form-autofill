import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

/** Reads a PDF's text and link targets on this computer. */
export async function readPdf(data: ArrayBuffer): Promise<{ text: string; urls: string[] }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    const urls: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      pages.push(items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join(''));
      for (const a of await page.getAnnotations()) if (typeof a.url === 'string') urls.push(a.url);
    }
    return { text: pages.join('\n\n'), urls };
  } catch {
    throw new Error('This PDF could not be read. It may be damaged or password-protected.');
  } finally {
    await task.destroy();
  }
}
