// Liczby i kwoty wpisywane w Panelu: przecinek, kropka, spacja tysięcy, puste i śmieci czytane wszędzie tak samo.
// Pole całkowite nie robi z „12,50” liczby 130 ani z „49,50” liczby 4950.
// Uruchom: node --experimental-strip-types --import ./tests/register.mjs tests/number-text.test.mjs
import assert from 'node:assert/strict';
import React from 'react';
import { all, asked, check, close, count, db, done, erase, open, press, sent, show, signInOwner, text, type, valueOf } from './panel.mjs';

await signInOwner();
const { NumberField } = await import('../src/admin-ui.tsx');

await check('liczba z tekstu: przecinek, kropka, spacja tysięcy, puste, śmieci', async () => {
  const { numberFromText } = await import('../src/number-text.ts');
  const read = (list) => list.map(numberFromText);
  assert.deepEqual(read(['49,50', '49.50', '1 200,50', '1\u00a0200', ' 7 ', ',5', '12,', '-3', '0']), [49.5, 49.5, 1200.5, 1200, 7, 0.5, 12, -3, 0]);
  assert.deepEqual(read(['', '   ']), [null, null]);
  assert.deepEqual(read(['abc', '12 50', '1,2,3', '1.200,50', '12zł', ',', '-', '1e3', 'NaN', 'Infinity']), Array(10).fill(NaN));
});
await check('kwota: najwyżej grosze, więc „1.200” to nie 1,20 zł', async () => {
  const { moneyFromText } = await import('../src/number-text.ts');
  assert.deepEqual(['1200,50', '1 200', '0', '', '1.200', '1,200', '12.345'].map(moneyFromText), [1200.5, 1200, 0, null, NaN, NaN, NaN]);
});
await check('kwota do bazy: kropka, puste zostaje puste, nieczytelna nie idzie wcale', async () => {
  const { moneyForDb } = await import('../src/number-text.ts');
  assert.deepEqual(['2500,50', '1 200', '49.5', '', ' ', undefined].map((x) => moneyForDb(x)), ['2500.5', '1200', '49.5', '', '', '']);
  for (const bad of ['1.200', 'abc', '12 50']) assert.throws(() => moneyForDb(bad), (e) => e.message === `Nie rozumiem kwoty „${bad}”. Wpisz np. 1200 albo 1200,50.`);
});

