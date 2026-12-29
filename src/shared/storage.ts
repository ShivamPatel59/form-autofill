import { emptyLearned, learnedSchema, type Learned } from './learned';
import { profileSchema, type Profile } from './profile';
import { settingsSchema, type Settings } from './settings';

const KEYS = { profile: 'profile', settings: 'settings', apiKey: 'groqApiKey', learned: 'learned' } as const;

const read = async (key: string): Promise<unknown> => (await chrome.storage.local.get(key))[key];

export const loadProfile = async (): Promise<Profile> => profileSchema.parse((await read(KEYS.profile)) ?? {});
export const saveProfile = (p: Profile) => chrome.storage.local.set({ [KEYS.profile]: profileSchema.parse(p) });

export const loadSettings = async (): Promise<Settings> => settingsSchema.parse((await read(KEYS.settings)) ?? {});
export const saveSettings = (s: Settings) => chrome.storage.local.set({ [KEYS.settings]: settingsSchema.parse(s) });

export const loadApiKey = async (): Promise<string> => ((await read(KEYS.apiKey)) as string | undefined) ?? '';
export const saveApiKey = (key: string) =>
  key.trim() ? chrome.storage.local.set({ [KEYS.apiKey]: key.trim() }) : chrome.storage.local.remove(KEYS.apiKey);

export const loadLearned = async (): Promise<Learned> => learnedSchema.catch(emptyLearned()).parse((await read(KEYS.learned)) ?? {});
/** The options page and the service worker both change this, so each change waits its turn. */
export const updateLearned = (change: (l: Learned) => Learned): Promise<void> =>
  navigator.locks.request('learned', async () => { await chrome.storage.local.set({ [KEYS.learned]: change(await loadLearned()) }); });
export const onLearnedChange = (run: () => void) => {
  const watch = (c: Record<string, unknown>) => { if (KEYS.learned in c) run(); };
  chrome.storage.local.onChanged.addListener(watch);
  return () => chrome.storage.local.onChanged.removeListener(watch);
};

export const eraseStorage = () => Promise.all([chrome.storage.local.clear(), chrome.storage.session.clear()]);
