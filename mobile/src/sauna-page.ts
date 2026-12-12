// Opis sauny i zdjęcia pisane przez właściciela (app_sauna_page / admin_save_sauna_page, migracja 0038).
import { call, getMode } from './backend';

export type SaunaPage = { text: string; photos: string[] };

let demoPage: SaunaPage = { text: '', photos: [] };
const parse = (raw: unknown): SaunaPage => {
  const r = (raw ?? {}) as Partial<SaunaPage>;
  return { text: typeof r.text === 'string' ? r.text : '', photos: Array.isArray(r.photos) ? r.photos : [] };
};

export async function loadSaunaPage(): Promise<SaunaPage> {
  if (getMode() === 'demo') return demoPage;
  return parse(await call('app_sauna_page'));
}

export async function saveSaunaPage(page: SaunaPage): Promise<SaunaPage> {
  if (getMode() === 'demo') return (demoPage = page);
  return parse(await call('admin_save_sauna_page', { p: page }));
}
