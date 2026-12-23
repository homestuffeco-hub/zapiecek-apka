// Zapis się udał, a sieć padła przy pobieraniu świeżych danych: ekran dostaje sukces, widać zapisaną zmianę, a sesja dowiaduje się o starych danych.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/after-save.test.mjs
import assert from 'node:assert/strict';
import { check, count, db, done, NO_NETWORK } from './live-client.mjs';

const backend = await import('../src/backend.ts');
await backend.initBackend();
const av = await import('../src/availability.ts'), sa = await import('../src/sauna.ts'), vo = await import('../src/vouchers.ts');
const pa = await import('../src/passes.ts'), ca = await import('../src/catalog.ts'), re = await import('../src/rental.ts');
const { getRentalState } = re;

const H = 3_600_000, at = (h) => new Date(Math.ceil(Date.now() / H) * H + h * H), iso = (h) => at(h).toISOString();
const day = '2027-03-01'; // poniedziałek
const evening = (date, more = {}) => ({ date, sessionId: `s-${date}`, start: `${date}T16:00:00Z`, end: `${date}T22:00:00Z`, capacity: 23, taken: 20, left: 3, price: 79, status: 'open', ...more });
const event = (id, h, more = {}) => ({ id, typeId: 'n', type: 'Noc saunowa', title: `Wydarzenie ${id}`, start: iso(h), end: iso(h + 3), capacity: 10, taken: 2, left: 8, price: 100, status: 'open', photos: ['site/a.jpg'], hideSeats: false, ...more });
const service = (id, categoryId, more = {}) => ({ id, categoryId, name: `Masaż ${id}`, short: '', description: '', visible: true, variants: [{ id: `v-${id}`, minutes: 60, price: 150 }], ...more });
const therapist = (id, more = {}) => ({ id, name: `Osoba ${id}`, bio: '', external: false, active: true, allServices: false, serviceIds: ['m1'], color: '#111111', ...more });
const offer = (id, more = {}) => ({ id, kind: 'amount', title: `Oferta ${id}`, description: '', price: 100, people: 1, validMonths: 6, visible: true, ...more });
Object.assign(db.answers, {
  app_me: { id: 'u-t1', role: 'client', fullName: 'Ania', therapistId: 't1' },
  app_availability: { busy: [{ roomId: 'r1', therapistId: 't1', start: iso(1), end: iso(2), breakMin: 15 }], shifts: [{ id: 'z1', therapistId: 't1', start: iso(0), end: iso(8) }],
    rules: { breakMin: 15, stepMin: 30, leadMin: 60, cancelHours: null, breaks: [{ therapistId: 't1', variantId: null, minutes: 10 }], therapists: [] } },
  app_sauna_evenings: { serviceId: 'sauna', name: 'Wieczór', price: 79, capacity: 23, hours: { 1: ['17:00', '23:00'] }, evenings: [evening(day), evening('2027-03-02', { status: 'closed', start: null, end: null, taken: 0, left: 23 })] },
  app_events: ({ p_all }) => ({ types: [{ id: 'n', name: 'Noc saunowa' }], events: [event('e1', 24), event('e2', 48, { waiting: 1, meWaiting: true }), ...(p_all ? [event('old', -48, { status: 'past' })] : [])] }),
  app_my_vouchers: [{ id: 'v1', number: 1, title: 'Bon', value: 100, state: 'pending' }], app_my_passes: [{ id: 'k1', number: 1, title: 'Karnet', state: 'pending' }],
  admin_voucher_offers: { offers: [offer('o1'), offer('o2')], settings: { minAmount: 50 } }, app_voucher_shop: { offers: [], settings: {} },
  admin_pass_offers: [offer('o1', { serviceId: 'm1', entries: 5 }), offer('o2', { serviceId: 'm1', entries: 5 })], app_pass_shop: { offers: [], settings: {} },
  app_catalog: { categories: [{ id: 'c1', name: 'Ciało', sort: 0 }, { id: 'c2', name: 'Twarz', sort: 1 }], services: [service('m1', 'c1'), service('m2', 'c1')], therapists: [therapist('t1'), therapist('t2')], rooms: [{ id: 'r1', name: 'Gabinet', bufferMin: 0 }] },
  app_my_rentals: [{ id: 'w1', status: 'new', packages: [] }], app_rental: { packages: [], busy: [] },
  shift_add: 'z2', book_appointment: 'b1', book_sauna_evening: 'b2', book_session: 'b3', claim_voucher: { ok: true, voucher: { id: 'v2', number: 2, title: 'Prezent', state: 'active' } },
  admin_save_event: ({ p }) => p.id ?? 'e3', admin_duplicate_event: 'e4', admin_remove_event: ({ p_id }) => (p_id === 'e1' ? { deleted: true, cancelledBookings: 0 } : { deleted: false, cancelledBookings: 2 }),
  admin_hide_old_events: 1, admin_copy_week_prices: 4, admin_save_sauna_settings: { keptWithGuests: 1 }, admin_save_voucher_offer: ({ p }) => p.id ?? 'o3', admin_save_pass_offer: ({ p }) => p.id ?? 'o3',
  admin_delete_voucher_offer: 'deleted', admin_delete_pass_offer: 'archived', admin_save_service: ({ p }) => (p.id.startsWith('m') ? p.id : 'm3'), admin_duplicate_service: 'm4', admin_save_category: ({ p }) => p.id ?? 'c3',
  admin_save_therapist: ({ p }) => (p.id.startsWith('t') ? p.id : 't3'), admin_delete_therapist: ({ p_id }) => (p_id === 't1' ? 'deactivated' : 'deleted'), admin_link_therapist_account: 'linked',
  therapist_save_service: 'm5', therapist_service_action: 'hide', admin_save_rental_settings: ({ p }) => ({ ...p, packages: p.packages.map((x, i) => ({ ...x, key: x.key || `nowy-${i}` })) }),
});
const READS = ['app_availability', 'app_sauna_evenings', 'app_events', 'app_my_vouchers', 'app_my_passes', 'admin_voucher_offers', 'app_voucher_shop', 'admin_pass_offers', 'app_pass_shop', 'app_catalog', 'app_my_rentals', 'app_rental', 'admin_rental_settings'];
const stale = [];
backend.setOnStale?.((m) => stale.push(m));
const fresh = () => Promise.all([av.reloadAvailability(), sa.reloadSauna(), sa.reloadEvents(), sa.reloadOwnerEvents(), vo.loadMyVouchers(true), vo.voucherAdmin.offers(), pa.loadMyPasses(true), pa.passAdmin.offers(), ca.reloadCatalog(true), re.loadMyRentals(true)]);
await backend.fetchMe();

