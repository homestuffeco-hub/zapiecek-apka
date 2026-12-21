// node --experimental-strip-types --import ./tests/register.mjs tests/booking-link.test.mjs
// Link masażysty do rezerwacji (edycja na maxa, M7).
import assert from 'node:assert/strict';
import { APP_SCHEME, SITE_URL, appLink, bookingLink, shareText } from '../src/booking-link.ts';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

const ania = { id: '11111111-2222-4333-8444-555555555555', name: 'Ania' };

t('link https na stronę /u/ z id i imieniem', () => {
  assert.equal(bookingLink(ania), `${SITE_URL}/u/?t=${ania.id}&n=Ania`);
  assert.ok(bookingLink(ania).startsWith('https://sauna-zapiecek.expo.app/u/?'));
});
t('polskie znaki i spacje w imieniu zakodowane, długie imię ucięte do 40 znaków', () => {
  const l = bookingLink({ id: 'x', name: '  Małgorzata Żółć ' });
  assert.equal(l, `${SITE_URL}/u/?t=x&n=${encodeURIComponent('Małgorzata Żółć')}`);
  assert.ok(!/[ąćęłńóśźż ]/.test(l));
  const long = bookingLink({ id: 'x', name: 'A'.repeat(60) });
  assert.equal(decodeURIComponent(long.split('&n=')[1]).length, 40);
});
t('bez imienia sam id', () => {
  assert.equal(bookingLink({ id: 'abc', name: '   ' }), `${SITE_URL}/u/?t=abc`);
});
t('link do aplikacji ze schematem z app.json', () => {
  assert.equal(APP_SCHEME, 'saunazapiecek');
  assert.equal(appLink(ania), `saunazapiecek://masaz?t=${ania.id}`);
  assert.equal(appLink({ id: 'a b' }), 'saunazapiecek://masaz?t=a%20b');
});
t('tekst do udostępnienia ma imię i link w osobnej linii', () => {
  const s = shareText(ania);
  assert.ok(s.includes('u: Ania'));
  assert.equal(s.split('\n')[1], bookingLink(ania));
});

console.log(`${ok}/${ok} OK`);
