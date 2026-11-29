// Generuje supabase/seed_content.sql z treści startowych (src/content-seed.ts).
// Uruchom w folderze mobile: node --experimental-strip-types tools/gen-content-seed.ts
// Stałe identyfikatory (md5) i „on conflict do nothing”: ponowne wgranie nie nadpisze zmian właściciela.
import { writeFileSync } from 'node:fs';
import { seedArticles, seedPosts } from '../src/content-seed.ts';

const id = (key: string) => `md5('zapiecek:${key}')::uuid`;
const q = (s: string | null | undefined) => (s == null || s === '' ? 'null' : `'${s.replace(/'/g, "''")}'`);
const L = id('location');
const out: string[] = [
  '-- Treści startowe Sauny Zapiecek — WYGENEROWANE z mobile/src/content-seed.ts (nie edytuj ręcznie).',
  '-- Artykuły (Wiedza) opublikowane, wpis na ekran Start jako szkic. Właściciel zmienia je w panelu.',
  'begin;',
  'insert into education_articles (id, location_id, title, topic, body, published, sort) values',
  seedArticles.map((a, i) => `  (${id(a.key)}, ${L}, ${q(a.title)}, ${q(a.topic)}, ${q(a.body)}, true, ${i})`).join(',\n'),
  'on conflict (id) do nothing;',
  'insert into posts (id, location_id, kind, title, body, cta_target, cta_label, published_at) values',
  seedPosts.map((p) => `  (${id(p.key)}, ${L}, ${q(p.kind)}, ${q(p.title)}, ${q(p.body)}, ${q(p.ctaTarget)}, post_cta_label(${q(p.ctaTarget)}), ${p.published ? 'now()' : 'null'})`).join(',\n'),
  'on conflict (id) do nothing;',
  'commit;',
  '',
];
writeFileSync(new URL('../../supabase/seed_content.sql', import.meta.url), out.join('\n'));
console.log(`OK: ${seedArticles.length} artykuły, ${seedPosts.length} wpis(y)`);
