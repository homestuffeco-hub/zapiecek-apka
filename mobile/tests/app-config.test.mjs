// node --experimental-strip-types --import ./tests/register.mjs tests/app-config.test.mjs
// Ustawienia aplikacji od właściciela (0071, edycja na maxa, partia 2): odczyt, nakładanie na domyślne, teksty, funkcje.
import assert from 'node:assert/strict';
import { BRAND_DEFAULTS, EMPTY_SAVED, FEATURE_DEFAULTS, FEATURE_LIST, TEXTS, TEXT_DEFAULTS, featureForRoute, mergeSaved, parseSaved, resolveConfig, routeOn, textOf } from '../src/app-config.ts';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('bez zapisu: wszystko domyślne', () => {
  const cfg = resolveConfig(parseSaved(null));
  assert.deepEqual(cfg.brand, BRAND_DEFAULTS);
  assert.deepEqual(cfg.features, FEATURE_DEFAULTS);
  assert.equal(textOf(cfg, 'tab.start'), 'Start');
  assert.equal(textOf(cfg, 'home.greeting'), 'Witaj w Zapiecku');
  assert.equal(textOf(cfg, 'nie.ma'), '', 'nieznany klucz daje pusty napis, nie „undefined”');
});
t('zapis właściciela nakłada się na domyślne', () => {
  const saved = parseSaved({ texts: { 'tab.start': 'Dom' }, brand: { name: 'Sauna Testowa', logoBg: 'dark', heroOn: false }, features: { forum: false } });
  const cfg = resolveConfig(saved);
  assert.equal(textOf(cfg, 'tab.start'), 'Dom');
  assert.equal(textOf(cfg, 'tab.konto'), 'Konto');
  assert.equal(cfg.brand.name, 'Sauna Testowa');
  assert.equal(cfg.brand.tagline, 'Para z Serca');
  assert.equal(cfg.brand.logoBg, 'dark');
  assert.equal(cfg.brand.heroOn, false);
  assert.equal(cfg.brand.logoOn, true);
  assert.equal(cfg.features.forum, false);
  assert.equal(cfg.features.blog, true);
});
t('odczyt odporny na śmieci: złe typy i nieznane klucze pomijane', () => {
  const saved = parseSaved({
    texts: { 'tab.start': 5, 'Tab.x': 'a', 'home.greeting': '  Hej  ', 'a.b': 'x'.repeat(301) },
    brand: { name: 'x'.repeat(61), tagline: 7, logoPath: 'https://zly/logo.png', heroPath: 'site/../x.png', logoBg: 'rozowe', logoOn: 'tak' },
    features: { forum: 'nie', sauna: false, blog: false },
  });
  assert.deepEqual({ texts: saved.texts, brand: saved.brand, features: saved.features }, { texts: { 'home.greeting': 'Hej' }, brand: {}, features: { blog: false } });
  assert.deepEqual(parseSaved('nie obiekt'), EMPTY_SAVED);
  assert.deepEqual(parseSaved([1, 2]), EMPTY_SAVED);
});
t('ścieżki plików tylko z kosza media pod site/', () => {
  assert.equal(parseSaved({ brand: { logoPath: 'site/marka/cover-1.jpg' } }).brand.logoPath, 'site/marka/cover-1.jpg');
  assert.equal(parseSaved({ brand: { heroPath: 'site/marka/cover-2.webp' } }).brand.heroPath, 'site/marka/cover-2.webp');
  assert.equal(parseSaved({ brand: { logoPath: 'providers/x/photo.jpg' } }).brand.logoPath, undefined);
  assert.equal(parseSaved({ brand: { logoPath: 'site/marka/plik.exe' } }).brand.logoPath, undefined);
});
t('funkcja dla adresu ekranu', () => {
  assert.equal(featureForRoute('/wydarzenia'), 'wydarzenia');
  assert.equal(featureForRoute('/admin/rodzaje-wydarzen'), 'wydarzenia');
  assert.equal(featureForRoute('/wynajem'), 'wynajem');
  assert.equal(featureForRoute('/admin/wylacznosc'), 'wynajem');
  assert.equal(featureForRoute('/admin/wynajem-wiadomosci'), 'wynajem');
  assert.equal(featureForRoute('/bony'), 'bony');
  assert.equal(featureForRoute('/admin/bon-nowy'), 'bony');
  assert.equal(featureForRoute('/moje-bony'), 'bony');
  assert.equal(featureForRoute('/moje-bony?id=t-ania'), 'bony');
  assert.equal(featureForRoute('/karnety'), 'karnety');
  assert.equal(featureForRoute('/moje-karnety'), 'karnety');
  assert.equal(featureForRoute('/portfel'), 'dukaty');
  assert.equal(featureForRoute('/admin/lojalnosc'), 'dukaty');
  assert.equal(featureForRoute('/moje-dukaty'), 'dukaty');
  assert.equal(featureForRoute('/lawka'), 'forum');
  assert.equal(featureForRoute('/admin/lawka'), 'forum');
  assert.equal(featureForRoute('/wiedza'), 'blog');
  assert.equal(featureForRoute('/admin/artykul'), 'blog');
  assert.equal(featureForRoute('/admin/promocje'), 'promocje');
  assert.equal(featureForRoute('/promocja?id=1'), 'promocje');
  for (const to of ['/masaz', '/plan', '/admin/zapytania', '/admin/sauna', '/o-saunie', '/admin/push', '/konto', '/admin/masazysci', '/przerwy', '/grafik']) {
    assert.equal(featureForRoute(to), null, to);
  }
});
t('routeOn: wyłączona funkcja chowa jej ekrany, reszta zawsze dostępna', () => {
  const f = { ...FEATURE_DEFAULTS, bony: false };
  assert.equal(routeOn(f, '/bony'), false);
  assert.equal(routeOn(f, '/admin/bony-oferta'), false);
  assert.equal(routeOn(f, '/karnety'), true);
  assert.equal(routeOn(f, '/masaz'), true);
});
t('każda funkcja z listy ma opis, każdy tekst ma domyślną wartość i limit', () => {
  for (const f of FEATURE_LIST) { assert.ok(f.label && f.hint, f.key); assert.equal(typeof FEATURE_DEFAULTS[f.key], 'boolean'); }
  for (const x of TEXTS) { assert.ok(x.def.length > 0 && x.def.length <= x.max, x.key); assert.equal(TEXT_DEFAULTS[x.key], x.def); }
  assert.equal(new Set(TEXTS.map((x) => x.key)).size, TEXTS.length, 'klucze tekstów bez powtórzeń');
  for (const x of TEXTS.filter((x) => x.group === 'zakladki')) assert.ok(x.max <= 14, `${x.key}: zakładka krótka`);
});
t('formularz i dokumenty: domyślne, zapis właściciela, śmieci pomijane', () => {
  const cfg = resolveConfig(parseSaved(null));
  assert.equal(cfg.bookingForm.massageHealthOn, true);
  assert.equal(cfg.bookingForm.questions.length, 0);
  assert.equal(cfg.documents.voucherHeadline, 'BON PODARUNKOWY');
  assert.equal(cfg.documents.passRules, '');
  const saved = parseSaved({ bookingForm: { eventHealthOn: false, questions: [{ id: 'olejek', label: 'Olejek?' }] },
    documents: { voucherLogoOn: false, voucherAccent: '#ab12ef', voucherHeadline: 'x'.repeat(41), passRules: ' Imienny ', kolor: 'zly' } });
  assert.deepEqual(saved.documents, { voucherLogoOn: false, voucherAccent: '#AB12EF', passRules: 'Imienny' });
  const r = resolveConfig(saved);
  assert.equal(r.bookingForm.eventHealthOn, false);
  assert.equal(r.bookingForm.questions[0].label, 'Olejek?');
  assert.equal(r.documents.voucherHeadline, 'BON PODARUNKOWY', 'za długi nagłówek = domyślny');
  assert.equal(r.documents.voucherAccent, '#AB12EF');
  assert.deepEqual(mergeSaved(saved, 'documents', { passRules: '' }).documents, { voucherLogoOn: false, voucherAccent: '#AB12EF' });
  assert.equal(mergeSaved(saved, 'bookingForm', { questions: [] }).bookingForm.questions.length, 0);
});
t('tryb przykładowy: nakładanie zmian jak w bazie (pusty tekst i null usuwają)', () => {
  let s = mergeSaved(EMPTY_SAVED, 'texts', { 'tab.start': 'Dom', 'home.hello': 'Cześć' });
  assert.deepEqual(s.texts, { 'tab.start': 'Dom', 'home.hello': 'Cześć' });
  s = mergeSaved(s, 'texts', { 'tab.start': '  ', 'home.hello': null });
  assert.deepEqual(s.texts, {});
  s = mergeSaved(s, 'brand', { name: 'Nowa', logoBg: 'app' });
  s = mergeSaved(s, 'features', { forum: false });
  assert.deepEqual(s.brand, { name: 'Nowa', logoBg: 'app' });
  assert.deepEqual(s.features, { forum: false });
  s = mergeSaved(s, 'brand', { name: '' });
  assert.deepEqual(s.brand, { logoBg: 'app' });
  assert.deepEqual(mergeSaved(s, 'features', { forum: null }).features, {});
});

console.log(`${ok}/${ok} OK`);
