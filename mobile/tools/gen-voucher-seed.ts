// Generuje supabase/seed_vouchers.sql i seed_passes.sql z bonów i karnetów startowych (src/voucher-seed.ts).
// Uruchom w folderze mobile: node --experimental-strip-types tools/gen-voucher-seed.ts
// Stałe identyfikatory (md5) i „on conflict do nothing”: ponowne wgranie nie nadpisze zmian właściciela.
import { writeFileSync } from 'node:fs';
import { seedPassOffers } from '../src/pass-seed.ts';
import { seedVoucherOffers } from '../src/voucher-seed.ts';

const id = (key: string) => `md5('zapiecek:${key}')::uuid`;
const q = (s: string | null | undefined) => (s == null || s === '' ? 'null' : `'${s.replace(/'/g, "''")}'`);
const L = id('location');
const out: string[] = [
  '-- Bony startowe Sauny Zapiecek — WYGENEROWANE z mobile/src/voucher-seed.ts (nie edytuj ręcznie).',
  '-- Widoczne w sklepie z bonami. Właściciel zmienia je w Panelu → Bony podarunkowe.',
  'begin;',
  'insert into voucher_offers (id, location_id, kind, title, description, price, service_id, variant_id, people, sort) values',
  seedVoucherOffers.map((o, i) => `  (${id(o.key)}, ${L}, ${q(o.kind)}, ${q(o.title)}, ${q(o.description)}, ${o.price}, `
    + `${o.serviceKey ? id(o.serviceKey) : 'null'}, ${o.variantKey ? id(o.variantKey) : 'null'}, ${o.people}, ${i})`).join(',\n'),
  'on conflict (id) do nothing;',
  'commit;',
  '',
];
writeFileSync(new URL('../../supabase/seed_vouchers.sql', import.meta.url), out.join('\n'));
const passes: string[] = [
  '-- Karnety startowe Sauny Zapiecek — WYGENEROWANE z mobile/src/voucher-seed.ts (nie edytuj ręcznie).',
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
console.log(`OK: ${seedVoucherOffers.length} bonów, ${seedPassOffers.length} karnet(y)`);
