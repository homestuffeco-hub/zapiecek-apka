// Palety kolorów: czytelność (WCAG AA) każdej gotowej palety i palety z dowolnym własnym kolorem.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/theme.test.mjs
import assert from 'node:assert/strict';
const t = await import('../src/theme.ts');
const ok = (n) => console.log('OK', n);

function checkTokens(k, name) {
  const pairs = [
    ['tekst / tło', k.text, k.bg], ['tekst / karta', k.text, k.surface],
    ['opis / tło', k.muted, k.bg], ['opis / karta', k.muted, k.surface],
    ['akcent / tło', k.accent, k.bg], ['akcent / karta', k.accent, k.surface],
    ['przycisk', k.onAccent, k.accent], ['błąd / tło', k.danger, k.bg], ['plakietka', k.onDanger, k.danger],
    ['tekst / promocja', k.text, k.promo], ['akcent / baner', k.accent, k.soft], ['tekst / pasek', k.text, k.bar],
  ];
  for (const [what, a, b] of pairs) {
    const c = t.contrast(a, b);
    assert.ok(c >= 4.5, `${name}: ${what} ${a} na ${b} = ${c.toFixed(2)} (min 4,5)`);
  }
}

for (const p of t.PALETTES) checkTokens(t.tokens(p), p.name);
ok(`1 wszystkie ${t.PALETTES.length} gotowe palety czytelne (tekst, opisy, akcent, przyciski, błędy ≥ 4,5:1)`);

// własny kolor: 200 losowych + skrajne, na ciemnej i jasnej bazie
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const samples = ['#000000', '#FFFFFF', '#FFFF00', '#00FF00', '#0000FF', '#FF0000', '#C97B84', '#D9A05B', '#777777'];
for (let i = 0; i < 200; i++) samples.push('#' + Math.floor(rnd() * 0xFFFFFF).toString(16).padStart(6, '0').toUpperCase());
for (const a of samples) for (const dark of [true, false]) checkTokens(t.tokens(t.customPalette(a, dark)), `własny ${a} ${dark ? 'ciemny' : 'jasny'}`);
ok(`2 własny kolor: ${samples.length * 2} kombinacji — zawsze czytelne (kolor poprawiany automatycznie)`);

assert.equal(t.customPalette('#D9A05B', true).accent, '#D9A05B'); ok('3 czytelny własny kolor zostaje bez zmian');
assert.notEqual(t.customPalette('#FFFF00', false).accent, '#FFFF00'); ok('4 żółty na jasnym tle przyciemniony, żeby było go widać');

assert.equal(t.paletteFor(null).id, 'drewno'); assert.equal(t.paletteFor({ palette: 'neon' }).id, 'drewno');
assert.equal(t.paletteFor({ palette: 'custom', accent: 'zly' }).id, 'drewno'); ok('5 brak / nieznany wybór → domyślne „Drewno”');
assert.equal(t.paletteFor({ palette: 'roz' }).dark, false); ok('6 „Róż pudrowy” to jasny motyw');
{ // wybór „Mandala” musi przejść w bazie: lista w najnowszej migracji z admin_save_theme = lista w aplikacji
  const fs = await import('node:fs');
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const last = fs.readdirSync(dir).sort().map((f) => fs.readFileSync(new URL(f, dir), 'utf8')).filter((x) => x.includes('function admin_save_theme(')).pop();
  const ids = [...last.match(/v_palette not in \(([^)]*)\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(ids, [...t.PALETTES.map((p) => p.id), 'custom'].sort()); ok('6b baza zna wszystkie palety z aplikacji');
}

t.applyTheme({ palette: 'lawenda' });
assert.equal(t.C.palette, 'lawenda'); assert.equal(t.C.bg, '#F6F3FB'); assert.equal(t.C.dark, false); assert.equal(t.C.panelBg, '#F6F1EA');
ok('7 nałożenie palety zmienia kolory ekranów, panel właściciela zostaje jasny');
assert.ok(t.sameChoice({ palette: 'len' }, { palette: 'len' }) && !t.sameChoice({ palette: 'len' }, { palette: 'roz' })
  && t.sameChoice({ palette: 'custom', accent: '#c97b84', dark: true }, { palette: 'custom', accent: '#C97B84', dark: true })
  && !t.sameChoice({ palette: 'custom', accent: '#C97B84', dark: true }, { palette: 'custom', accent: '#C97B84', dark: false }));
ok('8 porównanie wyborów (także własny kolor jasny/ciemny)');
// tło profilu masażysty (0058): napisy czytelne na każdym tle i przy każdym kolorze
{
  const T = await import('../src/theme.ts');
  let n = 0;
  for (const own of ['#9A5F24', '#C77B83', '#E08A6D', '#B5653A', '#D9A05B', '#C9A23A', '#8F9B4A', '#6E9A78', '#3F8C8A', '#5B8DBF', '#3B5BA5', '#8C74C4', '#8E4A78', '#FFFFFF', '#000000', '#FFFF00'])
    for (const kind of ['app', 'light', 'dark', 'color']) {
      const p = T.profileTheme(own, kind);
      for (const f of [p.text, p.muted, p.accent]) for (const bg of [p.bg, p.surface]) { if (T.contrast(f, bg) < 4.5) throw new Error(`tło ${kind}, kolor ${own}: ${f} na ${bg} = ${T.contrast(f, bg).toFixed(2)}`); n++; }
    }
  console.log('OK tło profilu masażysty: kontrast ≥ 4,5 w', n, 'parach');
}
