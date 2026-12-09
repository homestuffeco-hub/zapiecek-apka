// Program lojalnościowy: liczenie dukatów do wydania (te same reguły co pay_booking_with_dukaty w bazie), teksty, daty, kampanie, tryb przykładowy.
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const L = await import('../src/loyalty.ts');

let n = 0;
const ok = (c, name) => { assert.ok(c, name); n++; };
const eq = (a, b, name) => { assert.deepEqual(a, b, name); n++; };
const rules = { minRedeem: 100, maxRedeemPercent: 50, valuePer100: 10 };

// odmiana i kwoty
eq(L.dukaty(1), '1 dukat', '1 dukat');
eq(L.dukaty(3), '3 dukaty', '3 dukaty');
eq(L.dukaty(12), '12 dukatów', '12 dukatów');
eq(L.dukaty(22), '22 dukaty', '22 dukaty');
eq(L.dukaty(1200), '1 200 dukatów', 'tysiące z odstępem');
eq(L.dukatValue(340, 10), 34, '340 dukatów = 34 zł');
eq(L.dukatValue(105, 7), 7.35, '105 dukatów przy 7 zł/100 = 7,35 zł');
eq(L.zl(7.35), '7,35 zł', 'grosze z przecinkiem');
eq(L.mult(1.5), '×1,5', 'mnożnik z przecinkiem');

// limity płacenia dukatami
eq(L.redeemLimits(rules, 170, 170, 1000), { min: 100, max: 850, canPay: true, suggested: 850 }, 'masaż 170 zł: najwyżej połowa = 850 dukatów');
eq(L.redeemLimits(rules, 170, 40, 1000).max, 400, 'po bonie zostało 40 zł → najwyżej 400 dukatów');
ok(!L.redeemLimits(rules, 170, 170, 99).canPay, '99 dukatów — za mało (od 100)');
ok(!L.redeemLimits(rules, 170, 5, 1000).canPay, 'do zapłaty 5 zł → 50 dukatów < 100 — nie');
ok(!L.redeemLimits(rules, null, null, 1000).canPay, 'cena nieustalona — nie');
ok(!L.redeemLimits(rules, 120, 0, 1000).canPay, 'opłacone (0 zł) — nie');
eq(L.redeemLimits(rules, 120, 120, 250).suggested, 250, 'proponuje całe saldo, gdy mniejsze od limitu');

// daty
eq(L.parseDate('12.05.1990'), '1990-05-12', 'DD.MM.RRRR');
eq(L.parseDate('1990-05-12'), '1990-05-12', 'RRRR-MM-DD');
eq(L.parseDate('31.02.2027'), null, '31 lutego — nie');
eq(L.parseDate('jutro'), null, 'tekst — nie');
eq(L.addDays('2027-02-27', 2), '2027-03-01', 'dodawanie dni przez koniec lutego');

// kampanie
const camp = { id: null, title: 'Lato', description: null, startsOn: '2027-06-01', endsOn: '2027-08-31', multiplier: 2, weekdays: [1, 2, 3, 4], hourFrom: 10, hourTo: 16, stampsVisits: 5, active: true };
eq(L.campaignText(camp, '2027-06-10'), '×2 dukatów · karta 5 wizyt · pon., wt., śr., czw. · 10–16 · do 31.08', 'opis trwającej kampanii');
ok(L.campaignText(camp, '2027-05-01').endsWith('od 01.06 do 31.08'), 'zaplanowana: od–do');
eq(L.campaignStatus(camp, '2027-06-10'), 'now', 'trwa');
eq(L.campaignStatus(camp, '2027-05-31'), 'upcoming', 'zaplanowana');
eq(L.campaignStatus(camp, '2027-09-01'), 'past', 'zakończona');
eq(L.campaignStatus({ ...camp, active: false }, '2027-06-10'), 'off', 'wyłączona');
eq(L.campaignError(camp), null, 'poprawna kampania');
ok(L.campaignError({ ...camp, multiplier: 1, stampsVisits: null })?.includes('musi coś zmieniać'), 'kampania bez zmian odrzucona');
ok(L.campaignError({ ...camp, endsOn: '2027-05-01' })?.includes('przed początkiem'), 'koniec przed początkiem odrzucony');
ok(L.campaignError({ ...camp, hourFrom: 16, hourTo: 10 })?.includes('Godziny'), 'godziny odwrotnie odrzucone');

