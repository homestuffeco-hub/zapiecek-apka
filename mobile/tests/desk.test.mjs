// node --experimental-strip-types --import ./tests/register.mjs tests/desk.test.mjs
// Recepcja / Menedżer (0094): uprawnienia z konta, lista właściciela, kafelki roli, teksty historii; tryb przykładowy zachowuje się jak baza.
import assert from 'node:assert/strict';
globalThis.__ZAPIECEK_MODE__ = 'demo';
const { initBackend } = await import('../src/backend.ts');
await initBackend();
const D = await import('../src/desk.ts');
const H = await import('../src/history.ts');
const { deskTiles, ownerTiles } = await import('../src/panel-layout.ts');
const { routeOn } = await import('../src/app-config.ts');

let ok = 0;
const t = async (name, fn) => { await fn(); ok++; console.log('ok', name); };
const me = (more) => ({ id: 'u1', email: 'k@b.pl', fullName: 'Kasia', role: 'client', therapistId: null, ...more });

await t('rola z konta: tylko wyraźne „tak” coś włącza', () => {
  assert.deepEqual(D.deskFor('live', me({ desk: { phones: true, undo: false, reports: false } })), { phones: true, undo: false, reports: false });
  assert.deepEqual(D.deskFor('live', me({ desk: {} })), D.NO_RIGHTS, 'brak kluczy = nic dodatkowego');
  assert.deepEqual(D.deskFor('live', me({ desk: { phones: 'true', undo: 1, reports: null } })), D.NO_RIGHTS, 'dziwna wartość to nie zgoda');
});
await t('bez roli: stara baza, klient, właściciel, podgląd i dane przykładowe', () => {
  assert.equal(D.deskFor('live', me()), null, 'stara baza nie zna klucza');
  assert.equal(D.deskFor('live', me({ desk: null })), null);
  assert.equal(D.deskFor('live', null), null);
  assert.equal(D.deskFor('live', me({ role: 'admin', desk: { phones: true } })), null, 'właściciel i tak ma wszystko');
  assert.equal(D.deskFor('preview', me({ desk: { phones: true } })), null);
  assert.equal(D.deskFor('demo', me({ desk: { phones: true } })), null);
});
await t('przełącznik: właściciel zawsze, rola według ustawienia, klient nigdy', () => {
  for (const what of ['phones', 'undo', 'reports']) {
    assert.equal(D.deskMay({ isOwner: true, desk: null }, what), true);
    assert.equal(D.deskMay({ isOwner: false, desk: null }, what), false);
    assert.equal(D.deskMay({ isOwner: false, desk: D.NO_RIGHTS }, what), false);
    assert.equal(D.deskMay({ isOwner: false, desk: { ...D.NO_RIGHTS, [what]: true } }, what), true);
  }
  assert.deepEqual(D.RIGHTS.map((r) => r.key), ['phones', 'undo', 'reports']);
});
await t('teksty uprawnień i zaproszeń', () => {
  assert.equal(D.rightsText(D.NO_RIGHTS), 'bez dodatkowych uprawnień');
  assert.equal(D.rightsText({ phones: true, undo: false, reports: true }), 'widzi telefony, widzi raporty');
  assert.equal(D.personName({ name: ' ', email: 'k@b.pl' }), 'k@b.pl');
  assert.equal(D.personName({ name: null, email: null }), 'Osoba bez imienia');
  const data = (state) => ({ people: [], invites: [{ ...D.NO_RIGHTS, email: 'x@b.pl', createdAt: null, state }] });
  assert.match(D.invitedNotice('x@b.pl', { result: 'added', data: { people: [], invites: [] } }).message, /ma już dostęp/);
  assert.match(D.invitedNotice('x@b.pl', { result: 'invited', data: data('waiting') }).message, /po pierwszym logowaniu przez Google/);
  assert.equal(D.invitedNotice('x@b.pl', { result: 'invited', data: data('blocked') }).message, D.inviteText('blocked'));
});
await t('lista z bazy: braki i śmieci nie wywracają ekranu', () => {
  assert.deepEqual(D.parseDesk(null), { people: [], invites: [] });
  const r = D.parseDesk({ people: [{ id: 'a', name: 'Kasia', phones: true }, { name: 'bez id' }, null], invites: [{ email: 'x@b.pl', state: 'cokolwiek' }, {}] });
  assert.deepEqual(r.people, [{ phones: true, undo: false, reports: false, id: 'a', name: 'Kasia', email: null, createdAt: null, lastSeen: null, therapist: null }]);
  assert.deepEqual(r.invites, [{ phones: false, undo: false, reports: false, email: 'x@b.pl', createdAt: null, state: 'waiting' }]);
});
await t('dane przykładowe: zaproszenie, przełącznik, odebranie, cofnięcie', async () => {
  await assert.rejects(D.inviteDesk('jan', D.NO_RIGHTS), /Sprawdź adres/);
  const r = await D.inviteDesk(' Nowa@B.pl ', { phones: false, undo: true, reports: false });
  assert.equal(r.result, 'invited');
  assert.equal(r.data.invites.find((i) => i.email === 'nowa@b.pl')?.undo, true);
  await assert.rejects(D.inviteDesk('kasia@example.com', D.NO_RIGHTS), /ma już tę rolę/);
  const one = await D.saveDeskRight({ email: 'nowa@b.pl' }, 'phones', true);
  assert.deepEqual(one.invites.find((i) => i.email === 'nowa@b.pl') && [one.invites.find((i) => i.email === 'nowa@b.pl').phones, one.invites.find((i) => i.email === 'nowa@b.pl').undo], [true, true], 'reszta zostaje');
  const { people } = await D.saveDeskRight({ id: 'd-kasia' }, 'reports', true);
  assert.equal(people[0].reports, true);
  assert.equal((await D.revokeDesk('d-kasia')).people.length, 0);
  await assert.rejects(D.revokeDesk('d-kasia'), /nie ma już na liście/);
  await assert.rejects(D.saveDeskRight({ id: 'd-kasia' }, 'undo', true), /nie ma już na liście/);
  assert.ok(!(await D.cancelDeskInvite('nowa@b.pl')).invites.some((i) => i.email === 'nowa@b.pl'));
});
await t('stan wizyty na karcie klienta', () => {
  const now = new Date('2027-01-10T12:00:00Z'), before = new Date('2027-01-09T12:00:00Z'), after = new Date('2027-01-11T12:00:00Z');
  const s = (status, settled, start) => D.visitState({ status, settled, start }, now);
  assert.deepEqual([s('confirmed', false, after), s('confirmed', false, before), s('confirmed', true, before), s('cancelled', false, after), s('no_show', false, before), s('pending', false, after)],
    ['umówiona', 'nierozliczona', 'rozliczona', 'odwołana', 'nieobecność', 'czeka na potwierdzenie']);
});
await t('klient z bazy: ukryty telefon to brak telefonu, bon na usługę nie ma kwoty', () => {
  const c = D.parseClient({ id: 'c', name: 'Ala', phone: null, visits: [{ id: 'b', status: 'confirmed' }], passes: [{ id: 'p', number: 3, entries: 5, left: 2, status: 'active' }],
    vouchers: [{ id: 'v', number: 4, kind: 'service', balance: 100, status: 'pending' }] });
  assert.deepEqual([c.phone, c.email, c.visits[0].start, c.passes[0].left, c.vouchers[0].balance, c.vouchers[0].pending], [null, null, null, 2, null, true]);
  assert.deepEqual(D.parseClient(null).visits, []);
});
await t('wydarzenia: bez terminu pomijane, miejsca po polsku', () => {
  const [e, ...rest] = D.parseEvents([{ id: 'e', title: 'Noc', start: '2027-01-10T18:00:00Z', end: '2027-01-10T22:00:00Z', taken: 3, capacity: 15, waiting: 2 }, { id: 'x' }]);
  assert.equal(rest.length, 0);
  assert.equal(D.seatsText(e), '3 z 15 miejsc · czeka 2');
  assert.equal(D.seatsText({ taken: 0, capacity: 1, waiting: 0 }), '0 z 1 miejsca');
});