/** Zapis `fn` udany, każdy odczyt bez sieci: brak błędu, zapis poszedł raz, sesja wie, że dane są stare, `see` sprawdza ekran. */
const saved = (name, fn, run, see = () => {}, notified = true) => check(name, async () => {
  await fresh();
  db.calls = []; stale.length = 0; db.fail = new Set(READS);
  let r;
  try { r = await run(); } finally { db.fail = new Set(); }
  assert.equal(count(fn), 1, `${fn} wysłane ${count(fn)} razy`);
  if (notified) assert.deepEqual([...new Set(stale)], [NO_NETWORK], 'sesja nie dostała sygnału, że dane są stare');
  await see(r);
});

// ---------- masaż i grafik ----------
const A = () => av.getAvailability();
const slot = { serviceId: 'm1', variantId: 'v-m1', roomId: 'r1', therapistId: 't1', start: at(4), durationMin: 60 };
await saved('rezerwacja masażu', 'book_appointment', () => av.bookMassage(slot), (id) => {
  assert.equal(id, 'b1');
  assert.deepEqual(A().busy.at(-1), { roomId: 'r1', therapistId: 't1', start: at(4), end: at(5), breakMin: 10 });
});
await saved('odwołanie wizyty', 'cancel_booking', () => av.cancelBooking('b1'));
await saved('nowy dyżur', 'shift_add', () => av.addShift('t1', at(10), at(12)), (r) => { assert.equal(r, null); assert.deepEqual(A().shifts.map((x) => x.id), ['z1', 'z2']); });
await saved('usunięcie dyżuru', 'shift_remove', () => av.removeShift('z1'), (r) => { assert.equal(r, null); assert.deepEqual(A().shifts, []); });
await saved('zasady masażu', 'admin_save_massage_rules', () => av.saveMassageRules({ leadMin: 120, rooms: [{ id: 'r1', bufferMin: 5 }] }), () => assert.deepEqual([A().rules.leadMin, A().rules.breakMin, 'rooms' in A().rules], [120, 15, false]));
await saved('przerwa masażysty (swoja, bez id)', 'therapist_save_break', () => av.saveBreak({ variantId: null, minutes: 45 }), () => assert.deepEqual(A().rules.breaks, [{ therapistId: 't1', variantId: null, minutes: 45 }]));
await saved('własne zasady masażysty', 'therapist_save_rules', () => av.saveTherapistRules({ leadMin: 180, maxPerDay: 4 }), () => assert.deepEqual(A().rules.therapists.t1, { leadMin: 180, maxPerDay: 4 }));
await saved('wolne masażysty', 'therapist_time_off_add', () => av.addTimeOff({ start: at(30), end: at(40), reason: '' }), () => assert.deepEqual(A().busy.at(-1), { roomId: null, therapistId: 't1', start: at(30), end: at(40) }));
await saved('usunięcie wolnego', 'therapist_time_off_remove', () => av.removeTimeOff({ timeOffId: 'x' }));

