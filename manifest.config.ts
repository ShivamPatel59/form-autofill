import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json' with { type: 'json' };

export default defineManifest({
  manifest_version: 3,
  name: 'Job Autofill (personal)',
  version: pkg.version,
  description: 'Fills job applications from my own profile and answers. Never submits.',
  minimum_chrome_version: '123',
  icons: { 16: 'icons/16.png', 48: 'icons/48.png', 128: 'icons/128.png' },
  action: { default_popup: 'src/popup/index.html', default_title: 'Job Autofill' },
  options_page: 'src/options/index.html',
  background: { service_worker: 'src/background/index.ts', type: 'module' },
  content_scripts: [{ matches: ['http://*/*', 'https://*/*'], js: ['src/content/index.ts' as never], all_frames: true, match_about_blank: true, run_at: 'document_idle' }],
  commands: { 'fill-page': { suggested_key: { default: 'Alt+Shift+F' }, description: 'Fill this page' } },
  permissions: ['storage', 'unlimitedStorage', 'activeTab', 'scripting'],
  host_permissions: ['https://api.groq.com/*'],
});
