import { syncSkill } from '../../sync-skills.mjs';

await syncSkill(new URL('../', import.meta.url), 'assets/icon.svg');