// ---------- sauna i wydarzenia ----------
const S = () => sa.getSaunaState(), eve = (d = day) => sa.eveningOn(d), ev = (id, list = 'ownerEvents') => S()[list].find((e) => e.id === id);
await saved('zapis na wieczór', 'book_sauna_evening', () => sa.bookEvening(day, 3), (id) => { assert.equal(id, 'b2'); assert.deepEqual([eve().taken, eve().left, eve().mine, eve().status], [23, 0, 3, 'full']); });
await saved('bilet na wydarzenie', 'book_session', () => sa.bookEvent('e1', 2), (id) => { assert.equal(id, 'b3'); assert.deepEqual([ev('e1', 'events').taken, ev('e1', 'events').left, ev('e1', 'events').mine, ev('e1', 'events').status], [4, 6, 2, 'open']); });
await saved('lista oczekujących', 'join_waitlist', () => sa.joinWaitlist('e1', 1), () => assert.deepEqual([ev('e1', 'events').meWaiting, ev('e1', 'events').waiting], [true, 1]));
await saved('wypisanie z listy oczekujących', 'leave_waitlist', () => sa.leaveWaitlist('e2'), () => assert.deepEqual([ev('e2', 'events').meWaiting, ev('e2', 'events').waiting], [false, 0]));
await saved('ustawienia sauny', 'admin_save_sauna_settings', () => sa.saunaAdmin.saveSettings({ price: 90 }), (r) => { assert.deepEqual(r, { keptWithGuests: 1, keptByHand: 0 }); assert.deepEqual([S().sauna.price, S().sauna.capacity], [90, 23]); });
await saved('zamknięcie dnia', 'admin_set_sauna_evening', () => sa.saunaAdmin.setEvening(day, false), () => assert.equal(eve().status, 'closed'));
await saved('własne godziny dnia', 'admin_set_sauna_hours', () => sa.saunaAdmin.setHours('2027-03-02', ['12:00', '00:00']), () => assert.deepEqual([sa.hoursText(eve('2027-03-02')), eve('2027-03-02').status], ['12:00–24:00', 'open']));
await saved('cena wieczoru', 'admin_set_evening_price', () => sa.saunaAdmin.setPrice(day, 65), () => assert.equal(eve().price, 65));
await saved('ceny na kolejny tydzień', 'admin_copy_week_prices', () => sa.saunaAdmin.copyWeek(day), (n) => assert.equal(n, 4));
await saved('gość z telefonu', 'admin_add_guest', () => sa.saunaAdmin.addGuest({ sessionId: 'e1', day: null, seats: 2, name: 'Jan', phone: '' }), () => assert.deepEqual([ev('e1').taken, ev('e1').left], [4, 6]));
await saved('odwołanie gościa', 'cancel_booking', () => sa.saunaAdmin.cancelGuest('b9'));
const draft = { typeId: 'n', title: ' Ceremonia ', description: '', start: at(30), end: at(33), capacity: 12, price: 80 };
await saved('nowe wydarzenie jest na liście właściciela i klienta', 'admin_save_event', () => sa.saunaAdmin.saveEvent(draft), (id) => {
  assert.equal(id, 'e3');
  assert.deepEqual([ev('e3').title, ev('e3').type, ev('e3').left, ev('e3').status], ['Ceremonia', 'Noc saunowa', 12, 'open']);
  assert.deepEqual(S().events.map((e) => e.id), ['e1', 'e3', 'e2']);
});
await saved('zmienione wydarzenie: nowa nazwa, zapisani goście zostają', 'admin_save_event', () => sa.saunaAdmin.saveEvent({ ...draft, id: 'e1', capacity: 2 }), () => assert.deepEqual([ev('e1').title, ev('e1').taken, ev('e1').status, ev('e1').photos], ['Ceremonia', 2, 'full', ['site/a.jpg']]));
await saved('powielone wydarzenie da się od razu otworzyć', 'admin_duplicate_event', () => sa.saunaAdmin.duplicateEvent('e1', 7), (id) => {
  const later = at(24); later.setDate(later.getDate() + 7);
  assert.equal(id, 'e4'); assert.deepEqual([+ev('e4').start, ev('e4').taken, ev('e4').left], [+later, 0, 10]);
});
await saved('usunięte wydarzenie', 'admin_remove_event', () => sa.saunaAdmin.removeEvent('e1'), (r) => { assert.equal(r.deleted, true); assert.equal(ev('e1') ?? ev('e1', 'events'), undefined); });
await saved('odwołane wydarzenie', 'admin_remove_event', () => sa.saunaAdmin.removeEvent('e2'), () => { assert.equal(ev('e2').status, 'cancelled'); assert.equal(ev('e2', 'events'), undefined); });
await saved('wydarzenie zdjęte z listy', 'admin_hide_event', () => sa.hideEvent('old'), () => assert.equal(ev('old'), undefined));
await saved('minione wydarzenia zdjęte z listy', 'admin_hide_old_events', () => sa.hideOldEvents(), (n) => { assert.equal(n, 1); assert.equal(ev('old'), undefined); });

