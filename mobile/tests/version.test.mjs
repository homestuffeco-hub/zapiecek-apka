// node --experimental-strip-types --import ./tests/register.mjs tests/version.test.mjs
import assert from 'node:assert/strict';
import { cmpVersion, versionAdvice } from '../src/version.ts';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok', name); };

t('równe wersje', () => assert.equal(cmpVersion('1.1.0', '1.1'), 0));
t('1.10 nowsza niż 1.9', () => assert.ok(cmpVersion('1.10.0', '1.9.0') > 0));
t('1.0.0 starsza niż 1.1.0', () => assert.ok(cmpVersion('1.0.0', '1.1.0') < 0));
t('2.0 nowsza niż 1.99.99', () => assert.ok(cmpVersion('2.0', '1.99.99') > 0));
t('śmieci nie wywracają', () => assert.equal(cmpVersion('abc', '0'), 0));

const info = { latest: '1.2.0', min: '1.1.0', url: 'https://expo.dev/artifacts/eas/x.apk' };
t('aktualna → ok', () => assert.equal(versionAdvice('1.2.0', info), 'ok'));
t('nowsza niż na stronie → ok', () => assert.equal(versionAdvice('1.3.0', info), 'ok'));
t('starsza, ale ≥ min → suggest', () => assert.equal(versionAdvice('1.1.0', info), 'suggest'));
t('poniżej min → required', () => assert.equal(versionAdvice('1.0.0', info), 'required'));
t('brak wersji zainstalowanej → ok', () => assert.equal(versionAdvice(undefined, info), 'ok'));
t('brak pliku → ok', () => assert.equal(versionAdvice('1.0.0', null), 'ok'));
t('link nie https → ok (nie otwieramy byle czego)', () => assert.equal(versionAdvice('1.0.0', { ...info, url: 'http://x' }), 'ok'));
t('bez min → tylko suggest', () => assert.equal(versionAdvice('1.0.0', { latest: '1.2.0', url: info.url }), 'suggest'));

console.log(`${ok}/${ok} OK`);
