// Generuje supabase/seed_passes.sql z karnetów startowych (src/pass-seed.ts).
// Uruchom w folderze mobile: node --experimental-strip-types tools/gen-pass-seed.ts
// Stałe identyfikatory (md5) i „on conflict do nothing”: ponowne wgranie nie nadpisze zmian właściciela.
import { writeFileSync } from 'node:fs';
import { seedPassOffers } from '../src/pass-seed.ts';

const id = (key: string) => `md5('zapiecek:${key}')::uuid`;
const q = (s: string | null | undefined) => (s == null || s === '' ? 'null' : `'${s.replace(/'/g, "''")}'`);
const L = id('location');
const passes: string[] = [
  '-- Karnety startowe Sauny Zapiecek — WYGENEROWANE z mobile/src/pass-seed.ts (nie edytuj ręcznie).',
  '-- Widoczne w sklepie z karnetami. Właściciel zmienia je w Panelu → Karnety.',
  'begin;',
  'insert into pass_offers (id, location_id, title, description, service_id, variant_id, entries, price, valid_months, sort) values',
  seedPassOffers.map((o, i) => `  (${id(o.key)}, ${L}, ${q(o.title)}, ${q(o.description)}, ${id(o.serviceKey)}, ${o.variantKey ? id(o.variantKey) : 'null'}, `
    + `${o.entries}, ${o.price}, ${o.validMonths}, ${i})`).join(',\n'),
  'on conflict (id) do nothing;',
  'commit;',
  '',
];
writeFileSync(new URL('../../supabase/seed_passes.sql', import.meta.url), passes.join('\n'));
console.log(`OK: ${seedPassOffers.length} karnet(y)`);
