/** Lowercase, accents and punctuation removed, single spaces. */
export const norm = (s: string): string =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();

/** A label as people read it: no required marks, no surrounding space. */
export const cleanLabel = (s: string): string =>
  s.replace(/[*✱]+/g, ' ').replace(/\((?:required|optional)\)/gi, ' ').replace(/\s+/g, ' ').trim();

/** For rule matching: also drops anything in brackets, such as "(City)" or "(e.g. ...)". */
export const normLabel = (s: string): string => norm(cleanLabel(s).replace(/\([^)]*\)/g, ' '));

export const isPlaceholder = (s: string): boolean => /^$|^(please )?(select|choose)\b/.test(norm(s));
