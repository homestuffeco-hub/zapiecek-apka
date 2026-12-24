// Powiadomienia: skrzynka klienta i wysyłka właściciela (baza: migracja 0012). Tryb przykładowy — w pamięci.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, refreshed } from './backend';
import type { PushTopic } from './settings';

export type CampaignTopic = PushTopic | 'info';
export type InboxItem = { id: string; title: string; body: string; route: string | null; routeId: string | null; kind: string; createdAt: string; read: boolean };
export type Campaign = {
  id: string; topic: CampaignTopic; title: string; body: string; route: string | null; audience: string; scheduledFor: string;
  status: 'scheduled' | 'sent' | 'cancelled'; automation: string | null;
  recipients: number; pushed: number; delivered: number; inbox: number; failed: number; read: number;
};
export type Reach = { total: number; push: number; inbox: number; noApp: number; cap: number; pushOff: number; optedOut: number };
export type AutomationKey = 'reminder_24h' | 'reminder_2h' | 'waitlist' | 'last_minute' | 'nudge' | 'voucher_expiry' | 'pass_expiry'
  | 'booking_confirm' | 'staff_massage' | 'staff_sauna' | 'staff_event' | 'staff_therapist';
export type Overview = {
  devices: number; people: number; accounts: number;
  automations: Record<AutomationKey, { enabled: boolean; params: Record<string, number> }>;
};
export type PushDraft = { topic: CampaignTopic; title: string; body: string; route: string; routeId?: string | null; audience: string; scheduledFor: Date | null };

export const TOPIC_LABELS: Record<CampaignTopic, string> = {
  events: 'Wydarzenia', last_minute: 'Wolne miejsca', promotions: 'Promocje', recaps: 'Zdjęcia i filmy', articles: 'Artykuły',
  nudges: 'Odpoczynek', info: 'Informacja dla uczestników',
};
export const ROUTES: { route: string; label: string }[] = [
  { route: '/', label: 'Start' }, { route: '/masaz', label: 'Masaż' },
  { route: '/wydarzenia', label: 'Wydarzenia' }, { route: '/wiedza', label: 'Wiedza' }, { route: '/zapytanie', label: 'Wynajem' },
  { route: '/bony', label: 'Bony podarunkowe' }, { route: '/karnety', label: 'Karnety' },
];
// Wiadomość sprzed aktualizacji może prowadzić do ekranu, którego aplikacja już nie ma: powiadomienie otwiera wtedy Konto,
// a skrzynka jej nie pokazuje, bo mówi o rzeczy, której klient nie znajdzie.
const GONE = ['/portfel'];
export const messageRoute = (route: string): string => (GONE.includes(route) ? '/konto' : route);
export const AUTOMATIONS: { key: AutomationKey; label: string; hint: string }[] = [
  { key: 'booking_confirm', label: 'Potwierdzenie rezerwacji', hint: 'Od razu po rezerwacji; domyślnie wyłączone' },
  { key: 'reminder_24h', label: 'Przypomnienie dzień przed wizytą', hint: 'Masaż i wydarzenie' },
  { key: 'reminder_2h', label: 'Przypomnienie 2 godziny przed masażem', hint: '„Zjedz coś lekkiego i przyjdź 10 minut wcześniej”' },
  { key: 'waitlist', label: 'Zwolniło się miejsce', hint: 'Do osób z listy oczekujących' },
  { key: 'nudge', label: '„Dawno Cię nie było”', hint: 'Raz w tygodniu do osób, które dawno nie przyszły' },
  { key: 'voucher_expiry', label: 'Bon wkrótce wygasa', hint: '30 i 7 dni przed końcem ważności bonu' },
  { key: 'pass_expiry', label: 'Karnet wkrótce wygasa', hint: '14 i 3 dni przed końcem, gdy zostały wejścia' },
];
// Powiadomienia właściciela o rezerwacjach (0022). Masażyści mają osobny przełącznik (0050).
export const STAFF_AUTOMATIONS: { key: AutomationKey; label: string; hint: string }[] = [
  { key: 'staff_massage', label: 'Nowa i odwołana wizyta — masaż', hint: 'U wszystkich masażystów, z imieniem osoby i klienta' },
  { key: 'staff_sauna', label: 'Sauna w promocji', hint: 'Wieczór w saunie zarezerwowany w pakiecie promocyjnym' },
  { key: 'staff_event', label: 'Bilety na wydarzenia', hint: 'Nowe i odwołane bilety' },
];
export const THERAPIST_AUTOMATIONS: { key: AutomationKey; label: string; hint: string }[] = [
  { key: 'staff_therapist', label: 'Wizyty masażysty', hint: 'Nowa, zmieniona i odwołana wizyta — każdy masażysta tylko o swoich' },
];

