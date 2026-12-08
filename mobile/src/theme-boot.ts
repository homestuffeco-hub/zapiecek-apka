// Uruchamiane jako PIERWSZE (index.js), zanim wczytają się ekrany i ich style: nakłada zapamiętaną paletę na `C`.
import { applyTheme } from './theme';
import { readThemeSync } from './theme-store';

const stored = readThemeSync();
applyTheme(stored?.mine ?? stored?.owner ?? null);
// dla src/appearance.ts: co nałożono przy starcie i czy cokolwiek było zapamiętane
(globalThis as { __ZAPIECEK_THEME_BOOT__?: unknown }).__ZAPIECEK_THEME_BOOT__ = stored;
