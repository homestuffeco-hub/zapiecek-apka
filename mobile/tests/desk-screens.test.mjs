// node --experimental-strip-types --import ./tests/register.mjs tests/desk-screens.test.mjs
// Recepcja / Menedżer (0094) na prawdziwych ekranach i sztucznej bazie: zamknięte adresy, schowane części właściciela,
// ceny i ukryty telefon nie wychodzą z ekranu, a rola odebrana w trakcie pracy zamyka Panel.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { all, asked, button, check, chosen, close, db, done, hold, idle, open, press, routes, sent, show, signInOwner, sleep, text, type, yes } from './panel.mjs';

// kilka ekranów bierze z telefonu i z src/ rzeczy, których wspólne atrapy nie mają
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(name, context, next) {
  const r = await next(name, context);
  const more = name === 'react-native' ? " export const FlatList = 'FlatList', Keyboard = { dismiss() {} }, LayoutAnimation = null;"
    : /[/]appearance$/.test(name) ? ' export const saveOwnerTheme = async () => {}, saveMyTheme = async () => {}, setPreview = () => {}, getAppearance = () => ({ mine: null });' : '';
  return more && r.url.startsWith('data:') ? { ...r, url: r.url + encodeURIComponent(more) } : r;
}`));

const SCREENS = readdirSync(new URL('../app/admin/', import.meta.url)).filter((f) => f.endsWith('.tsx')).map((f) => f.slice(0, -4)).sort();
const source = (f) => readFileSync(new URL(`../app/admin/${f}.tsx`, import.meta.url), 'utf8');
// ekrany, z których korzysta recepcja; każdy nowy ekran Panelu jest poza tą listą, czyli tylko dla właściciela
const OPEN = ['bon', 'bon-nowy', 'bony', 'goscie', 'karnet', 'karnet-nowy', 'karnety', 'raporty', 'rezerwacja', 'wynajem-nowy', 'zapytania', 'zapytanie', 'znajdz-klienta'].sort();
const CLOSED = 'poza rolą Recepcja / Menedżer';

const person = (desk, more = {}) => ({ id: 'u1', email: 'u1@example.com', fullName: 'Kasia', role: 'client', therapistId: null, methods: ['google'], desk, ...more });
const NONE = { phones: false, undo: false, reports: false };
const inquiry = { id: 'q1', status: 'accepted', kind: 'sauna', name: 'Ola Wynajem', phone: null, email: null, hasAccount: true, people: 4, price: 540, quote: 540, packages: [], whisks: 0, ownerNote: null,
  start: new Date(Date.now() + 86_400_000).toISOString(), end: new Date(Date.now() + 97_200_000).toISOString(), createdAt: new Date().toISOString(), byOwner: false };
const voucher = { id: 'v1', number: 7, kind: 'amount', title: 'Bon 300 zł', value: 300, balance: 300, state: 'active', code: '••••-9QX4', codeHidden: true, validUntil: '2030-01-01', createdAt: '2026-12-01T10:00:00Z',
  redemptions: [{ id: 5, amount: 50, at: '2026-12-02T10:00:00Z', undone: false }] };
const pass = { id: 'k1', number: 3, title: 'Karnet 5', serviceId: 's1', entries: 5, left: 4, price: 600, state: 'active', validUntil: '2030-01-01', createdAt: '2026-12-01T10:00:00Z', holderName: 'Filip',
  uses: [{ id: 9, entries: 1, at: '2026-12-02T10:00:00Z', undone: false }] };
await signInOwner({ app_me: person(NONE), admin_inquiries: [inquiry], admin_vouchers: [voucher], admin_voucher: voucher, admin_passes: [pass], admin_pass: pass,
  admin_voucher_overview: { pending: 1, active: 2, expiringSoon: 0 }, admin_pass_overview: { pending: 0, active: 1, entriesLeft: 4, expiringSoon: 0 },
  admin_voucher_offers: { offers: [], settings: { minAmount: 50, maxAmount: 2000 } }, admin_pass_offers: { offers: [] }, admin_find_clients: [], admin_rental_settings: { packages: [] }, desk_events: [],
  admin_rental_messages: null });
const ses = await import('../src/session.ts');
const asRole = async (me) => { db.answers.app_me = me; await ses.retry(); await idle(); close(); };
const words = (view) => text(view());

await check('lista ekranów recepcji w kodzie jest taka jak tutaj, reszta Panelu ma bramkę właściciela', () => {
  assert.deepEqual(SCREENS.filter((f) => /<DeskGate/.test(source(f))), OPEN);
  assert.deepEqual(SCREENS.filter((f) => !/<DeskGate|<OwnerGate/.test(source(f))), ['rozlicz'], 'rozlicz ma własne sprawdzenie (także masażysta)');
  for (const f of SCREENS) if (f !== 'rozlicz') assert.match(source(f), /export default function \w+\(\) \{\s*return <(Desk|Owner)Gate title=/, `${f}: bramka obejmuje cały ekran`);
});
for (const f of SCREENS.filter((x) => !OPEN.includes(x) && x !== 'rozlicz')) {
  await check(`adres wpisany wprost: /admin/${f} jest zamknięty i o nic nie pyta bazy`, async () => {
    const before = db.calls.length;
    const view = await open(`admin/${f}`, { id: 'x' });
    assert.ok(words(view).includes(CLOSED), words(view).slice(0, 160));
    assert.deepEqual(db.calls.slice(before).filter((c) => /^admin_/.test(c.fn)), []);
  });
}
await check('raporty: zamknięte bez przełącznika, otwarte z przełącznikiem', async () => {
  assert.ok(words(await open('admin/raporty')).includes(CLOSED));
  await asRole(person({ ...NONE, reports: true }));
  const now = words(await open('admin/raporty'));
  await asRole(person(NONE));
  assert.ok(!now.includes(CLOSED));
});
await check('raporty: udział masażystów w bonach i karnetach oraz droga do nierozliczonych wizyt', async () => {
  await asRole(person({ ...NONE, reports: true }));
  db.answers.admin_report = { revenue: { total: 0, count: 0, byMethod: {}, byKind: {}, unsettled: 2, vouchersSoldTherapists: 120, vouchersSaunaFromTherapists: 50, passesSoldTherapists: 0 } };
  const s = await open('admin/raporty'), all = words(s).replaceAll('\u00A0', ' ');
  delete db.answers.admin_report; await asRole(person(NONE));
  assert.deepEqual(['W tym sprzedaż masażystów: bony 120 zł', 'W tym za saunę z bonów masażystów: 50 zł', 'Nierozliczone wizyty: 2. Otwórz Plan dnia'].map((x) => all.includes(x)), [true, true, true], all.slice(0, 1500));
});
await check('raporty: przycisk do Planu dnia tylko w raporcie za dziś, przy innym zakresie zwykły tekst, gdzie szukać wizyt', async () => {
  db.answers.admin_report = { revenue: { total: 0, count: 0, byMethod: {}, byKind: {}, unsettled: 2 } };
  const see = async (me, ...say) => {
    await asRole(me);
    const view = await open('admin/raporty'), link = () => all(view(), 'Pressable').filter((x) => text(x).includes('Nierozliczone wizyty'));
    link()[0]?.props.onPress();
    const out = [link().length, [...routes]];
    await press(view, 'Poprzedni miesiąc'); await idle();
    out.push(link().length, ['Nierozliczone wizyty: 2.', 'dotknij „Rozlicz”', ...say].map((x) => words(view).includes(x)));
    await press(view, 'Dziś'); await idle(); await press(view, 'Własny'); await press(view, 'Pokaż'); await idle(); // własny zakres z dzisiejszą datą to też dziś
    return [...out, link().length];
  };
  const OWNER = 'Klienci → karta klienta → Rezerwacje', DESK = 'Znajdź klienta. Dotknij wizyty';
  const desk = await see(person({ ...NONE, reports: true }), DESK, OWNER), owner = await see(person(undefined, { role: 'admin' }), OWNER, DESK);
  delete db.answers.admin_report; await asRole(person(NONE));
  const good = [1, ['/plan'], 0, [true, false, true, false], 1];
  assert.deepEqual([desk, owner], [good, good]);
});
await check('raporty: utarg za dziś, który przyszedł za późno, nie staje pod „Ten miesiąc”, a bez sieci nie zostaje stara kwota', async () => {
  await asRole(person({ ...NONE, reports: true }));
  let slow = true; const sum = (n) => ({ revenue: { total: n, count: 1, byMethod: {}, byKind: {} } });
  db.answers.admin_report = () => sum(slow ? 170 : 4200);
  const late = hold('admin_report'), opening = open('admin/raporty'); await sleep(60); delete db.hold.admin_report; slow = false;
  const Raporty = (await import('../app/admin/raporty.tsx')).default, view = () => { show(Raporty); return show(Raporty); };
  button(view(), 'Ten miesiąc').props.onPress(); view(); await sleep(30);
  late(); await opening; await idle();
  const now = [chosen(view())[0], ...['4\u00A0200\u00A0zł', '170\u00A0zł'].map((x) => words(view).includes(x))];
  db.fail = new Set(['admin_report']);
  button(view(), 'Ten tydzień').props.onPress(); view(); await idle(); db.fail = new Set();
  const offline = [chosen(view())[0], ...['Brak połączenia', '4\u00A0200\u00A0zł'].map((x) => words(view).includes(x))];
  delete db.answers.admin_report; await asRole(person(NONE));
  assert.deepEqual([now, offline], [['Ten miesiąc', true, false], ['Ten tydzień', true, false]]);
});
for (const f of OPEN.filter((x) => x !== 'raporty')) {
  await check(`/admin/${f} otwiera się recepcji`, async () => {
    const view = await open(`admin/${f}`, { id: f === 'karnet' ? 'k1' : f === 'zapytanie' ? 'q1' : f === 'bon' ? 'v1' : undefined, bookingId: 'b1', kind: 'massage' });
    assert.ok(!words(view).includes(CLOSED), words(view).slice(0, 160));
  });
}
await check('klient bez roli: te same ekrany są zamknięte jak dotąd', async () => {
  await asRole(person(undefined));
  for (const f of OPEN) assert.ok(words(await open(`admin/${f}`)).includes('nie ma uprawnień właściciela'), f);
  await asRole(person(NONE));
});

await check('bon: kod zakryty, bez wysyłki, poprawek, ważności, zwrotu i cofania', async () => {
  const t = words(await open('admin/bon', { id: 'v1' }));
  for (const no of ['Wyślij', 'Drukuj', 'Przedłuż', 'Popraw imiona', 'Anuluj bon', 'Zwrot pieniędzy', 'Cofnij', 'Historia zmian']) assert.ok(!t.includes(no), no);
  assert.ok(t.includes('Wykorzystaj') && t.includes('Cały kod widzi'));
});
await check('karnet: wejście można odbić, reszta u właściciela; cofanie wraca z przełącznikiem', async () => {
  const t = words(await open('admin/karnet', { id: 'k1' }));
  assert.ok(t.includes('Odbij wejście'));
  for (const no of ['Przedłuż', 'Popraw imię', 'Anuluj karnet', 'Zwrot pieniędzy', 'Historia zmian']) assert.ok(!t.includes(no), no);
  const undo = async () => !!button((await open('admin/karnet', { id: 'k1' }))(), 'Cofnij');
  const without = await undo();
  await asRole(person({ ...NONE, undo: true }));
  const withIt = await undo();
  await asRole(person(NONE));
  assert.deepEqual([without, withIt], [false, true]);
});
await check('bony i karnety: kwoty sprzedaży tylko z przełącznikiem raportów, oferta tylko u właściciela', async () => {
  for (const f of ['bony', 'karnety']) {
    const t = words(await open(`admin/${f}`));
    assert.ok(!t.includes('w tym miesiącu') && !/w ofercie|Oferta/.test(t), f);
  }
  await asRole(person({ ...NONE, reports: true }));
  const t = words(await open('admin/bony'));
  await asRole(person(NONE));
  assert.ok(t.includes('sprzedanych w tym miesiącu'));
});
await check('sprzedaż bonu: tylko kwota, bez własnej nazwy, usługi i ważności', async () => {
  db.answers.admin_sell_voucher = voucher;
  const view = await open('admin/bon-nowy');
  await press(view, 'Na dowolną kwotę');
  assert.ok(!/Na usługę|Nazwa \(opcjonalnie\)/.test(words(view)));
  type(view, 'Kwota bonu (zł)', '200');
  await press(view, 'Sprzedaj · 200 zł');
  const p = sent('admin_sell_voucher').p;
  assert.ok(!p.validMonths && !p.title && !p.providerId, JSON.stringify(p));
});
await check('wynajem: recepcja nie widzi pól ceny i notatki, a zmiana nie wysyła ceny ani telefonu', async () => {
  const view = await open('admin/zapytanie', { id: 'q1' });
  const t = words(view);
  for (const no of ['Cena oferty', 'Zapisz notatkę', 'Usuń zapytanie', 'Zmień stałe teksty']) assert.ok(!t.includes(no), no);
  await press(view, 'Zmień wynajem');
  assert.ok(!all(view(), 'TextInput').some((x) => /Cena|Telefon/.test(x.props.accessibilityLabel ?? '')));
  type(view, 'Liczba osób', '6');
  assert.ok(words(view).includes('Inną cenę ustala właściciel') && !words(view).includes('Cena zostaje'), words(view));
  await press(view, 'Zapisz zmiany'); await yes(view);
  assert.deepEqual(Object.keys(sent('admin_edit_rental').p).filter((k) => ['price', 'phone'].includes(k)), []);
  assert.equal(sent('admin_edit_rental').p.people, 6);
});
await check('wynajem z ceną właściciela: recepcja zmieni termin, ale nie liczbę osób', async () => {
  const { reloadInquiries } = await import('../src/owner.ts');
  db.answers.admin_inquiries = [{ ...inquiry, price: 700 }]; await reloadInquiries();
  const view = await open('admin/zapytanie', { id: 'q1' });
  await press(view, 'Zmień wynajem');
  assert.ok(!all(view(), 'TextInput').some((x) => /Liczba osób|Witki/.test(x.props.accessibilityLabel ?? '')) && words(view).includes('Ustalił ją właściciel'), words(view));
  assert.ok(words(view).includes('Jak długo'));
});
await check('cały obiekt bez ceny: recepcja nie zablokuje terminu, dopóki właściciel nie wpisze ceny', async () => {
  const { reloadInquiries } = await import('../src/owner.ts');
  const blocks = async (price) => {
    db.answers.admin_inquiries = [{ ...inquiry, status: 'new', kind: 'venue', price, quote: null }]; await reloadInquiries();
    const view = await open('admin/zapytanie', { id: 'q1' });
    return all(view(), 'Pressable').some((x) => /^Zablokuj: /.test(text(x)));
  };
  assert.deepEqual([await blocks(null), await blocks(2500)], [false, true]);
});
await check('rozliczenie: recepcja nie wpisuje kwoty, wysyła dokładnie to, co jest do zapłaty', async () => {
  db.answers.admin_settle_booking = null;
  const field = (view) => all(view(), 'TextInput').some((x) => /zapłacił na miejscu/.test(x.props.accessibilityLabel ?? ''));
  const view = await open('admin/rozlicz', { b: 'b1', name: 'Ola', due: '169.5', price: '169.5' });
  assert.ok(!field(view) && words(view).includes('Taką wizytę rozlicza właściciel'), words(view));
  await press(view, 'Gotówka');
  const b = all(view(), 'Pressable').find((x) => /^Rozlicz /.test(text(x)));
  b.props.onPress(); await idle();
  assert.deepEqual([sent('admin_settle_booking').p_amount, sent('admin_settle_booking').p_method], [169.5, 'cash']);
  const none = await open('admin/rozlicz', { b: 'b1', name: 'Ola' });
  assert.ok(words(none).includes('rozliczy właściciel') && !all(none(), 'Pressable').some((x) => /^Rozlicz/.test(text(x))), words(none));
  await asRole(person(NONE, { therapistId: 'ania' }));
  const therapist = await open('admin/rozlicz', { b: 'b1', name: 'Ola', due: '170' });
  const own = field(therapist);
  await asRole(person(NONE));
  assert.ok(own, 'masażysta przy swoich wizytach wpisuje kwotę jak dotąd');
});
await check('dane klientów znikają z pamięci: inna osoba na telefonie i wyłączony przełącznik', async () => {
  const ow = await import('../src/owner.ts'), vo = await import('../src/vouchers.ts'), pa = await import('../src/passes.ts');
  const fill = async () => { db.answers.admin_inquiries = [inquiry]; await ow.reloadInquiries(); await vo.voucherAdmin.list('all', ''); await vo.voucherAdmin.overview(); await pa.passAdmin.list('all', ''); };
  const kept = () => [ow.getOwnerState().inquiries.length, vo.getVoucherState().list.length, vo.getVoucherState().overview ? 1 : 0, pa.getPassState().list.length];
  await asRole(person({ ...NONE, phones: true })); await fill();
  assert.deepEqual(kept(), [1, 1, 1, 1]);
  db.answers.app_me = person(NONE); await ses.refreshRole();
  assert.deepEqual(kept(), [0, 0, 0, 0], 'po wyłączeniu telefonów');
  await fill(); await ses.refreshRole();
  assert.deepEqual(kept(), [1, 1, 1, 1], 'bez zmiany uprawnień listy zostają');
  const late = ow.reloadInquiries(); ow.clearOwner(); await late;
  assert.equal(ow.getOwnerState().inquiries.length, 0, 'spóźniona odpowiedź nie wraca na listę');
});
await check('przyjęcie prośby: bez ceny od recepcji', async () => {
  db.answers.admin_inquiries = [{ ...inquiry, status: 'new' }];
  const { reloadInquiries } = await import('../src/owner.ts'); await reloadInquiries();
  const view = await open('admin/zapytanie', { id: 'q1' });
  const b = all(view(), 'Pressable').find((x) => /^Zablokuj: /.test(text(x)));
  b.props.onPress(); await yes(view);
  const args = sent('admin_accept_inquiry');
  assert.ok(args && (args.p_price ?? null) === null, JSON.stringify(args));
});
await check('wpisanie wizyty: recepcja nie ma pola ceny, także zanim wybierze masażystę', async () => {
  const view = await open('wizyta', { walkIn: '1' });
  assert.ok(words(view).includes('U kogo'), words(view).slice(0, 200));
  assert.ok(!all(view(), 'TextInput').some((x) => /Cena/.test(x.props.accessibilityLabel ?? '')) && !words(view).includes('Cena tej wizyty'));
});
await check('odwołanie masażu przez recepcję idzie zwykłym odwołaniem, nie funkcją masażysty', async () => {
  const view = await open('admin/rezerwacja', { bookingId: 'b1', kind: 'massage', start: new Date(Date.now() + 172_800_000).toISOString(), therapistId: 'ania', name: 'Ola', service: 'Masaż', price: '170' });
  const t = words(view);
  assert.ok(!t.includes('Cena tej wizyty') && !t.includes('Nieobecność') && !t.includes('Powód dla klienta'));
  await press(view, 'Odwołaj tę wizytę'); await yes(view);
  assert.ok(sent('cancel_booking'));
  assert.equal(sent('therapist_cancel_visit'), undefined);
});
const visit = (more = {}) => ({ bookingId: 'b1', kind: 'massage', start: new Date(Date.now() + 172_800_000).toISOString(), therapistId: 'ania', name: 'Ola', service: 'Masaż', price: '170', apart: '1', ...more });
await check('uwagi klienta: recepcja czyta, usuwa tylko właściciel i masażysta przy swojej wizycie (0096)', async () => {
  const see = async (name, more) => { const v = await open(name, visit({ clientRemarks: 'Uraz barku', note: 'Woli ciszę', ...more })); return [words(v).includes('Uraz barku'), !!button(v(), 'Usuń uwagi klienta')]; };
  const desk = await see('admin/rezerwacja');
  db.answers.app_catalog = { categories: [], services: [], therapists: [{ id: 'ania', name: 'Ania', active: true, allServices: true, serviceIds: [] }], rooms: [] };
  await asRole(person(NONE, { therapistId: 'ania' }));
  const therapist = await see('wizyta');
  await asRole(person(undefined, { role: 'admin' }));
  const owner = await see('admin/rezerwacja');
  await asRole(person(NONE));
  assert.deepEqual([desk, therapist, owner], [[true, false], [true, true], [true, true]]);
});
await check('notatka: recepcja ją zapisze, a tej z ukrytym telefonem nie dostaje do poprawiania', async () => {
  db.answers.set_staff_note = null;
  let view = await open('admin/rezerwacja', visit({ note: 'Woli ciszę' }));
  type(view, 'Notatka (np. telefon)', 'Woli ciszę i ciepło');
  await press(view, 'Zapisz zmiany'); await yes(view);
  assert.deepEqual(sent('set_staff_note'), { p_booking: 'b1', p_note: 'Woli ciszę i ciepło' });
  view = await open('admin/rezerwacja', visit({ note: 'mąż: (telefon ukryty)' }));
  assert.ok(!all(view(), 'TextInput').some((x) => /Notatka/.test(x.props.accessibilityLabel ?? '')) && words(view).includes('mąż: (telefon ukryty)') && words(view).includes('poprawia ją właściciel'), words(view));
});
await check('część pakietu: recepcja odwołuje ją bez dopisku, a zadanie i cena są u właściciela', async () => {
  db.answers.booking_package_info = { promotion: null, other: 'Wieczór w saunie', start: new Date(Date.now() + 180_000_000).toISOString() };
  db.answers.admin_cancel_package_part = null;
  const view = await open('admin/rezerwacja', visit());
  await press(view, 'Odwołaj tę wizytę');
  assert.equal(asked().title, 'Kto odwołuje?');
  assert.ok(asked().message.includes('Właściciel dostanie zadanie') && !/ustal cenę|w planie dnia/.test(asked().message), asked().message);
  asked().buttons.find((b) => b.text === 'My odwołujemy').onPress(); await idle();
  assert.deepEqual(sent('admin_cancel_package_part'), { p_booking: 'b1' });
  assert.match(asked().message, /Właściciel dostał zadanie/);
  db.answers.booking_package_info = null;
});
await check('po wizycie recepcja może ją rozliczyć, ale nie dostaje przycisków zmiany, które i tak odmówią (0096)', async () => {
  const row = (id, h) => ({ bookingId: id, start: new Date(Date.now() + (h - 1) * 3_600_000).toISOString(), end: new Date(Date.now() + h * 3_600_000).toISOString(), client: 'Ola ' + id, service: 'Masaż', minutes: 60, therapistId: 'darek',
    therapist: 'Darek', room: 'Gabinet 1', color: '#888', status: 'confirmed', walkIn: false, due: 170, price: 170 });
  db.answers.app_day_agenda = { owner: true, massages: [row('przed', 3), row('po', -1)], shifts: [], events: [], rentals: [], tasks: [] };
  db.answers.booking_remarks = [];
  const count = async (label) => { const v = await open('plan'); return all(v(), 'Pressable').filter((x) => text(x) === label).length; };
  const desk = [await count('Zmień termin / dane'), await count('Rozlicz')];
  await asRole(person(undefined, { role: 'admin' }));
  const owner = await count('Zmień termin / dane');
  await asRole(person(NONE));
  assert.deepEqual([desk, owner], [[1, 2], 2]);
});
await check('Panel: kafelki roli; po odebraniu roli znikają od razu przy wejściu', async () => {
  const Panel = async () => words(await open('(tabs)/panel'));
  let t = await Panel();
  assert.ok(t.includes('Panel recepcji') && t.includes('Znajdź klienta') && t.includes('Goście wydarzeń'));
  for (const no of ['Raporty', 'Masaże', 'Promocje', 'Współwłaściciele', 'Kalendarz Google', 'Wygląd']) assert.ok(!t.includes(no), no);
  db.answers.app_me = person(null); await ses.refreshRole(); await idle();
  assert.equal(ses.getSessionState().desk, null);
  t = await Panel();
  assert.ok(t.includes('nie ma dostępu do panelu') && !t.includes('Znajdź klienta'));
});
await check('odświeżenie roli bez sieci niczego nie zmienia, a nowe przełączniki wchodzą od razu', async () => {
  await asRole(person(NONE));
  db.fail = new Set(['app_me']); await ses.refreshRole();
  const offline = ses.getSessionState().desk;
  db.fail = new Set(); db.answers.app_me = person({ ...NONE, phones: true }); await ses.refreshRole();
  assert.deepEqual([offline, ses.getSessionState().desk.phones], [NONE, true]);
});
await check('masażysta z rolą recepcji: ma oba panele', async () => {
  db.answers.app_catalog = { categories: [], services: [], therapists: [{ id: 'ania', name: 'Ania', active: true, allServices: true, serviceIds: [] }], rooms: [] };
  await asRole(person(NONE, { therapistId: 'ania' }));
  const t = words(await open('(tabs)/panel'));
  assert.ok(t.includes('Panel recepcji') && t.includes('Moja praca masażysty'));
});
close();
done();