// jedno pole ze stanem, jak na ekranie; wynik = [wartość w ustawieniach, tekst w polu]
const typed = (props, chars, blur = true) => {
  close();
  let value = props.value;
  const Screen = () => {
    const [v, set] = React.useState(props.value);
    value = v;
    return React.createElement(NumberField, { label: 'Pole', ...props, value: v, onChange: set });
  };
  const view = () => { show(Screen); return show(Screen); };
  type(view, 'Pole', chars);
  if (blur) { all(view(), 'TextInput')[0].props.onBlur(); view(); }
  return [value, valueOf(view, 'Pole')];
};
await check('pole całkowite: „12,50” → 13, „49,50” → 50, a po wyjściu z pola widać zapisaną liczbę', () => {
  assert.deepEqual(typed({ value: 10, integer: true }, '12,50'), [13, '13']);
  assert.deepEqual(typed({ value: 10, integer: true }, '49,50'), [50, '50']);
  assert.deepEqual(typed({ value: 10, integer: true }, '120'), [120, '120']);
});
await check('pole całkowite: tekst nie zmienia się pod palcami w trakcie pisania', () => {
  assert.deepEqual(typed({ value: 10, integer: true }, '12,5', false), [13, '12,5']);
});
await check('pole całkowite: „1.200” to nie 1 zł, po wyjściu z pola wraca liczba sprzed pisania', () => {
  assert.deepEqual(typed({ value: 240, integer: true }, '1.200'), [240, '240']);
});
await check('pole z groszami: „49,50” → 49,5', () => {
  assert.deepEqual(typed({ value: 10 }, '49,50'), [49.5, '49,5']);
  assert.deepEqual(typed({ value: 10 }, '0,05'), [0.05, '0,05']);
});
// pole z liczbą kasowane klawiszem; wynik = [wartość, tekst, podpowiedź] w pustym polu, potem po wpisaniu czegoś od nowa i po wyjściu
const erased = (props, chars = '') => {
  close();
  let value = props.value, outside;
  const Screen = () => {
    const [v, set] = React.useState(props.value);
    value = v; outside = set;
    return React.createElement(NumberField, { label: 'Pole', ...props, value: v, onChange: set });
  };
  const view = () => { show(Screen); return show(Screen); }, input = () => all(view(), 'TextInput')[0].props;
  const now = () => { const { value: seen, placeholder } = input(); return [value, seen, placeholder]; };
  erase(view, 'Pole');
  const empty = now();
  for (const c of chars) input().onChangeText(input().value + c);
  const again = now();
  input().onBlur();
  return { empty, again, left: now(), set: (x) => { outside(x); return now(); } };
};
await check('skasowana znak po znaku cena nie zapisuje się jako swoja pierwsza cyfra, a pole da się wypełnić od nowa', () => {
  const plain = erased({ value: 240, integer: true }, '180');
  assert.deepEqual([plain.empty, plain.again, plain.left], [[240, '', '240'], [180, '180', '180'], [180, '180', '180']]);
  assert.deepEqual(erased({ value: 240, integer: true }).left, [240, '240', '240'], 'puste po wyjściu z pola: stara liczba');
  assert.deepEqual(erased({ value: 49.5 }).empty, [49.5, '', '49,5']);
  const zero = erased({ value: 60, integer: true, emptyAs: 0 });
  assert.deepEqual([zero.empty, zero.left], [[0, '', '0'], [0, '0', '0']], 'dopłata: puste = 0 i to 0 widać');
  assert.deepEqual(erased({ value: 15, integer: true, optional: true }).left, [null, '', '']);
});
await check('pole z groszami: „1.200” to nie 1,20 zł, zostaje stara liczba i pole o tym mówi; dowolny ułamek tylko tam, gdzie ma sens', () => {
  const seen = (props, chars) => {
    close();
    let value = props.value;
    const Screen = () => { const [v, set] = React.useState(props.value); value = v; return React.createElement(NumberField, { label: 'Pole', ...props, value: v, onChange: set }); };
    const view = () => { show(Screen); return show(Screen); };
    const start = text(view());
    if (chars != null) type(view, 'Pole', chars);
    return [value, /Nie rozumiem tej liczby\. (Zostaje [^.]*)\./.exec(text(view()))?.[1] ?? null, start.includes('Nie rozumiem')];
  };
  assert.deepEqual(seen({ value: 50 }, '1.200'), [50, 'Zostaje 50', false]);
  assert.deepEqual(seen({ value: 50 }, '1,20'), [1.2, null, false]);
  assert.deepEqual(seen({ value: null, optional: true, integer: true }, '1.200'), [null, 'Zostaje puste', false]);
  assert.deepEqual(seen({ value: 1, fraction: true }, '0,125'), [0.125, null, false]);
  assert.deepEqual(seen({ value: 3.333 }), [3.333, null, false], 'liczba z bazy, której nikt nie ruszył, nie jest błędem');
});
await check('liczba zmieniona z zewnątrz pokazuje się w polu, także pustym', () => {
  assert.deepEqual(erased({ value: 240, integer: true, emptyAs: 0 }).set(300), [300, '300', '300']);
  assert.deepEqual(erased({ value: 15, integer: true, optional: true }).set(8), [8, '8', '8']);
});
await check('puste pole: zwykłe wraca do starej liczby, opcjonalne daje „bez limitu”', () => {
  assert.deepEqual(typed({ value: 10 }, ''), [10, '10']);
  assert.deepEqual(typed({ value: 10, optional: true }, ''), [null, '']);
});

// ---------- ekrany ----------
const PK = { key: 'sucha', name: 'Sauna sucha', description: '', visible: true, price: 240, hours: 3, includedPeople: 4, extraPerson: 60, freeEvery: null,
  maxPeople: 15, whisks: 'none', whiskSetPrice: 0, whiskSetCount: 2, whiskExtra: 0, fullPeople: null, fullHours: null };
const RENTAL = { enabled: true, openFrom: '10:00', openTo: '23:00', hoursByDay: {}, leadHours: 24, maxDays: 180, notes: '', packages: [PK] };
const INQUIRY = { id: 'q1', kind: 'venue', status: 'new', name: 'Ewa', phone: '600100200', createdAt: '2026-12-20T10:00:00Z', packages: [], ownerNote: null, price: null };
await signInOwner({ admin_rental_settings: RENTAL, admin_save_rental_settings: RENTAL, admin_inquiries: [INQUIRY], admin_update_inquiry: null, admin_rental_messages: { messages: {} } });