const counts = { newInquiries: 2, vouchers: { pending: 1, active: 12 }, passes: { pending: 0, active: 4 } };
await t('kafelki roli: tylko dozwolone, raporty z przełącznikiem', () => {
  const to = (reports) => deskTiles(counts, { reports }).map((x) => x.to);
  assert.deepEqual(to(false), ['/plan', '/admin/znajdz-klienta', '/admin/zapytania', '/admin/bony', '/admin/karnety', '/admin/goscie']);
  assert.deepEqual(to(true), [...to(false), '/admin/raporty']);
  const tiles = deskTiles(counts, { reports: true });
  assert.ok(tiles.every((x) => x.group === 'dzis' && x.sub.length <= 28), 'jedna grupa, krótkie podpisy');
  assert.equal(tiles.find((x) => x.to === '/admin/zapytania').sub, '2 nowe');
  assert.equal(deskTiles({ newInquiries: 0, vouchers: null, passes: null }, { reports: true }).length, tiles.length, 'bez danych kafelki i tak są');
});
await t('wyłączona funkcja chowa też kafelek recepcji', () => {
  const off = { wydarzenia: false, wynajem: false };
  assert.equal(routeOn(off, '/admin/goscie'), false);
  assert.equal(routeOn({ wydarzenia: true }, '/admin/goscie'), true);
});
await t('kafelek właściciela prowadzi do ekranu roli', () => {
  const all = ownerTiles({ ...counts, services: 1, therapists: 1, categories: 1, breakMin: 0, sauna: null, events: 0, posts: 0, articles: 0, payments: null });
  assert.deepEqual(all.filter((x) => x.to === '/admin/recepcja').map((x) => x.label), ['Recepcja / Menedżer']);
});