// ---------- bony i karnety ----------
const V = () => vo.getVoucherState(), P = () => pa.getPassState();
await saved('anulowanie zamówienia bonu', 'cancel_my_voucher_order', () => vo.cancelMyOrder('v1'), () => assert.equal(V().mine[0].state, 'cancelled'));
await saved('dodanie otrzymanego bonu', 'claim_voucher', () => vo.claimVoucher('ZAP-K7M2-9QX4'), (v) => { assert.equal(v.id, 'v2'); assert.deepEqual(V().mine.map((x) => x.id), ['v2', 'v1']); });
await saved('anulowanie zamówienia karnetu', 'cancel_my_pass_order', () => pa.cancelMyPassOrder('k1'), () => assert.equal(P().mine[0].state, 'cancelled'));
const vDraft = { kind: 'service', title: ' Relaks ', description: '', price: '120,50', serviceId: 'm1', variantId: 'v-m1', people: 1, validMonths: null, visible: true, evening: undefined };
await saved('nowy bon w ofercie', 'admin_save_voucher_offer', () => vo.voucherAdmin.saveOffer(vDraft), (id) => { const o = V().adminOffers.find((x) => x.id === id); assert.deepEqual([o.title, o.price, o.service, o.minutes, o.validMonths], ['Relaks', 120.5, 'Masaż m1', 60, 6]); });
await saved('bon w ofercie ukryty', 'admin_set_voucher_offer_visible', () => vo.voucherAdmin.setOfferVisible('o1', false), () => assert.equal(V().adminOffers[0].visible, false));
await saved('bon w ofercie przesunięty', 'admin_move_voucher_offer', () => vo.voucherAdmin.moveOffer('o1', 1), () => assert.deepEqual(V().adminOffers.map((o) => o.id), ['o2', 'o1']));
await saved('bon w ofercie usunięty', 'admin_delete_voucher_offer', () => vo.voucherAdmin.deleteOffer('o1'), (r) => { assert.equal(r, 'deleted'); assert.deepEqual(V().adminOffers.map((o) => o.id), ['o2']); });
await saved('ustawienia bonów', 'admin_save_voucher_settings', () => vo.voucherAdmin.saveSettings({ minAmount: 100 }), () => assert.equal(V().settings.minAmount, 100));
const pDraft = { title: 'Karnet 5', description: '', serviceId: 'm1', variantId: 'v-m1', entries: 5, price: '600', validMonths: 3, visible: true };
await saved('nowy karnet w ofercie', 'admin_save_pass_offer', () => pa.passAdmin.saveOffer(pDraft), (id) => { const o = P().adminOffers.find((x) => x.id === id); assert.deepEqual([o.title, o.price, o.kind, o.service, o.minutes, o.entries], ['Karnet 5', 600, 'massage', 'Masaż m1', 60, 5]); });
await saved('karnet w ofercie ukryty', 'admin_set_pass_offer_visible', () => pa.passAdmin.setOfferVisible('o1', false), () => assert.equal(P().adminOffers[0].visible, false));
await saved('karnet w ofercie przesunięty', 'admin_move_pass_offer', () => pa.passAdmin.moveOffer('o2', -1), () => assert.deepEqual(P().adminOffers.map((o) => o.id), ['o2', 'o1']));
await saved('karnet w ofercie usunięty', 'admin_delete_pass_offer', () => pa.passAdmin.deleteOffer('o1'), (r) => { assert.equal(r, 'archived'); assert.deepEqual(P().adminOffers.map((o) => o.id), ['o2']); });

