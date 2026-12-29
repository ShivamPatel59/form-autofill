import { z } from 'zod';

export const DEFAULT_MAPPING_MODEL = 'openai/gpt-oss-20b';
export const DEFAULT_WRITING_MODEL = 'openai/gpt-oss-120b';

// Claude names can only come from version 0.1.0, which used Anthropic.
const model = (fallback: string) => z.string().trim().transform((v) => (!v || v.startsWith('claude-') ? fallback : v)).default(fallback);

// The API key is deliberately not part of settings, so nothing that exports settings can leak it.
export const settingsSchema = z.object({
  mappingModel: model(DEFAULT_MAPPING_MODEL),
  writingModel: model(DEFAULT_WRITING_MODEL),
  /** Let the AI write answers to open questions, using my work history, projects, education and skills. */
  writeAnswers: z.boolean().default(true),
  overwriteByDefault: z.boolean().default(false),
  learnOnKnownSites: z.boolean().default(true),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings = (): Settings => settingsSchema.parse({});