const say = (action, detail = {}, kind = 'booking') => H.changeText({ action, detail, kind });
await t('historia: każda czynność po polsku', () => {
  assert.equal(say('created'), 'Nowa rezerwacja');
  assert.equal(say('created', { amount: 250, with: 'cash' }, 'voucher'), 'Sprzedaż: 250 zł · gotówka');
  assert.equal(say('created', { amount: 600, unpaid: true }, 'pass'), 'Nowy karnet, do opłacenia: 600 zł');
  assert.equal(say('created', {}, 'rental'), 'Nowe zapytanie albo wynajem');
  assert.equal(say('cancelled'), 'Odwołanie');
  assert.equal(say('cancelled', {}, 'voucher'), 'Anulowanie');
  assert.equal(say('settled', { amount: 170.5, with: 'card' }), 'Rozliczenie: 170,50 zł · karta');
  assert.equal(say('unsettled', { amount: 170 }), 'Cofnięte rozliczenie: 170 zł');
  assert.equal(say('edited', { fields: ['name', 'phone', 'nowe'] }), 'Poprawka: imię, telefon, nowe');
  assert.equal(say('edited', { fields: ['note', 'clientNote'] }), 'Poprawka: notatka, uwagi klienta');
  assert.equal(say('service', { serviceFrom: 'Masaż 60 min', serviceTo: 'Masaż 90 min', priceFrom: 170, priceTo: 220 }), 'Inny masaż: Masaż 60 min → Masaż 90 min · cena: 170 zł → 220 zł');
  assert.equal(say('price', { priceFrom: null, priceTo: 100 }), 'Zmiana: cena: brak → 100 zł');
  assert.equal(say('seats', { seatsFrom: 2, seatsTo: 4 }), 'Liczba osób: 2 → 4');
  assert.equal(say('extended', { dayFrom: '2027-01-10', dayTo: '2027-02-10' }, 'pass'), 'Zmiana ważności: do 10.02.2027');
  assert.equal(say('used', { entries: 2 }, 'pass'), 'Użycie: 2 wejścia');
  assert.equal(say('undone', { amount: 50 }, 'voucher'), 'Cofnięte użycie: 50 zł');
  assert.equal(say('used', {}, 'voucher'), 'Użycie');
  assert.equal(say('czegos_takiego_nie_znam'), 'Zmiana stanu');
  assert.match(say('moved', { from: '2027-01-10T14:00:00Z', to: '2027-01-11T15:00:00Z', therapistFrom: 'Ania', therapistTo: 'Darek' }), /^Zmiana: .+ → .+ · Ania → Darek$/);
  assert.equal(say('moved', { from: 'śmieci', to: null }), 'Zmiana');
  // wynajem: ten sam początek, dłużej do końca dnia
  const rent = (h) => new Date(2027, 0, 10, h).toISOString();
  assert.match(say('moved', { from: rent(16), fromEnd: rent(19), to: rent(16), toEnd: rent(22) }), /^Zmiana: .+16:00–19:00 → .+16:00–22:00$/);
  assert.match(say('moved', { from: rent(16), fromEnd: rent(19), to: rent(20), toEnd: rent(26) }), /→ .+20:00 – .+02:00$/);
});
await t('historia: kto, co i strony', async () => {
  assert.equal(H.whoText({ who: 'Kasia Lis', role: 'desk' }), 'Kasia Lis (recepcja)');
  assert.equal(H.whoText({ who: null, role: 'client' }), 'klient');
  assert.equal(H.whoText({ who: null, role: 'system' }), 'automat');
  assert.equal(H.itemText({ kind: 'voucher', title: null, start: null }), 'Bon');
  assert.deepEqual(H.parseHistory([{ id: '7', role: 'ktoś', kind: 'coś', detail: 'x' }]).map((e) => [e.id, e.role, e.kind, e.detail]), [[7, 'system', 'booking', {}]]);
  assert.equal((await H.loadHistory({})).length, 3);
  assert.equal((await H.loadHistory({ before: 1 })).length, 0);
  assert.ok((await H.loadHistory({ item: { kind: 'voucher', id: 'x' } })).every((e) => e.kind === 'voucher'));
});
console.log(`${ok} ok`);
