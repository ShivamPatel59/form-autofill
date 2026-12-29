// The resume lives in IndexedDB (extension origin), shared by the options page and the service worker.
export interface StoredResume { name: string; type: string; size: number; savedAt: string; data: ArrayBuffer }

export const MAX_RESUME_BYTES = 10 * 1024 * 1024;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('job-autofill', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const req = op(tx.objectStore('files'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const loadResume = async (): Promise<StoredResume | null> =>
  ((await run('readonly', (s) => s.get('resume'))) as StoredResume | undefined) ?? null;

export async function saveResume(file: File): Promise<StoredResume> {
  if (!/\.(pdf|docx?)$/i.test(file.name)) throw new Error('Use a PDF, DOC or DOCX file.');
  if (file.size > MAX_RESUME_BYTES) throw new Error('That file is larger than 10 MB.');
  const resume: StoredResume = {
    name: file.name, type: file.type, size: file.size, savedAt: new Date().toISOString(), data: await file.arrayBuffer(),
  };
  await run('readwrite', (s) => s.put(resume, 'resume'));
  return resume;
}

export const deleteResume = () => run('readwrite', (s) => s.delete('resume'));

export const isPdf = (r: Pick<StoredResume, 'name' | 'type'>) => r.type === 'application/pdf' || /\.pdf$/i.test(r.name);