// rozliczenie: jedna linijka i parametry ekranu
const s = L.parseSettlement({ clientId: 'c1', due: 40, voucher: { number: 1003, kind: 'amount', amount: 100 }, dukaty: { points: 300, value: 30 }, settled: null });
eq(L.settleSummary(s, false), 'Do zapłaty: 40 zł (bon, 300 dukatów)', 'do zapłaty z bonem i dukatami');
eq(L.settleSummary({ ...s, settled: { amount: 40, method: 'cash', at: '' } }, false), '✓ Rozliczona: 40 zł · Gotówka', 'rozliczona');
const p = L.settleParams({ bookingId: 'b1', name: 'Ala', what: 'Masaż', price: 170, pass: false, s });
ok(p.due === '40' && p.client === '1' && p.voucher === 'Bon nr 1003: −100 zł' && p.dukaty === '300 dukatów: −30 zł' && p.sa === '', 'parametry ekranu rozliczenia');
ok(L.parseSettlement({ clientId: null, due: null, voucher: null, dukaty: null, settled: null }).settled === null, 'brak rozliczenia (JSON null)');

// portfel z bazy
const w = L.parseWallet({ loggedIn: true, rules: { enabled: true, valuePer100: 10, cardSize: 5, stampKinds: ['masaz', 'sauna', 'xyz'] }, balance: 340, value: 34,
  card: { count: 3, size: 5, rewards: 1 }, campaigns: [{ id: 'c', title: 'Lato', startsOn: '2027-06-01', endsOn: '2027-08-31', multiplier: 2, now: true }],
  history: [], referral: { code: 'ABCD1234', referred: false, canClaim: true, friends: 0, rewarded: 0 }, birthDate: null, expiring: null });
ok(w.rules.cardSize === 5 && w.card.count === 3 && w.campaigns[0].status === 'now' && w.rules.stampKinds.join() === 'masaz,sauna', 'portfel: karta, kampania, nieznane rodzaje pominięte');
eq(L.visitsLeft(w.card), 2, 'jeszcze 2 wizyty do nagrody');
ok(L.referralShareText('ABCD1234', 100, 10).includes('ABCD1234') && L.referralShareText('ABCD1234', 100, 10).includes('100 dukatów (10 zł)'), 'tekst polecenia z kodem i prezentem');

// tryb przykładowy
const before = (await L.loadWallet()).balance;
await L.payWithDukaty('demo-b', 100);
eq((await L.loadWallet()).balance, before - 100, 'demo: zapłata dukatami zdejmuje saldo');
await assert.rejects(L.payWithDukaty('demo-b', 50), /Najmniej 100/); n++;
await assert.rejects(L.settleBooking('demo-x', 50, null), /jak klient zapłacił/); n++;
const r = await L.settleBooking('demo-x', 120, 'card');
ok(r.points >= 120 && L.demoSettlement('demo-x', 120).settled?.amount === 120, 'demo: rozliczenie zapisane');
await L.unsettleBooking('demo-x');
ok(L.demoSettlement('demo-x', 120).settled === null, 'demo: cofnięcie rozliczenia');
const st = await L.saveLoyaltySettings({ ...L.DEFAULT_SETTINGS, stampsVisits: 5 });
eq(st.stampsVisits, 5, 'demo: zapis zasad');
await assert.rejects(L.saveLoyaltySettings({ ...L.DEFAULT_SETTINGS, stampKinds: [] }), /zaznacz, co się liczy/); n++;
// 0026: osobne portfele — masaż płaci się dukatami masażysty, reszta portfelem Zapiecka
const wl = await L.loadWallet();
eq(L.walletFor(wl, null).balance, wl.balance, 'portfel Zapiecka dla sauny');
eq(L.walletFor(wl, 't-ania').balance, 170, 'masaż u Ani: portfel u Ani');
eq(L.walletFor(wl, 't-ania').name, 'Ania', 'nazwa portfela masażysty');
eq(L.walletFor(wl, 't-nieznany'), null, 'masażysta bez programu: brak portfela (nie płaci się dukatami Zapiecka)');
const tl = await L.saveTherapistLoyalty({ ...(await L.loadTherapistLoyalty()).settings, earnPerZloty: 2, stampsVisits: 4 });
eq(tl.settings.earnPerZloty, 2, 'masażysta zmienia swoje zasady (demo)');
eq((await L.loadTherapistRevenue('2026-12-01', '2026-12-09')).therapists, null, 'utarg masażysty bez podziału na innych');
console.log('OK', n, 'program lojalnościowy');