// Gotowe, przyjacielskie szablony — właściciel tylko poprawia szczegóły.
export const TEMPLATES: { key: string; label: string; topic: CampaignTopic; route: string; audience?: string; title: string; body: string }[] = [
  { key: 'event', label: 'Nowe wydarzenie', topic: 'events', route: '/wydarzenia', title: 'Nowe wydarzenie: Noc Kupały 🔥',
    body: 'Wianki, ognisko i ceremonie do późna. Miejsc jest niewiele — zarezerwuj bilet w aplikacji. Do zobaczenia!' },
  { key: 'last', label: 'Wolne miejsca dziś', topic: 'last_minute', route: '/wydarzenia', title: 'Dziś wieczorem są wolne miejsca 🔥',
    body: 'Na dzisiejsze wydarzenie zostały jeszcze miejsca. Sauna, basen i ognisko — rezerwacja zajmie minutę.' },
  { key: 'recap', label: 'Relacja z wieczoru', topic: 'recaps', route: '/', title: 'Ale to był wieczór! 📸',
    body: 'Zobacz zdjęcia i film z sobotniego wieczoru kakao. Dziękujemy, że byliście z nami!' },
  { key: 'article', label: 'Nowy artykuł', topic: 'articles', route: '/wiedza', title: 'Nowy artykuł na spokojny wieczór 📖',
    body: 'Pięć minut czytania, po których następny wieczór w saunie będzie jeszcze lepszy.' },
  { key: 'promo', label: 'Promocja', topic: 'promotions', route: '/masaz', title: 'Coś miłego dla Ciebie 🎁',
    body: 'W tym tygodniu masaż + wieczór w saunie w lepszej cenie. Zarezerwuj, zanim miejsca znikną.' },
  { key: 'nudge', label: 'Dawno Cię nie było', topic: 'nudges', route: '/wydarzenia', audience: 'lapsed:30', title: 'Dawno Cię nie było 🌿',
    body: 'Tydzień w biegu? Wpadnij na wydarzenie saunowe albo masaż — odpoczynek też jest w planie dnia. Czekamy na Ciebie!' },
  { key: 'vouchers', label: 'Bony na prezent', topic: 'promotions', route: '/bony', title: 'Prezent, który się pamięta 🎁',
    body: 'Bon na masaż albo wydarzenie saunowe — zamówisz go w aplikacji i wyślesz z telefonu. Idealny pod choinkę!' },
  { key: 'custom', label: 'Własna', topic: 'events', route: '/', title: '', body: '' },
];

