// Narzędzia właściciela: lista zadań, plan dnia (wszystko w jednym miejscu), zapytania o wynajem obiektu.
// Baza: migracje 0008 i 0009 (uprawnienia sprawdza baza). Tryb przykładowy — dane w pamięci telefonu.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, refreshed } from './backend';
import { getCatalog } from './catalog';
import { moneyForDb, moneyFromText } from './number-text';
import { busy as demoBusy, ownerTasks } from './mock';
import { demoRentals, getSaunaState, parseEvening, type Evening, type Raw } from './sauna';
import { isoDate } from './slots';
import { shiftStore } from './store';
import { demoSettlement, parseSettlement, type Settlement } from './settlement';
import { loadSplit, saveStaffNote, type Split } from './remarks';
import type { Quote } from './rental'; // tylko typ: rental.ts sam importuje owner.ts

export type Task = { id: string; title: string; dueDate: string | null; important: boolean; done: boolean; doneAt: string | null };
export type AgendaMassage = {
  bookingId: string; start: Date; end: Date; service: string | null; minutes: number | null; price: number | null;
  therapistId: string; therapist: string; color: string; room: string; status: string;
  client: string; phone: string | null; email: string | null; note: string | null; split: Split | null; // 0095: uwagi klienta osobno od notatki obsługi
  walkIn: boolean; locked: 'package' | 'price' | null; // 0061: klient bez konta; pakiet z sauną albo cena z promocji Zapiecka
  pass: boolean; settle: Settlement | null; // rozliczenie (tylko właściciel, 0021)
};
export type Agenda = {
  date: string; owner: boolean; massages: AgendaMassage[];
  shifts: { therapistId: string; therapist: string; start: Date; end: Date }[];
  sauna: Evening | null;
  events: { id: string; title: string; type: string; start: Date; end: Date; taken: number; capacity: number }[];
  rentals: { bookingId: string; name: string; start: Date; end: Date; note: string | null }[];
  tasks: { id: string; title: string; dueDate: string | null; important: boolean }[];
  revenue: { total: number; count: number; cash: number; card: number } | null; // utarg dnia (rozliczone wizyty)
};
export type InquiryStatus = 'new' | 'offer_sent' | 'accepted' | 'rejected' | 'cancelled';
export type Inquiry = {
  id: string; status: InquiryStatus; name: string; company: string | null; phone: string | null; email: string | null;
  people: number | null; when: string | null; message: string | null; ownerNote: string | null; price: number | null;
  start: Date | null; end: Date | null; bookingId: string | null; createdAt: string;
  // 0028: sauna na wyłączność — wybrane pozycje cennika, cena z kalkulatora, witki
  kind: 'venue' | 'sauna'; packages: { key: string; name: string; price: number; hours: number }[]; quote: number | null; whisks: number | null;
  hasAccount: boolean; // 0059: klient z kontem dostaje wiadomość o odmowie i odwołaniu, do reszty trzeba zadzwonić
  byOwner?: boolean; // 0070: wynajem wpisany przez właściciela z telefonu (bez prośby klienta)
};
// 0070 (uwaga Pawła nr 37): wynajem wpisany z telefonu. price pusta albo brak = cena z cennika (rental_quote w bazie).
export type NewRental = { start: string; end: string; name: string; phone: string; people: number; packages: string[]; whisks: number; price?: string; note?: string };
export type InquiryForm = { name: string; company: string; phone: string; email: string; people: string; when: string; message: string };

// 0060: przy jednej sprawie dopisek i wybór, czy wysłać wiadomość (null = jak w ustawieniach wiadomości)
export type ClientTell = { clientNote?: string; notify?: boolean | null };
// zmiana potwierdzonego wynajmu: brak pola = bez zmian
export type RentalEdit = { start?: string; end?: string; price?: string; people?: number | null; name?: string; phone?: string; packages?: string[]; whisks?: number };
const tellJson = (t: ClientTell) => ({ ...(t.clientNote?.trim() ? { clientNote: t.clientNote.trim() } : {}), ...(t.notify == null ? {} : { notify: t.notify }) });
const tellArgs = (t: ClientTell) => ({ ...(t.clientNote?.trim() ? { p_client_note: t.clientNote.trim() } : {}), ...(t.notify == null ? {} : { p_notify: t.notify }) });

