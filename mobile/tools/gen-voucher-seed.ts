// Generuje supabase/seed_vouchers.sql z bonów startowych (src/voucher-seed.ts).
// Uruchom w folderze mobile: node --experimental-strip-types tools/gen-voucher-seed.ts
// Stałe identyfikatory (md5) i „on conflict do nothing”: ponowne wgranie nie nadpisze zmian właściciela.
import { writeFileSync } from 'node:fs';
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
console.log(`OK: ${seedVoucherOffers.length} bonów`);