// ---------- katalog ----------
const C = () => ca.getCatalog(), svc = (id) => C().services.find((x) => x.id === id), per = (id) => C().therapists.find((x) => x.id === id);
await saved('nowy masaż ma numer z bazy', 'admin_save_service', () => ca.catalog.saveService({ ...service('s-nowy', 'c2'), name: ' Stopy ' }), (id) => { assert.equal(id, 'm3'); assert.equal(svc('m3').name, 'Stopy'); });
await saved('powielony masaż', 'admin_duplicate_service', () => ca.catalog.duplicateService('m1'), (id) => { assert.equal(id, 'm4'); assert.deepEqual([svc('m4').name, svc('m4').visible], ['Masaż m1 (kopia)', false]); });
await saved('ukryty masaż', 'admin_set_service_visible', () => ca.catalog.setVisible('m1', false), () => assert.equal(svc('m1').visible, false));
await saved('masaż w archiwum', 'admin_archive_service', () => ca.catalog.archiveService('m1'), () => assert.equal(svc('m1').archived, true));
await saved('masaż przywrócony', 'admin_restore_service', () => ca.catalog.restoreService('m1'), () => assert.equal(svc('m1').archived, false));
await saved('masaż przesunięty', 'admin_move_service', () => ca.catalog.moveService('m1', 1), () => assert.deepEqual(C().services.map((x) => x.id), ['m2', 'm1']));
await saved('nowa kategoria', 'admin_save_category', () => ca.catalog.addCategory('Stopy'), (r) => { assert.equal(r, null); assert.deepEqual(C().categories.at(-1), { id: 'c3', name: 'Stopy', sort: 2 }); });
await saved('kategoria z nową nazwą', 'admin_save_category', () => ca.catalog.renameCategory('c1', 'Plecy'), (r) => { assert.equal(r, null); assert.equal(C().categories[0].name, 'Plecy'); });
await saved('kategoria przesunięta', 'admin_move_category', () => ca.catalog.moveCategory('c1', 1), () => assert.deepEqual(C().categories.map((x) => x.id), ['c2', 'c1']));
await saved('kategoria usunięta, masaże zostają', 'admin_delete_category', () => ca.catalog.removeCategory('c1'), () => assert.deepEqual([C().categories.length, svc('m1').categoryId], [1, null]));
await saved('nowy masażysta', 'admin_save_therapist', () => ca.catalog.saveTherapist(therapist('nowy')), (id) => { assert.equal(id, 't3'); assert.equal(per('t3').name, 'Osoba nowy'); });
await saved('masażysta z historią jest tylko wyłączony', 'admin_delete_therapist', () => ca.catalog.removeTherapist('t1'), (r) => { assert.equal(r, 'deactivated'); assert.equal(per('t1').active, false); });
await saved('masażysta usunięty', 'admin_delete_therapist', () => ca.catalog.removeTherapist('t2'), () => assert.equal(per('t2'), undefined));
await saved('masażysta przesunięty', 'admin_move_therapist', () => ca.catalog.moveTherapist('t1', 1), () => assert.deepEqual(C().therapists.map((x) => x.id), ['t2', 't1']));
await saved('kto robi masaż', 'admin_set_therapist_does', () => ca.catalog.setTherapistDoes('t2', 'm2', true), () => assert.equal(per('t2').allServices, true));
await saved('konto masażysty', 'admin_link_therapist_account', () => ca.catalog.linkTherapistAccount('t1', 'ania@example.com'), (r) => { assert.equal(r, 'linked'); assert.equal(per('t1').accountEmail, 'ania@example.com'); });
await saved('masażysta sam zarządza ofertą', 'admin_set_therapist_self', () => ca.catalog.setTherapistSelf('t1', true), () => assert.equal(per('t1').selfManage, true));
await saved('własny masaż masażysty', 'therapist_save_service', () => ca.ownServices.save(undefined, service('x', null)), (id) => assert.equal(id, 'm5'));
await saved('własny masaż: ukrycie', 'therapist_service_action', () => ca.ownServices.action(undefined, 'm1', 'hide'), (r) => assert.equal(r, 'hide'));
await saved('własny opis masażu', 'therapist_save_text', () => ca.ownServices.saveText(undefined, { serviceId: 'm1', short: 'a', description: 'b' }));
await saved('własny czas masażu', 'therapist_save_variant', () => ca.ownServices.saveVariant(undefined, { serviceId: 'm1', minutes: 45, price: 100 }));
await saved('własny czas masażu usunięty', 'therapist_save_variant', () => ca.ownServices.removeVariant(undefined, 'm1', 'v-m1'));
await saved('masażysta: robię ten masaż (swoje, bez id)', 'therapist_set_service', () => ca.setTherapistService(undefined, 'm1', false), () => assert.deepEqual([per('t1').serviceIds, per('t2').serviceIds], [[], ['m1']]));
await saved('masażysta: własna cena (swoja, bez id)', 'therapist_set_price', () => ca.setTherapistPrice(undefined, 'v-m1', true, 170), () => assert.deepEqual([per('t1').prices['v-m1'], per('t2').prices['v-m1']], [{ offered: true, price: 170 }, undefined]));
await saved('profil masażysty (swój, bez id)', 'therapist_save_profile', () => ca.saveTherapistProfile({ bio: ' Nowy opis ', photoPath: 'p.jpg' }), () => assert.deepEqual([per('t1').bio, per('t1').photo, per('t2').bio], ['Nowy opis', 'p.jpg', '']));