// ---------- skrzynka klienta ----------
type InboxState = { items: InboxItem[]; unread: number; loaded: boolean };
let inbox: InboxState = { items: [], unread: 0, loaded: false };
const listeners = new Set<() => void>();
const setInbox = (patch: Partial<InboxState>) => { inbox = { ...inbox, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useInbox = () => useSyncExternalStore(subscribe, () => inbox, () => inbox);
export const getInbox = () => inbox;

export async function reloadInbox(loggedIn: boolean) {
  const mode = getMode();
  if (mode === 'demo') {
    setInbox({ items: demoInbox, unread: demoInbox.filter((x) => !x.read).length, loaded: true });
    return;
  }
  if (mode !== 'live' || !loggedIn) { setInbox({ items: [], unread: 0, loaded: true }); return; }
  const r = await call<{ unread: number; items: InboxItem[] }>('app_my_inbox');
  const all = r?.items ?? [], items = all.filter((x) => !GONE.includes(x.route ?? ''));
  const hidden = all.filter((x) => !x.read).length - items.filter((x) => !x.read).length;
  setInbox({ items: items.map((x) => ({ ...x, id: String(x.id) })), unread: Math.max(0, Number(r?.unread ?? 0) - hidden), loaded: true });
}

/** Licznik na dzwonku po przeczytaniu albo usunięciu jednej wiadomości (bez id: wszystkich). */
const unreadWithout = (id?: string) => (id ? Math.max(0, inbox.unread - (inbox.items.some((x) => x.id === id && !x.read) ? 1 : 0)) : 0);

export async function markRead(id?: string) {
  if (getMode() === 'demo') {
    for (const x of demoInbox) if (!id || x.id === id) x.read = true;
    await reloadInbox(true);
    return;
  }
  await call('mark_inbox_read', { p_id: id ? Number(id) : null });
  // od razu na ekranie; świeża skrzynka z bazy zaraz potem (backend.ts → refreshed)
  setInbox({ items: inbox.items.map((x) => (!id || x.id === id ? { ...x, read: true } : x)), unread: unreadWithout(id) });
  await refreshed(reloadInbox(true));
}

// Usuwa z mojej skrzynki jedną wiadomość albo (bez id) wszystkie (0050).
export async function deleteMessage(id?: string) {
  if (getMode() === 'demo') {
    for (let i = demoInbox.length - 1; i >= 0; i--) if (!id || demoInbox[i].id === id) demoInbox.splice(i, 1);
  } else {
    await call('delete_my_message', { p_id: id ? Number(id) : null });
    setInbox({ items: id ? inbox.items.filter((x) => x.id !== id) : [], unread: unreadWithout(id) });
  }
  await refreshed(reloadInbox(true));
}

// ---------- właściciel ----------
const parseCampaign = (r: Record<string, unknown>): Campaign => ({
  id: String(r.id), topic: r.topic as CampaignTopic, title: String(r.title ?? ''), body: String(r.body ?? ''), route: (r.route as string) ?? null,
  audience: String(r.audience ?? 'all'), scheduledFor: String(r.scheduledFor), status: r.status as Campaign['status'],
  automation: (r.automation as string) ?? null, recipients: Number(r.recipients ?? 0), pushed: Number(r.pushed ?? 0),
  delivered: Number(r.delivered ?? 0), inbox: Number(r.inbox ?? 0), failed: Number(r.failed ?? 0), read: Number(r.read ?? 0),
});

export const pushAdmin = {
  async overview(): Promise<Overview> {
    if (getMode() === 'demo') return demoOverview;
    return call<Overview>('admin_push_overview');
  },
  async reach(topic: CampaignTopic, audience: string): Promise<Reach> {
    if (getMode() === 'demo') return { total: 120, push: topic === 'articles' ? 64 : 86, inbox: 22, noApp: 18, cap: 4, pushOff: 0, optedOut: topic === 'articles' ? 34 : 12 };
    return call<Reach>('admin_push_audience', { p_topic: topic, p_audience: audience });
  },
  async send(d: PushDraft): Promise<{ sentNow: boolean; push: number; inbox: number; scheduledFor: string }> {
    if (getMode() === 'demo') {
      if (!d.title.trim() || !d.body.trim()) throw new ApiError('Wpisz tytuł i treść.');
      const now = !d.scheduledFor || +d.scheduledFor <= Date.now();
      demoCampaigns.unshift({ id: `c-${Date.now().toString(36)}`, topic: d.topic, title: d.title.trim(), body: d.body.trim(), route: d.route,
        audience: d.audience, scheduledFor: (d.scheduledFor ?? new Date()).toISOString(), status: now ? 'sent' : 'scheduled', automation: null,
        recipients: now ? 108 : 0, pushed: now ? 86 : 0, delivered: now ? 84 : 0, inbox: now ? 22 : 0, failed: 0, read: 0 });
      return { sentNow: now, push: now ? 86 : 0, inbox: now ? 22 : 0, scheduledFor: (d.scheduledFor ?? new Date()).toISOString() };
    }
    const r = await call<{ sentNow: boolean; push: number; inbox: number; scheduledFor: string }>('admin_send_push', { p: {
      topic: d.topic, title: d.title, body: d.body, route: d.route, routeId: d.routeId ?? null, audience: d.audience,
      scheduledFor: d.scheduledFor ? d.scheduledFor.toISOString() : null,
    } });
    return { sentNow: !!r?.sentNow, push: Number(r?.push ?? 0), inbox: Number(r?.inbox ?? 0), scheduledFor: String(r?.scheduledFor ?? '') };
  },
  async cancel(id: string) {
    if (getMode() === 'demo') { const c = demoCampaigns.find((x) => x.id === id); if (c && c.status === 'scheduled') c.status = 'cancelled'; return; }
    await call('admin_cancel_push', { p_id: id });
  },
  // Usuwa z historii jedną wiadomość albo (bez id) wszystkie wysłane i odwołane; zaplanowane zostają (0050).
  async remove(id?: string) {
    if (getMode() === 'demo') {
      for (let i = demoCampaigns.length - 1; i >= 0; i--) if (demoCampaigns[i].status !== 'scheduled' && (!id || demoCampaigns[i].id === id)) demoCampaigns.splice(i, 1);
      return;
    }
    await call('admin_delete_push', { p_id: id ?? null });
  },
  // Zmiana zaplanowanej (jeszcze niewysłanej) wiadomości: tytuł, treść, termin.
  async edit(id: string, p: { title?: string; body?: string; scheduledFor?: Date }) {
    if (getMode() === 'demo') {
      const c = demoCampaigns.find((x) => x.id === id);
      if (!c || c.status !== 'scheduled') throw new ApiError('Tej wiadomości nie da się już zmienić.');
      if (p.title !== undefined) c.title = p.title.trim();
      if (p.body !== undefined) c.body = p.body.trim();
      if (p.scheduledFor) c.scheduledFor = p.scheduledFor.toISOString();
      return;
    }
    await call('admin_edit_push', { p_id: id, p: { ...p, scheduledFor: p.scheduledFor?.toISOString() } });
  },
  async campaigns(): Promise<Campaign[]> {
    if (getMode() === 'demo') return [...demoCampaigns];
    return ((await call<Record<string, unknown>[]>('admin_push_campaigns')) ?? []).map(parseCampaign);
  },
  async setAutomation(key: AutomationKey, enabled: boolean, params?: Record<string, number>) {
    if (getMode() === 'demo') {
      demoOverview.automations[key] = { enabled, params: { ...demoOverview.automations[key].params, ...(params ?? {}) } };
      return;
    }
    await call('admin_set_push_automation', { p_key: key, p_enabled: enabled, p_params: params ?? null });
  },
};

// ---------- tryb przykładowy ----------
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const demoInbox: InboxItem[] = [
  { id: 'i1', title: 'Dziś wieczorem są wolne miejsca 🔥', body: 'Zostało 9 wolnych miejsc w saunie (17:00–23:00). Wpadnij odsapnąć po pracy — rezerwacja zajmie minutę.', route: '/sauna', routeId: null, kind: 'campaign', createdAt: ago(3), read: false },
  { id: 'i2', title: 'Nowe wydarzenie: Nordycka noc ❄️', body: 'Ceremonie z lodem i ogniskiem. Miejsc jest niewiele — zarezerwuj bilet w aplikacji.', route: '/wydarzenia', routeId: null, kind: 'campaign', createdAt: ago(28), read: false },
  { id: 'i3', title: 'Ale to był wieczór! 📸', body: 'Zobacz zdjęcia z sobotniego wieczoru kakao. Dziękujemy, że byliście z nami!', route: '/', routeId: null, kind: 'campaign', createdAt: ago(70), read: true },
];
const demoCampaigns: Campaign[] = [
  { id: 'c1', topic: 'last_minute', title: 'Dziś wieczorem są wolne miejsca 🔥', body: 'Zostało 9 wolnych miejsc w saunie.', route: '/sauna', audience: 'free_tonight', scheduledFor: ago(3), status: 'sent', automation: 'last_minute', recipients: 112, pushed: 90, delivered: 88, inbox: 22, failed: 2, read: 41 },
  { id: 'c2', topic: 'events', title: 'Nowe wydarzenie: Nordycka noc ❄️', body: 'Ceremonie z lodem i ogniskiem.', route: '/wydarzenia', audience: 'all', scheduledFor: ago(28), status: 'sent', automation: null, recipients: 118, pushed: 95, delivered: 95, inbox: 23, failed: 0, read: 63 },
];
const demoOverview: Overview = {
  devices: 97, people: 92, accounts: 131,
  automations: {
    reminder_24h: { enabled: true, params: {} }, reminder_2h: { enabled: true, params: {} }, waitlist: { enabled: true, params: {} },
    last_minute: { enabled: true, params: {} }, nudge: { enabled: true, params: {} }, voucher_expiry: { enabled: true, params: {} },
    pass_expiry: { enabled: true, params: {} }, booking_confirm: { enabled: false, params: {} },
    staff_massage: { enabled: true, params: {} }, staff_sauna: { enabled: true, params: {} }, staff_event: { enabled: true, params: {} },
    staff_therapist: { enabled: true, params: {} },
  },
};
