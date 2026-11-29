// Generuje supabase/seed_zapiecek.sql z katalogu startowego (src/seed.ts).
// Uruchom w folderze mobile: node --experimental-strip-types tools/gen-seed.ts
// Identyfikatory są stałe (md5 z nazwy), więc plik można wgrać ponownie bez duplikatów.
import { writeFileSync } from 'node:fs';
import { seedCatalog as c } from '../src/seed.ts';

const id = (key: string) => `md5('zapiecek:${key}')::uuid`;
const q = (s: string | null | undefined) => (s == null || s === '' ? 'null' : `'${s.replace(/'/g, "''")}'`);
const L = id('location');
const out: string[] = [
  '-- Katalog startowy Sauny Zapiecek — WYGENEROWANY z mobile/src/seed.ts (nie edytuj ręcznie).',
  '-- Ceny są przykładowe: właściciel poprawia je w Panelu → Masaże.',
  'begin;',
  `insert into locations (id, name, address) values (${L}, 'Sauna Zapiecek', 'ul. Podgórna 11, 16-010 Studzianki') on conflict (id) do nothing;`,
  `insert into resources (id, location_id, kind, name) values (${id('venue')}, ${L}, 'venue', 'Cały obiekt') on conflict (id) do nothing;`,
  `insert into resources (id, location_id, parent_id, kind, name, buffer_minutes) values`,
  `  (${id('g1')}, ${L}, ${id('venue')}, 'massage_room', 'Gabinet 1', 15),`,
  `  (${id('g2')}, ${L}, ${id('venue')}, 'massage_room', 'Gabinet 2', 15),`,
  `  (${id('sauna')}, ${L}, ${id('venue')}, 'zone', 'Strefa saun', 0)`,
  `on conflict (id) do nothing;`,
];
out.push('insert into service_categories (id, location_id, name, sort) values');
out.push(c.categories.map((k) => `  (${id(k.id)}, ${L}, ${q(k.name)}, ${k.sort})`).join(',\n') + '\non conflict (id) do nothing;');
out.push('insert into services (id, location_id, category_id, name, short_description, description, category, model, duration_minutes, price, badge, active, sort, requires_health_statement) values');
out.push(c.services.map((s, i) => `  (${id(s.id)}, ${L}, ${s.categoryId ? id(s.categoryId) : 'null'}, ${q(s.name)}, ${q(s.short)}, ${q(s.description)}, 'masaz', 'appointment', ${s.variants[0].minutes}, ${s.variants[0].price ?? 'null'}, ${q(s.badge ?? null)}, ${s.visible !== false}, ${i}, true)`).join(',\n') + '\non conflict (id) do nothing;');
out.push('insert into service_variants (id, service_id, label, duration_minutes, price, sort) values');
out.push(c.services.flatMap((s) => s.variants.map((v, i) => `  (${id(v.id)}, ${id(s.id)}, ${q(v.label)}, ${v.minutes}, ${v.price ?? 'null'}, ${i})`)).join(',\n') + '\non conflict (id) do nothing;');
out.push('insert into providers (id, location_id, display_name, bio, is_external, active, all_services, color, sort) values');
out.push(c.therapists.map((t, i) => `  (${id(t.id)}, ${L}, ${q(t.name)}, ${q(t.bio)}, ${t.external}, ${t.active}, ${t.allServices}, ${q(t.color)}, ${i})`).join(',\n') + '\non conflict (id) do nothing;');
const rules = c.therapists.flatMap((t) => Object.entries(t.hours ?? {}).filter(([, h]) => h).map(([d, h]) =>
  `  (${id(`${t.id}:rule:${d}`)}, ${id(t.id)}, ${Number(d) === 0 ? 7 : Number(d)}, '${h![0]}', '${h![1]}')`));
if (rules.length) out.push('insert into availability_rules (id, provider_id, weekday, start_time, end_time) values\n' + rules.join(',\n') + '\non conflict (id) do nothing;');
const sp = c.therapists.filter((t) => !t.allServices).flatMap((t) => t.serviceIds.map((s) => `  (${id(s)}, ${id(t.id)})`));
if (sp.length) out.push('insert into service_providers (service_id, provider_id) values\n' + sp.join(',\n') + '\non conflict do nothing;');
out.push('commit;', '');
writeFileSync(new URL('../../supabase/seed_zapiecek.sql', import.meta.url), out.join('\n'));
console.log(`OK: ${c.categories.length} kategorie, ${c.services.length} masaży, ${c.services.reduce((n, s) => n + s.variants.length, 0)} wariantów, ${c.therapists.length} masażystów, ${rules.length} reguł godzin`);
