// Powiadomienia: skrzynka klienta i wysyłka właściciela (baza: migracja 0012). Tryb przykładowy — w pamięci.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode } from './backend';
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
  | 'staff_massage' | 'staff_sauna' | 'staff_event';
export type Overview = {
  devices: number; people: number; accounts: number;
  automations: Record<AutomationKey, { enabled: boolean; params: Record<string, number> }>;
};
// Licznik użytkowników aplikacji w Panelu właściciela (admin_app_users, migracja 0040).
export type AppUsers = {
  accounts: number; clients: number; clientsNew7: number; accountsNew7: number;
  phones: number; peopleWithApp: number; active7: number; active30: number;
  methods: { google: number; email: number; facebook: number; phone: number; other: number };
};
export type PushDraft = { topic: CampaignTopic; title: string; body: string; route: string; routeId?: string | null; audience: string; scheduledFor: Date | null };

export const TOPIC_LABELS: Record<CampaignTopic, string> = {
  events: 'Wydarzenia', last_minute: 'Wolne miejsca', promotions: 'Promocje', recaps: 'Zdjęcia i filmy', articles: 'Artykuły',
  nudges: 'Odpoczynek', info: 'Informacja dla uczestników',
};
export const ROUTES: { route: string; label: string }[] = [
  { route: '/', label: 'Start' }, { route: '/sauna', label: 'Sauna' }, { route: '/masaz', label: 'Masaż' },
  { route: '/wydarzenia', label: 'Wydarzenia' }, { route: '/wiedza', label: 'Wiedza' }, { route: '/zapytanie', label: 'Wynajem' },
  { route: '/bony', label: 'Bony podarunkowe' }, { route: '/karnety', label: 'Karnety' }, { route: '/portfel', label: 'Mój portfel' },
];
export const AUTOMATIONS: { key: AutomationKey; label: string; hint: string }[] = [
  { key: 'reminder_24h', label: 'Przypomnienie dzień przed wizytą', hint: 'Masaż, wieczór w saunie, wydarzenie' },
  { key: 'reminder_2h', label: 'Przypomnienie 2 godziny przed masażem', hint: '„Zjedz coś lekkiego i przyjdź 10 minut wcześniej”' },
  { key: 'waitlist', label: 'Zwolniło się miejsce', hint: 'Do osób z listy oczekujących' },
  { key: 'last_minute', label: 'Wolne miejsca dziś wieczorem', hint: 'Raz dziennie, gdy zostało dużo miejsc w saunie' },
  { key: 'nudge', label: '„Dawno Cię nie było”', hint: 'Raz w tygodniu do osób, które dawno nie przyszły' },
  { key: 'voucher_expiry', label: 'Bon wkrótce wygasa', hint: '30 i 7 dni przed końcem ważności bonu' },
  { key: 'pass_expiry', label: 'Karnet wkrótce wygasa', hint: '14 i 3 dni przed końcem, gdy zostały wejścia' },
];
// Powiadomienia dla obsługi (migracja 0022). Masażysta zawsze dostaje swoje wizyty — przełączniki dotyczą właściciela.
export const STAFF_AUTOMATIONS: { key: AutomationKey; label: string; hint: string }[] = [
  { key: 'staff_massage', label: 'Nowa i odwołana wizyta — masaż', hint: 'Do Ciebie. Masażysta zawsze dostaje informację o swoich wizytach.' },
  { key: 'staff_sauna', label: 'Rezerwacja wieczoru w saunie', hint: 'Nowe i odwołane rezerwacje, z liczbą osób' },
  { key: 'staff_event', label: 'Bilety na wydarzenia', hint: 'Nowe i odwołane bilety' },
];

// Gotowe, przyjacielskie szablony — właściciel tylko poprawia szczegóły.
export const TEMPLATES: { key: string; label: string; topic: CampaignTopic; route: string; audience?: string; title: string; body: string }[] = [
  { key: 'event', label: 'Nowe wydarzenie', topic: 'events', route: '/wydarzenia', title: 'Nowe wydarzenie: Noc Kupały 🔥',
    body: 'Wianki, ognisko i ceremonie do późna. Miejsc jest niewiele — zarezerwuj bilet w aplikacji. Do zobaczenia!' },
  { key: 'last', label: 'Wolne miejsca dziś', topic: 'last_minute', route: '/sauna', title: 'Dziś wieczorem są wolne miejsca 🔥',
    body: 'Sauna, basen i ognisko od 17:00. Wpadnij odsapnąć po pracy — rezerwacja zajmie minutę.' },
  { key: 'recap', label: 'Relacja z wieczoru', topic: 'recaps', route: '/', title: 'Ale to był wieczór! 📸',
    body: 'Zobacz zdjęcia i film z sobotniego wieczoru kakao. Dziękujemy, że byliście z nami!' },
  { key: 'article', label: 'Nowy artykuł', topic: 'articles', route: '/wiedza', title: 'Nowy artykuł na spokojny wieczór 📖',
    body: 'Pięć minut czytania, po których następny wieczór w saunie będzie jeszcze lepszy.' },
  { key: 'promo', label: 'Promocja', topic: 'promotions', route: '/masaz', title: 'Coś miłego dla Ciebie 🎁',
    body: 'W tym tygodniu masaż + wieczór w saunie w lepszej cenie. Zarezerwuj, zanim miejsca znikną.' },
  { key: 'nudge', label: 'Dawno Cię nie było', topic: 'nudges', route: '/sauna', audience: 'lapsed:30', title: 'Dawno Cię nie było 🌿',
    body: 'Tydzień w biegu? Daj sobie wieczór w saunie — odpoczynek też jest w planie dnia. Czekamy na Ciebie!' },
  { key: 'vouchers', label: 'Bony na prezent', topic: 'promotions', route: '/bony', title: 'Prezent, który się pamięta 🎁',
    body: 'Bon na masaż albo wieczór w saunie — zamówisz go w aplikacji i wyślesz z telefonu. Idealny pod choinkę!' },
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
  setInbox({ items: (r?.items ?? []).map((x) => ({ ...x, id: String(x.id) })), unread: Number(r?.unread ?? 0), loaded: true });
}

export async function markRead(id?: string) {
  if (getMode() === 'demo') {
    for (const x of demoInbox) if (!id || x.id === id) x.read = true;
    await reloadInbox(true);
    return;
  }
  await call('mark_inbox_read', { p_id: id ? Number(id) : null });
  await reloadInbox(true);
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
  async appUsers(): Promise<AppUsers> {
    if (getMode() === 'demo') return demoAppUsers;
    return call<AppUsers>('admin_app_users');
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
const demoAppUsers: AppUsers = {
  accounts: 134, clients: 131, clientsNew7: 9, accountsNew7: 9, phones: 97, peopleWithApp: 92, active7: 58, active30: 101,
  methods: { google: 88, email: 43, facebook: 0, phone: 3, other: 0 },
};
const demoOverview: Overview = {
  devices: 97, people: 92, accounts: 131,
  automations: {
    reminder_24h: { enabled: true, params: {} }, reminder_2h: { enabled: true, params: {} }, waitlist: { enabled: true, params: {} },
    last_minute: { enabled: true, params: {} }, nudge: { enabled: true, params: {} }, voucher_expiry: { enabled: true, params: {} },
    pass_expiry: { enabled: true, params: {} },
    staff_massage: { enabled: true, params: {} }, staff_sauna: { enabled: true, params: {} }, staff_event: { enabled: true, params: {} },
  },
};