await check('cennik sauny na wyłączność: dopłata „49,50” zł zapisuje się całymi złotymi (50), nie jako 4950', async () => {
  const view = await open('admin/wylacznosc');
  type(view, 'Dopłata za każdą kolejną osobę', '49,50');
  await press(view, 'Zapisz cennik');
  const p = sent('admin_save_rental_settings')?.p;
  assert.equal((p?.packages ?? [])[0]?.extraPerson, 50);
});
await check('cennik sauny na wyłączność: dopłata skasowana klawiszem to 0 zł, a cena wpisana po skasowaniu to ta nowa', async () => {
  const view = await open('admin/wylacznosc');
  erase(view, 'Dopłata za każdą kolejną osobę');
  erase(view, 'Cena');
  type(view, 'Cena', '260');
  await press(view, 'Zapisz cennik');
  const p = sent('admin_save_rental_settings').p.packages[0];
  assert.deepEqual([p.extraPerson, p.price], [0, 260]);
});
await check('cennik sauny na wyłączność: skasowana cena nie robi się 0 zł, a poprawiony komplet osób nie zmienia godzin', async () => {
  db.answers.admin_rental_settings = { ...RENTAL, packages: [{ ...PK, fullPeople: 6, fullHours: 5 }] };
  const view = await open('admin/wylacznosc');
  erase(view, 'Cena');
  erase(view, 'Komplet osób');
  type(view, 'Komplet osób', '8');
  await press(view, 'Zapisz cennik');
  db.answers.admin_rental_settings = RENTAL;
  const p = sent('admin_save_rental_settings').p.packages[0];
  assert.deepEqual([p.price, p.fullPeople, p.fullHours], [240, 8, 5]);
});
await check('cena w zapytaniu o wynajem: „2500,50” trafia do bazy jako 2500.5', async () => {
  const view = await open('admin/zapytanie', { id: 'q1' });
  type(view, 'Cena oferty', '2500,50');
  await press(view, 'Zapisz notatkę i cenę');
  assert.equal(sent('admin_update_inquiry')?.p.price, '2500.5');
});

// „1.200” znaczy dla ludzi tysiąc dwieście: nigdzie nie może się zapisać jako 1,20 zł
const SERVICE = { id: 's1', categoryId: null, name: 'Masaż relaksacyjny', short: '', description: '', badge: null, visible: true, photos: [], variants: [{ id: 'v1', minutes: 60, price: 200 }] };
const ANIA = { id: 't1', name: 'Ania', active: true, allServices: true, color: '#B5712E' };
await signInOwner({ app_catalog: { categories: [], services: [SERVICE], therapists: [ANIA], rooms: [] }, admin_client_wallet: { id: 'c1', name: 'Ewa', history: [], therapists: [] } });
const { reloadCatalog } = await import('../src/catalog.ts');
await reloadCatalog(true);
const writes = () => db.calls.filter((c) => /save|set_|adjust|add_visit/.test(c.fn)).map((c) => c.fn);
await check('masaż w Panelu: „1.200” zatrzymuje zapis, a „1200,50” zapisuje 1200.5', async () => {
  const view = await open('admin/masaz', { id: 's1' });
  type(view, 'Cena za 60 minut', '1.200');
  assert.equal(valueOf(view, 'Cena za 60 minut'), '1.200', 'widać to, co wpisano');
  await press(view, 'Zapisz');
  assert.deepEqual([asked().title, asked().message, writes()], ['Popraw, zanim zapiszesz', 'Nie rozumiem ceny. Wpisz np. 1200 albo 1200,50.', []]);
  type(view, 'Cena za 60 minut', '1200,50');
  await press(view, 'Zapisz');
  assert.match(JSON.stringify(db.calls.find((c) => /save_service/.test(c.fn))?.args), /"price":1200\.5/);
});
await check('cena u masażysty, cena wizyty i dukaty: „1.200” nie idzie do bazy', async () => {
  let view = await open('cennik', { id: 't1' });
  type(view, 'Moja cena: 60 min', '1.200');
  all(view(), 'TextInput').find((x) => x.props.accessibilityLabel === 'Moja cena: 60 min').props.onBlur();
  assert.deepEqual([asked()?.title, writes()], ['Cena', []]);
  view = await open('wizyta', { bookingId: 'b1', therapistId: 't1', start: new Date(Date.now() + 86_400_000).toISOString(), name: 'Ewa', price: '200', walkIn: '0' });
  type(view, 'Cena tej wizyty (zł)', '1.200');
  await press(view, 'Zapisz zmiany');
  assert.deepEqual([asked()?.title, count('therapist_edit_visit')], ['Cena', 0]);
  view = await open('admin/klient', { id: 'c1' });
  type(view, 'Liczba dukatów', '1.000');
  await press(view, 'Dodaj');
  assert.deepEqual([asked()?.title, writes()], ['Wpisz liczbę dukatów', []]);
});
done();