// ---------- wynajem ----------
await saved('wycofana prośba o wynajem', 'cancel_my_rental_request', () => re.cancelMyRental('w1'), () => assert.equal(getRentalState().mine[0].status, 'cancelled'));
await saved('cennik wynajmu: ekran dostaje to, co zapisała baza', 'admin_save_rental_settings', () => re.saveRentalAdmin({ ...re.DEFAULT_RENTAL, packages: [{ ...re.DEFAULT_RENTAL.packages[0], key: '', name: 'Namiot' }] }),
  (s) => assert.deepEqual(s.packages.map((p) => [p.key, p.name]), [['nowy-0', 'Namiot']]), false);

// ---------- kontrola: sieć działa, zapis odrzucony ----------
await check('gdy sieć działa, liczą się dane z bazy, a nie zmiana naniesiona na ekran', async () => {
  await fresh(); stale.length = 0;
  await sa.bookEvent('e1', 2);
  assert.deepEqual([ev('e1', 'events').taken, stale.length], [2, 0]);
});
await check('nieudany zapis nadal jest błędem i nie zmienia ekranu', async () => {
  await fresh(); db.fail = new Set(['book_session', 'shift_add', 'admin_set_service_visible']);
  await assert.rejects(sa.bookEvent('e1', 2), (e) => e.message === NO_NETWORK && e.code === 'network');
  await assert.rejects(ca.catalog.setVisible('m1', false), { message: NO_NETWORK });
  assert.equal(await av.addShift('t1', at(10), at(12)), NO_NETWORK);
  db.fail = new Set();
  assert.deepEqual([ev('e1', 'events').taken, svc('m1').visible, A().shifts.length], [2, true, 1]);
});
done();