export const INQUIRY_STATUS: Record<InquiryStatus, string> = {
  new: 'Nowe', offer_sent: 'Oferta wysłana', accepted: 'Przyjęte — termin zablokowany', rejected: 'Odrzucone', cancelled: 'Odwołane',
};

// ---------- stan ----------
type State = { tasks: Task[]; inquiries: Inquiry[]; tasksLoaded: boolean; inquiriesLoaded: boolean };
let state: State = { tasks: [], inquiries: [], tasksLoaded: false, inquiriesLoaded: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useOwner = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getOwnerState = () => state;
let person = 0; // spóźniona odpowiedź poprzedniej osoby nie wraca na listy
/** Inna osoba na tym telefonie albo inne uprawnienia recepcji (session.ts): zadania i zapytania z telefonami klientów znikają. */
export function clearOwner() { person++; set({ tasks: [], inquiries: [], tasksLoaded: false, inquiriesLoaded: false }); }

const demo = getMode;
const isDemo = () => demo() === 'demo';
const str = (v: unknown) => (v == null ? null : String(v));
const d = (v: unknown) => (v ? new Date(String(v)) : null);

// ---------- lista zadań ----------
const parseTask = (r: Raw): Task => ({
  id: String(r.id), title: String(r.title ?? ''), dueDate: str(r.dueDate), important: !!r.important, done: !!r.done, doneAt: str(r.doneAt),
});
const sortTasks = (list: Task[]) => [...list].sort((a, b) =>
  Number(a.done) - Number(b.done) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || Number(b.important) - Number(a.important));

export async function reloadTasks() {
  if (isDemo()) { set({ tasks: sortTasks(demoTasks()), tasksLoaded: true }); return; }
  const who = person;
  const r = await call<Raw[]>('admin_tasks', { p_include_done: true });
  if (who !== person) return;
  set({ tasks: (r ?? []).map(parseTask), tasksLoaded: true });
}

export async function saveTask(t: { id?: string | null; title: string; dueDate: string | null; important: boolean }) {
  if (isDemo()) {
    const title = t.title.trim();
    if (!title) throw new ApiError('Wpisz, co trzeba zrobić.');
    const list = demoTasks();
    const old = t.id ? list.find((x) => x.id === t.id) : null;
    if (old) Object.assign(old, { title, dueDate: t.dueDate, important: t.important });
    else list.push({ id: `t-${Date.now().toString(36)}`, title, dueDate: t.dueDate, important: t.important, done: false, doneAt: null });
  } else {
    const id = await call<string>('admin_save_task', { p: { id: t.id ?? null, title: t.title, dueDate: t.dueDate, important: t.important } });
    // zmiana od razu na liście, potem świeża lista z bazy (tak samo niżej; backend.ts → refreshed)
    const old = state.tasks.find((x) => x.id === t.id);
    const row: Task = { id: old?.id ?? String(id), title: t.title.trim(), dueDate: t.dueDate, important: t.important, done: old?.done ?? false, doneAt: old?.doneAt ?? null };
    set({ tasks: sortTasks([...state.tasks.filter((x) => x.id !== row.id), row]) });
  }
  await refreshed(reloadTasks());
}

export async function setTaskDone(id: string, done: boolean) {
  if (isDemo()) {
    const x = demoTasks().find((t) => t.id === id);
    if (x) { x.done = done; x.doneAt = done ? new Date().toISOString() : null; }
  } else {
    await call('admin_set_task_done', { p_id: id, p_done: done });
    set({ tasks: sortTasks(state.tasks.map((x) => (x.id === id ? { ...x, done, doneAt: done ? new Date().toISOString() : null } : x))) });
  }
  await refreshed(reloadTasks());
}

export async function deleteTask(id: string) {
  if (isDemo()) {
    const list = demoTasks();
    const i = list.findIndex((t) => t.id === id);
    if (i >= 0) list.splice(i, 1);
  } else {
    await call('admin_delete_task', { p_id: id });
    set({ tasks: state.tasks.filter((x) => x.id !== id) });
  }
  await refreshed(reloadTasks());
}

// ---------- edycja rezerwacji przez właściciela (0041, 0042) ----------
/** `apart`: `note` to sama notatka obsługi, bez uwag klienta (0095). */
export type BookingEdit = { forName?: string; note?: string; apart?: boolean; start?: Date; providerId?: string | null; resourceId?: string; seats?: number; sessionId?: string };
export async function editBooking(bookingId: string, e: BookingEdit) {
  if (isDemo()) throw new ApiError('W trybie przykładowym nie da się zmienić rezerwacji.');
  const p: Record<string, unknown> = {};
  if (e.forName !== undefined) p.forName = e.forName;
  if (e.note !== undefined && !e.apart) p.note = e.note;
  if (e.start) p.start = e.start.toISOString();
  if (e.providerId !== undefined) p.providerId = e.providerId;
  if (e.resourceId) p.resourceId = e.resourceId;
  if (e.seats) p.seats = e.seats;
  if (e.sessionId) p.sessionId = e.sessionId;
  // notatka pierwsza: gdy baza odrzuci nowy termin, ponowny zapis niczego nie zepsuje
  if (e.note !== undefined && e.apart) await saveStaffNote(bookingId, e.note);
  if (Object.keys(p).length) await call('admin_edit_booking', { p_booking: bookingId, p });
}
// Rodzaj, czas trwania i cena zarezerwowanego masażu (0043): bez `price` cena idzie za cennikiem (u masażysty — jego cena).
export async function editMassage(bookingId: string, e: { serviceId?: string; variantId?: string; price?: number }) {
  if (isDemo()) throw new ApiError('W trybie przykładowym nie da się zmienić masażu.');
  const p: Record<string, unknown> = {};
  if (e.serviceId) p.serviceId = e.serviceId;
  if (e.variantId) p.variantId = e.variantId;
  if (e.price !== undefined) p.price = e.price;
  await call('admin_edit_massage', { p_booking: bookingId, p });
}
export async function moveEveningBooking(bookingId: string, day: string) {
  if (isDemo()) throw new ApiError('W trybie przykładowym nie da się przenieść rezerwacji.');
  await call('admin_move_evening_booking', { p_booking: bookingId, p_date: day });
}
/** Karta klienta: kontakt i liczby; notatki, etykiety i blokada są w client-flags-api.ts. */
export type ClientCard = { id: string; name: string | null; email: string | null; phone: string | null; visits: number; spent: number };
export async function loadClientCard(id: string): Promise<ClientCard> {
  if (isDemo()) return { id, name: 'Ala Nowak (przykład)', email: 'ala@example.com', phone: '600 700 800', visits: 6, spent: 1_020 };
  const r = await call<Raw>('admin_client_wallet', { p_client: id }); // stara nazwa w bazie; bierzemy tylko dane klienta
  return { id: String(r?.id ?? id), name: str(r?.name), email: str(r?.email), phone: str(r?.phone), visits: Number(r?.visits ?? 0), spent: Number(r?.spent ?? 0) };
}
export async function updateClient(clientId: string, c: { fullName?: string; phone?: string }) {
  if (isDemo()) throw new ApiError('W trybie przykładowym nie da się zmienić danych klienta.');
  await call('admin_update_client', { p_client: clientId, p: c });
}

// ---------- plan dnia ----------
export async function loadAgenda(day: string): Promise<Agenda> {
  if (isDemo()) return demoAgenda(day);
  const r = await call<Raw>('app_day_agenda', { p_date: day });
  const arr = (k: string) => ((r?.[k] as Raw[]) ?? []);
  const splits = await loadSplit(arr('massages').filter((m) => m.note).map((m) => String(m.bookingId)));
  return {
    date: day, owner: !!r?.owner,
    massages: arr('massages').map((m) => ({
      bookingId: String(m.bookingId), start: new Date(String(m.start)), end: new Date(String(m.end)), service: str(m.service),
      minutes: m.minutes == null ? null : Number(m.minutes), price: m.price == null ? null : Number(m.price),
      therapistId: String(m.therapistId), therapist: String(m.therapist ?? ''), color: String(m.color ?? '#8A7B6E'), room: String(m.room ?? ''),
      status: String(m.status ?? ''), client: String(m.client ?? 'Gość'), phone: str(m.phone), email: str(m.email), note: str(m.note), split: splits.get(String(m.bookingId)) ?? null,
      walkIn: m.walkIn === true, locked: m.package ? 'package' : m.promoLocked ? 'price' : null,
      // 0026: masażysta też rozlicza swoje masaże (baza zwraca „due” przy jego wizytach)
      pass: !!m.pass, settle: 'due' in m ? parseSettlement(m) : null,
    })),
    shifts: arr('shifts').map((s) => ({ therapistId: String(s.therapistId), therapist: String(s.therapist ?? ''), start: new Date(String(s.start)), end: new Date(String(s.end)) })),
    sauna: r?.sauna ? parseEvening(r.sauna as Raw) : null,
    events: arr('events').map((e) => ({ id: String(e.id), title: String(e.title ?? ''), type: String(e.type ?? ''), start: new Date(String(e.start)),
      end: new Date(String(e.end)), taken: Number(e.taken ?? 0), capacity: Number(e.capacity ?? 0) })),
    rentals: arr('rentals').map((x) => ({ bookingId: String(x.bookingId), name: String(x.name ?? 'Wynajem'), start: new Date(String(x.start)),
      end: new Date(String(x.end)), note: str(x.note) })),
    tasks: arr('tasks').map((t) => ({ id: String(t.id), title: String(t.title ?? ''), dueDate: str(t.dueDate), important: !!t.important })),
    revenue: r?.revenue ? { total: Number((r.revenue as Raw).total ?? 0), count: Number((r.revenue as Raw).count ?? 0),
      cash: Number((r.revenue as Raw).cash ?? 0), card: Number((r.revenue as Raw).card ?? 0) } : null,
  };
}

// Uwagi klienta do wizyty (uraz, ciąża, alergia) — widzi je masażysta tej wizyty i właściciel.
export async function setMyBookingNote(bookingId: string, note: string) {
  if (getMode() !== 'live' || !note.trim()) return;
  await call('set_my_booking_note', { p_booking: bookingId, p_note: note });
}

// ---------- zapytania o wynajem ----------
const parseInquiry = (r: Raw): Inquiry => ({
  id: String(r.id), status: (r.status as InquiryStatus) ?? 'new', name: String(r.name ?? ''), company: str(r.company), phone: str(r.phone),
  email: str(r.email), people: r.people == null ? null : Number(r.people), when: str(r.when), message: str(r.message), ownerNote: str(r.ownerNote),
  price: r.price == null ? null : Number(r.price), start: d(r.start), end: d(r.end), bookingId: str(r.bookingId), createdAt: String(r.createdAt ?? ''),
  kind: r.kind === 'sauna' ? 'sauna' : 'venue', hasAccount: r.hasAccount === true, byOwner: r.byOwner === true,
  packages: ((r.packages as Raw[]) ?? []).map((i) => ({ key: String(i.key ?? ''), name: String(i.name ?? ''), price: Number(i.price ?? 0), hours: Number(i.hours ?? 0) })),
  quote: r.quote == null ? null : Number(r.quote), whisks: r.whisks == null ? null : Number(r.whisks),
});

export async function submitInquiry(f: InquiryForm) {
  if (isDemo()) {
    if (f.name.trim().length < 2) throw new ApiError('Wpisz imię i nazwisko.');
    if (!f.phone.trim() && !f.email.trim()) throw new ApiError('Podaj telefon albo e-mail — inaczej nie odpowiemy.');
    demoInquiries().unshift({ id: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, status: 'new', name: f.name.trim(), company: f.company.trim() || null,
      phone: f.phone.trim() || null, email: f.email.trim().toLowerCase() || null, people: f.people.trim() ? Number(f.people) : null,
      when: f.when.trim() || null, message: f.message.trim() || null, ownerNote: null, price: null, start: null, end: null, bookingId: null,
      createdAt: new Date().toISOString(), kind: 'venue', packages: [], quote: null, whisks: null, hasAccount: false });
    return;
  }
  await call('submit_venue_inquiry', { p: f });
}

export async function reloadInquiries() {
  if (isDemo()) { set({ inquiries: [...demoInquiries()], inquiriesLoaded: true }); return; }
  const who = person;
  const r = await call<Raw[]>('admin_inquiries');
  if (who !== person) return;
  set({ inquiries: (r ?? []).map(parseInquiry), inquiriesLoaded: true });
}

/** Zapisana już zmiana od razu na liście zapytań (tryb na żywo); świeża lista z bazy przychodzi zaraz potem. */
const changeInquiry = (id: string, change: (q: Inquiry) => Partial<Inquiry>) =>
  set({ inquiries: state.inquiries.map((x) => (x.id === id ? { ...x, ...change(x) } : x)) });

export async function updateInquiry(id: string, patch: { status?: InquiryStatus; ownerNote?: string; price?: string }, tell: ClientTell = {}) {
  const change: Partial<Inquiry> = {
    ...(patch.status ? { status: patch.status } : {}),
    ...(patch.ownerNote !== undefined ? { ownerNote: patch.ownerNote.trim() || null } : {}),
    ...(patch.price !== undefined ? { price: moneyFromText(patch.price) } : {}),
  };
  if (isDemo()) {
    const q = demoInquiries().find((x) => x.id === id);
    if (!q) throw new ApiError('Nie ma takiego zapytania.');
    if (patch.status && q.status === 'accepted') throw new ApiError('Termin jest zablokowany — najpierw odwołaj wynajem.');
    Object.assign(q, change);
  } else {
    await call('admin_update_inquiry', { p_id: id, p: { ...patch, ...(patch.price !== undefined ? { price: moneyForDb(patch.price) } : {}), ...tellJson(tell) } });
    changeInquiry(id, () => change);
  }
  await refreshed(reloadInquiries());
}

export async function acceptInquiry(id: string, start: Date, end: Date, price: number | null, tell: ClientTell = {}) {
  if (isDemo()) {
    const q = demoInquiries().find((x) => x.id === id);
    if (!q) throw new ApiError('Nie ma takiego zapytania.');
    if (+end <= +start) throw new ApiError('Koniec wynajmu musi być później niż początek.');
    Object.assign(q, { status: 'accepted', start, end, price: price ?? q.price ?? q.quote, bookingId: 'demo' });
    demoRentals.set(id, { start, end });
  } else {
    const bookingId = await call<string>('admin_accept_inquiry', { p_id: id, p_start: start.toISOString(), p_end: end.toISOString(), p_price: price, ...tellArgs(tell) });
    changeInquiry(id, (q) => ({ status: 'accepted', start, end, price: price ?? q.price ?? q.quote, bookingId: str(bookingId) }));
  }
  await refreshed(reloadInquiries());
}

// Klient zadzwonił i zarezerwował saunę: wynajem od razu przyjęty, strefa saun zablokowana (admin_add_rental, 0070).
// calc = wyliczenie z cennika na ekranie; w trybie przykładowym daje pozycje i cenę, na żywo liczy baza. Zwraca id wynajmu.
export async function addRental(p: NewRental, calc: Quote | null = null): Promise<string> {
  if (!isDemo()) {
    const id = await call<string>('admin_add_rental', { p });
    await refreshed(reloadInquiries()); // pozycje i cenę liczy baza, więc nowego wynajmu nie dopisujemy sami
    return String(id);
  }
  const name = p.name.trim(), phone = p.phone.trim(), start = new Date(p.start), end = new Date(p.end);
  if (name.length < 2 || name.length > 80) throw new ApiError('Imię i nazwisko: od 2 do 80 znaków.');
  if (!phone) throw new ApiError('Wpisz telefon klienta — to jedyny kontakt z nim.');
  if (!/^\+?[0-9 ()-]{7,20}$/.test(phone)) throw new ApiError('Sprawdź numer telefonu.');
  if (!(+end > +start)) throw new ApiError('Koniec wynajmu musi być później niż początek.');
  if (+end - +start > 3 * 86_400_000) throw new ApiError('Wynajem może trwać najwyżej 3 dni.');
  if (+start < Date.now()) throw new ApiError('Termin wynajmu musi być w przyszłości.');
  if (!calc || !p.packages.length) throw new ApiError('Wybierz, co jest wynajęte.');
  const price = moneyFromText(p.price ?? '') ?? calc.total;
  if (!Number.isFinite(price)) throw new ApiError('Cena musi być liczbą.');
  if (price < 0) throw new ApiError('Cena nie może być ujemna.');
  if ([...demoRentals.values()].some((r) => +r.start < +end && +start < +r.end)) throw new ApiError('W tym czasie strefa saun jest już wynajęta — najpierw odwołaj tamten wynajem.');
  const ev = getSaunaState().events.find((e) => +e.start < +end && +start < +e.end);
  if (ev) throw new ApiError(`W tym czasie jest wydarzenie „${ev.title}” — wybierz inny termin albo najpierw przenieś wydarzenie.`);
  const id = `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  demoInquiries().unshift({ id, status: 'accepted', kind: 'sauna', name, company: null, phone, email: null, people: p.people, when: null, message: null,
    ownerNote: p.note?.trim() || null, price, start, end, bookingId: 'demo', createdAt: new Date().toISOString(),
    packages: calc.items.map((i) => ({ key: i.key, name: i.name, price: i.price, hours: i.hours })), quote: calc.total, whisks: calc.whisks || null,
    hasAccount: false, byOwner: true });
  demoRentals.set(id, { start, end });
  await reloadInquiries();
  return id;
}

// Bez pozycji cennika (`packages`): ich ceny i wyliczenie robi baza, więc pokaże je dopiero świeża lista.
const rentalChange = (p: RentalEdit): Partial<Inquiry> => ({
  ...(p.price !== undefined ? { price: p.price === '' ? null : Number(p.price) } : {}), ...(p.people !== undefined ? { people: p.people } : {}),
  ...(p.whisks !== undefined ? { whisks: p.whisks || null } : {}), ...(p.name ? { name: p.name } : {}), ...(p.phone ? { phone: p.phone } : {}),
});
export async function editRental(id: string, patch: RentalEdit, tell: ClientTell = {}) {
  if (isDemo()) {
    const q = demoInquiries().find((x) => x.id === id);
    if (!q || q.status !== 'accepted') throw new ApiError('Zmieniać można tylko przyjęty wynajem.');
    if (patch.start && patch.end) { q.start = new Date(patch.start); q.end = new Date(patch.end); demoRentals.set(id, { start: q.start, end: q.end }); }
    Object.assign(q, rentalChange(patch));
  } else {
    await call('admin_edit_rental', { p_id: id, p: { ...patch, ...tellJson(tell) } });
    changeInquiry(id, () => ({ ...(patch.start ? { start: new Date(patch.start) } : {}), ...(patch.end ? { end: new Date(patch.end) } : {}), ...rentalChange(patch) }));
  }
  await refreshed(reloadInquiries());
}

export async function cancelRental(id: string, tell: ClientTell = {}) {
  if (isDemo()) {
    const q = demoInquiries().find((x) => x.id === id);
    if (q) q.status = 'cancelled';
    demoRentals.delete(id);
  } else {
    await call('admin_cancel_rental', { p_id: id, ...tellArgs(tell) });
    changeInquiry(id, () => ({ status: 'cancelled' }));
  }
  await refreshed(reloadInquiries());
}

// 0068 (uwaga Pawła nr 33): „Usuń” chowa zapytanie z listy w Panelu, wiersz zostaje w bazie (kalendarz, wiadomości).
// Można usunąć odrzucone, odwołane i przyjęte, których termin już minął; aktywne trzeba najpierw odrzucić albo odwołać.
export const canHideInquiry = (q: Inquiry, now = new Date()) =>
  q.status === 'rejected' || q.status === 'cancelled' || (q.status === 'accepted' && q.end != null && +q.end <= +now);
const dropInquiries = (gone: (q: Inquiry) => boolean) => set({ inquiries: state.inquiries.filter((x) => !gone(x)) });

export async function hideInquiry(id: string) {
  if (isDemo()) {
    const q = demoInquiries().find((x) => x.id === id);
    if (!q) throw new ApiError('Nie ma takiego zapytania.');
    if (!canHideInquiry(q)) throw new ApiError('Najpierw odrzuć albo odwołaj to zapytanie.');
    demoInquiryList = demoInquiries().filter((x) => x.id !== id);
  } else {
    await call('admin_hide_inquiry', { p_id: id });
  }
  dropInquiries((x) => x.id === id); // karta znika od razu, lista z bazy zaraz potem
  await refreshed(reloadInquiries());
}

// „Usuń wszystkie zamknięte”: zwraca, ile zapytań zniknęło z listy.
export async function hideClosedInquiries(): Promise<number> {
  let n: number;
  if (isDemo()) {
    const now = new Date();
    n = demoInquiries().filter((x) => canHideInquiry(x, now)).length;
    demoInquiryList = demoInquiries().filter((x) => !canHideInquiry(x, now));
  } else {
    n = Number((await call<number>('admin_hide_closed_inquiries')) ?? 0);
  }
  if (n > 0) dropInquiries((x) => canHideInquiry(x));
  await refreshed(reloadInquiries());
  return n;
}

// ---------- tryb przykładowy ----------
let demoTaskList: Task[] | null = null;
function demoTasks(): Task[] {
  if (!demoTaskList) {
    const today = isoDate(new Date());
    demoTaskList = ownerTasks.map((title, i) => ({ id: `t${i}`, title, dueDate: i === 0 ? today : null, important: i === 0, done: false, doneAt: null }));
  }
  return demoTaskList;
}
let demoInquiryList: Inquiry[] | null = null;
// Sauna na wyłączność w trybie przykładowym: prośba klienta trafia do listy zapytań właściciela.
export function demoAddInquiry(q: Inquiry) { demoInquiries().unshift(q); if (state.inquiriesLoaded) set({ inquiries: [...demoInquiries()] }); }
function demoInquiries(): Inquiry[] {
  if (!demoInquiryList) {
    demoInquiryList = [{ id: 'q1', status: 'new', name: 'Anna Nowak', company: 'Firma ACME', phone: '600 100 200', email: 'anna@example.com', people: 25,
      when: 'sobota w grudniu, wieczór', message: 'Wieczór firmowy: sauna, kolacja przy ognisku.', ownerNote: null, price: null, start: null, end: null,
      bookingId: null, createdAt: new Date().toISOString(), kind: 'venue', packages: [], quote: null, whisks: null, hasAccount: false }];
  }
  return demoInquiryList;
}
function demoAgenda(day: string): Agenda {
  const cat = getCatalog();
  const name = (id: string | null) => cat.therapists.find((t) => t.id === id)?.name ?? 'Masażysta';
  const color = (id: string | null) => cat.therapists.find((t) => t.id === id)?.color ?? '#8A7B6E';
  const room = (id: string | null) => (cat.rooms ?? []).find((r) => r.id === id)?.name ?? (id === 'g2' ? 'Gabinet 2' : 'Gabinet 1');
  const s = getSaunaState();
  const sameDay = (x: Date) => isoDate(x) === day;
  return {
    date: day, owner: true,
    massages: demoBusy.filter((b) => b.therapistId && b.roomId && sameDay(b.start)).map((b, i) => ({
      bookingId: `demo-${i}`, start: b.start, end: b.end, service: 'Masaż (przykład)', minutes: Math.round((+b.end - +b.start) / 60_000), price: null,
      therapistId: b.therapistId!, therapist: name(b.therapistId), color: color(b.therapistId), room: room(b.roomId), status: 'confirmed',
      client: 'Przykładowy klient', phone: null, email: null,
      ...(i ? { note: null, split: null } : { note: 'Uraz lewego barku · Woli popołudnia', split: { clientNote: 'Uraz lewego barku', staffNote: 'Woli popołudnia' } }), walkIn: false, locked: null, pass: false, settle: demoSettlement(`demo-${i}`, 170),
    })),
    shifts: shiftStore.get().filter((x) => sameDay(x.start)).map((x) => ({ therapistId: x.therapistId, therapist: name(x.therapistId), start: x.start, end: x.end })),
    sauna: s.sauna?.evenings.find((e) => e.date === day) ?? null,
    events: s.events.filter((e) => sameDay(e.start)).map((e) => ({ id: e.id, title: e.title, type: e.type, start: e.start, end: e.end, taken: e.taken, capacity: e.capacity })),
    rentals: demoInquiries().filter((q) => q.status === 'accepted' && q.start && sameDay(q.start))
      .map((q) => ({ bookingId: q.id, name: q.company ?? q.name, start: q.start!, end: q.end!, note: q.phone })),
    tasks: demoTasks().filter((t) => !t.done && t.dueDate && t.dueDate <= day).map(({ id, title, dueDate, important }) => ({ id, title, dueDate, important })),
    revenue: { total: 640, count: 4, cash: 300, card: 340 },
  };
}
