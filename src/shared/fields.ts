export type Kind = 'text' | 'textarea' | 'richtext' | 'select' | 'multiselect' | 'radio' | 'buttons' | 'checkbox' | 'checkgroup' | 'combobox' | 'file';

/** What the content script tells the service worker about a field. */
export interface Field {
  id: string;
  kind: Kind;
  label: string;
  options: string[];
  required: boolean;
  maxlength?: number;
  minlength?: number;
  /** Which keyboard the box asks for on a phone, such as "numeric". */
  inputMode?: string;
  /** Nearest heading above the field. */
  section: string;
  /** Legend or label of the group the field sits in. */
  group: string;
  inputType: string;
  autocomplete: string;
  placeholder: string;
}

export type Action =
  | { id: string; do: 'fill'; values: string[]; source: 'profile' | 'learned' | 'ai'; matchedByAi?: true; location?: { city: string; wider: string[] } }
  /** Nothing to do here, and nothing for the user either, such as the end date of a current job. */
  | { id: string; do: 'skip' }
  | { id: string; do: 'needs-you'; reason: string; /** No rule knew this question, so the AI may be asked which profile entry fits. */ unknown?: true };
