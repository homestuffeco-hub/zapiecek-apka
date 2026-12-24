// Forum „Ławka” (0029): działy, tematy, odpowiedzi, zgłoszenia, wyciszanie, moderacja właściciela.
// Reguły (filtr słów, limity, blokady) pilnuje baza. Tryb przykładowy — wszystko w pamięci telefonu.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, refreshed } from './backend';
import type { Raw } from './sauna';

export type ForumSection = { key: string; name: string; description: string; topics: number; lastAt: string | null };
export type ForumBadge = 'zapiecek' | 'masazysta' | null;
export type ForumTopic = {
  id: string; section: string; title: string; excerpt: string; author: string; authorId: string | null; badge: ForumBadge; mine: boolean;
  posts: number; lastAt: string; createdAt: string; pinned: boolean; locked: boolean; hidden: boolean; hiddenReason: string | null; editedAt: string | null;
};
export type ForumPost = { id: string; body: string; author: string; authorId: string | null; badge: ForumBadge; mine: boolean; createdAt: string; hidden: boolean; hiddenReason: string | null; editedAt: string | null };
export type ForumThread = ForumTopic & { body: string; canReply: boolean; posts_: ForumPost[] };
export type ForumHome = {
  enabled: boolean; rules: string; owner: boolean; sections: ForumSection[];
  // acceptedRules: zasady zaakceptowane przed pierwszym wpisem (0053, wymóg Google Play)
  me: { loggedIn: boolean; nick: string | null; acceptedRules: boolean; banned: boolean; bannedUntil: string | null; muted: { id: string; nick: string }[] }; reports: number | null;
};
export type ForumReport = { kind: 'topic' | 'post'; id: string; topicId: string; text: string; author: string; hidden: boolean; count: number; reasons: string[]; lastAt: string };
export type ForumBan = { userId: string; nick: string; until: string | null; reason: string | null; since: string };
export type ForumSettings = { enabled: boolean; rules: string; sections: { key: string; name: string; description: string }[]; bannedWords: string[] };

export const BADGE_LABEL: Record<'zapiecek' | 'masazysta', string> = { zapiecek: 'Zapiecek', masazysta: 'masażysta' };
/** Powód ukrycia wpisu, który autor sam usunął. Taki wpis nie wraca na forum, pilnuje tego baza (0095). */
export const DELETED_BY_AUTHOR = 'Usunięte przez autora';
/** Podpis pod wpisami Zapiecka (forum_nick w bazie). Klient nie może się tak nazwać. */
export const STAFF_AUTHOR = 'Sauna Zapiecek';
export const PREVIEW_FORUM = 'W podglądzie piszesz jako „Sauna Zapiecek”.';

// „przed chwilą”, „15 min temu”, „3 h temu”, „wczoraj”, „12.12”
export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const t = new Date(iso).getTime(), m = Math.floor((now - t) / 60_000);
  if (m < 1) return 'przed chwilą';
  if (m < 60) return `${m} min temu`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} h temu`;
  if (m < 48 * 60) return 'wczoraj';
  const d = new Date(t);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// ---------- stan ----------
// person rośnie przy zmianie konta: spóźniona odpowiedź dla poprzedniej osoby nie wraca na ekran, a otwarte forum wczytuje się od nowa
type State = { home: ForumHome | null; topics: ForumTopic[]; topicsLoaded: boolean; section: string | null; person: number };
let state: State = { home: null, topics: [], topicsLoaded: false, section: null, person: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useForum = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getForumState = () => state;
const isDemo = () => getMode() === 'demo';

const s = (v: unknown) => (v == null ? null : String(v));
const badge = (v: unknown): ForumBadge => (v === 'zapiecek' || v === 'masazysta' ? v : null);
export const parseTopic = (r: Raw): ForumTopic => ({
  id: String(r.id), section: String(r.section ?? ''), title: String(r.title ?? ''), excerpt: String(r.excerpt ?? ''), author: String(r.author ?? ''),
  authorId: s(r.authorId), badge: badge(r.badge), mine: !!r.mine, posts: Number(r.posts ?? 0), lastAt: String(r.lastAt ?? ''),
  createdAt: String(r.createdAt ?? ''), pinned: !!r.pinned, locked: !!r.locked, hidden: !!r.hidden, hiddenReason: s(r.hiddenReason), editedAt: s(r.editedAt),
});
const parsePost = (r: Raw): ForumPost => ({
  id: String(r.id), body: String(r.body ?? ''), author: String(r.author ?? ''), authorId: s(r.authorId), badge: badge(r.badge), mine: !!r.mine,
  createdAt: String(r.createdAt ?? ''), hidden: !!r.hidden, hiddenReason: s(r.hiddenReason), editedAt: s(r.editedAt),
});
export const parseHome = (r: Raw): ForumHome => {
  const me = (r.me as Raw) ?? {};
  return {
    enabled: r.enabled !== false, rules: String(r.rules ?? ''), owner: !!r.owner,
    sections: ((r.sections as Raw[]) ?? []).map((x) => ({ key: String(x.key), name: String(x.name ?? ''), description: String(x.description ?? ''),
      topics: Number(x.topics ?? 0), lastAt: s(x.lastAt) })),
    me: { loggedIn: !!me.loggedIn, nick: s(me.nick), acceptedRules: me.acceptedRules !== false, banned: !!me.banned, bannedUntil: s(me.bannedUntil),
      muted: ((me.muted as Raw[]) ?? []).map((m) => ({ id: String(m.id), nick: String(m.nick ?? '') })) },
    reports: r.reports == null ? null : Number(r.reports),
  };
};

/** Uprawnienia i tematy jednej osoby znikają razem z nią (session.ts → loadAll). */
export function clearForum() { set({ home: null, topics: [], topicsLoaded: false, section: null, person: state.person + 1 }); }
export async function loadForum() {
  if (isDemo()) { set({ home: demo.home() }); return; }
  const p = state.person;
  const home = parseHome(await call<Raw>('app_forum'));
  if (p === state.person) set({ home });
}
/** Inny dział: tematy poprzedniego znikają od razu, żeby bez sieci nie stały pod nową nazwą. */
export function pickSection(section: string | null) { if (section !== state.section) set({ section, topics: [], topicsLoaded: false }); }
export async function loadTopics(section: string | null) {
  pickSection(section);
  if (isDemo()) { set({ topics: demo.topics(section), topicsLoaded: true }); return; }
  const p = state.person;
  const r = await call<Raw[]>('app_forum_topics', { p_section: section });
  if (p === state.person && state.section === section) set({ topics: (r ?? []).map(parseTopic), topicsLoaded: true });
}
export async function loadThread(id: string): Promise<ForumThread> {
  if (isDemo()) return demo.thread(id);
  const r = await call<Raw>('app_forum_topic', { p_id: id });
  return { ...parseTopic(r), body: String(r.body ?? ''), canReply: !!r.canReply, posts_: ((r.posts as Raw[]) ?? []).map(parsePost) };
}
export async function newTopic(p: { section: string; title: string; body: string; asStaff?: boolean }): Promise<string> {
  const id = isDemo() ? demo.newTopic(p) : await call<string>('forum_new_topic', { p });
  await refreshed(loadForum(), loadTopics(state.section));
  return id;
}
export async function reply(topicId: string, body: string, asStaff = false) {
  if (isDemo()) demo.reply(topicId, body); else await call('forum_reply', { p_topic: topicId, p_body: body, p_as_staff: asStaff });
}
// Akceptacja zasad: raz na konto, data zostaje w bazie.
export async function acceptRules() {
  if (isDemo()) demo.accept();
  else {
    await call('forum_accept_rules');
    if (state.home) set({ home: { ...state.home, me: { ...state.home.me, acceptedRules: true } } }); // od razu pole do pisania zamiast zasad
  }
  await refreshed(loadForum());
}
// Zamiast formularza pokaż zasady: zalogowany klient, który ich jeszcze nie zaakceptował (właściciel sam je pisze).
export const mustAcceptRules = (home: ForumHome | null) => !!home && home.me.loggedIn && !home.owner && !home.me.acceptedRules;
export async function deleteMine(kind: 'topic' | 'post', id: string) {
  if (isDemo()) demo.hide(kind, id, DELETED_BY_AUTHOR); else await call('forum_delete_mine', { p_kind: kind, p_id: id });
}
export async function report(kind: 'topic' | 'post', id: string, reason: string): Promise<'reported' | 'hidden'> {
  if (isDemo()) return 'reported';
  return call<'reported' | 'hidden'>('forum_report', { p_kind: kind, p_id: id, p_reason: reason || null });
}
export async function mute(userId: string, on: boolean) {
  if (!isDemo()) await call('forum_mute', { p_user: userId, p_on: on });
  await refreshed(loadForum(), loadTopics(state.section));
}

// ---------- właściciel ----------
export type ForumDecision = 'hide' | 'ban';
export const REASON_MAX = 200;
/** Podpowiedzi powodu, jak w punkcie 3 zasad forum. Właściciel może je dowolnie zmienić. */
export const DECISION_REASONS = ['Obraża inną osobę', 'Wulgaryzmy', 'Reklama lub spam', 'Czyjś telefon, adres lub inne prywatne dane', 'Rady groźne dla zdrowia'];
/** Czego brakuje w formularzu decyzji; null = można zapisać. Te same reguły pilnuje baza. */
export function decisionProblem(action: ForumDecision, reason: string, days: number | null): string | null {
  const r = reason.trim();
  if (r.length < 3) return 'Podaj powód. Autor wpisu go zobaczy.';
  if (r.length > REASON_MAX) return `Powód może mieć najwyżej ${REASON_MAX} znaków.`;
  if (action === 'ban' && days != null && (!Number.isInteger(days) || days < 1 || days > 365)) return 'Blokada: od 1 do 365 dni. Puste pole to blokada bez daty końca.';
  return null;
}
export const forumAdmin = {
  async reports(): Promise<ForumReport[]> {
    if (isDemo()) return [];
    return ((await call<Raw[]>('admin_forum_reports')) ?? []).map((r) => ({ kind: r.kind === 'topic' ? 'topic' : 'post', id: String(r.id),
      topicId: String(r.topicId), text: String(r.text ?? ''), author: String(r.author ?? ''), hidden: !!r.hidden, count: Number(r.count ?? 0),
      reasons: ((r.reasons as unknown[]) ?? []).map(String), lastAt: String(r.lastAt ?? '') }));
  },
  async moderate(kind: 'topic' | 'post', id: string, action: 'hide' | 'unhide' | 'keep' | 'pin' | 'unpin' | 'lock' | 'unlock' | 'delete') {
    if (isDemo()) {
      if (action === 'hide' || action === 'unhide' || action === 'keep') demo.hide(kind, id, action === 'hide' ? 'Ukryte przez Zapiecek' : null);
      else demo.flag(id, action);
      return;
    }
    await call('admin_forum_moderate', { p_kind: kind, p_id: id, p_action: action });
  },
  // Właściciel poprawia temat (tytuł, treść, dział) albo odpowiedź (treść); zwykli użytkownicy nie edytują.
  async edit(kind: 'topic' | 'post', id: string, p: { title?: string; body?: string; section?: string }) {
    if (isDemo()) { demo.edit(kind, id, p); return; }
    await call('admin_forum_edit', { p_kind: kind, p_id: id, p });
  },
  // Ukrycie wpisu albo blokada autora (0095): zawsze z powodem, bo autor dostaje go w wiadomości. days: null = bez daty końca.
  async decide(kind: 'topic' | 'post', id: string, action: ForumDecision, reason: string, days: number | null) {
    if (isDemo()) { demo.hide(kind, id, reason.trim()); return; }
    await call('admin_forum_decide', { p_kind: kind, p_id: id, p_action: action, p_reason: reason.trim(), p_days: action === 'ban' ? days : null });
  },
  async bans(): Promise<ForumBan[]> {
    if (isDemo()) return [];
    return ((await call<Raw[]>('admin_forum_bans')) ?? []).map((b) => ({ userId: String(b.userId), nick: String(b.nick ?? ''), until: s(b.until),
      reason: s(b.reason), since: String(b.since ?? '') }));
  },
  async unban(userId: string) { if (!isDemo()) await call('admin_forum_unban', { p_user: userId }); },
  async settings(): Promise<ForumSettings> {
    if (isDemo()) return demo.settings();
    const r = await call<Raw>('admin_forum_settings');
    return { enabled: r.enabled !== false, rules: String(r.rules ?? ''),
      sections: ((r.sections as Raw[]) ?? []).map((x) => ({ key: String(x.key), name: String(x.name ?? ''), description: String(x.description ?? '') })),
      bannedWords: ((r.bannedWords as unknown[]) ?? []).map(String) };
  },
  async saveSettings(p: ForumSettings) {
    if (isDemo()) demo.saveSettings(p); else await call('admin_save_forum_settings', { p });
    await refreshed(loadForum());
  },
};

// ---------- tryb przykładowy ----------
type DemoTopic = ForumTopic & { body: string; list: ForumPost[] };
const demo = (() => {
  const now = Date.now(), iso = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();
  let settings: ForumSettings = {
    enabled: true,
    rules: 'Forum to miejsce dla gości Zapiecka. Piszemy życzliwie i po imieniu.\n• Bez wulgaryzmów, obrażania i reklam — takie wpisy znikają.\n• Nie podawaj tu telefonu ani adresu — swoich ani cudzych.\n• Pytania o zdrowie: dzielimy się doświadczeniem, ale to nie porada lekarska.\n• Coś nie tak? Dotknij „Zgłoś” — sprawdzimy.',
    sections: [
      { key: 'pierwszy-raz', name: 'Pierwszy raz w saunie', description: 'Pytania początkujących — nie ma głupich pytań' },
      { key: 'ceremonie', name: 'Ceremonie i zapachy', description: 'Aufguss, olejki, ulubione zapachy' },
      { key: 'masaze', name: 'Masaże', description: 'Jaki masaż wybrać, wrażenia po wizycie' },
      { key: 'zdrowie', name: 'Saunowanie a zdrowie', description: 'Odporność, regeneracja, przeciwwskazania' },
      { key: 'wydarzenia', name: 'Wydarzenia', description: 'Noce saunowe, ceremonie — przed i po' },
      { key: 'domowe-spa', name: 'Domowe SPA', description: 'Sposoby na relaks między wizytami' },
      { key: 'pomysly', name: 'Pomysły dla Zapiecka', description: 'Czego chcecie więcej? Czytamy wszystko' },
      { key: 'luzne', name: 'Luźne rozmowy', description: 'Wszystko inne — przy ognisku' },
    ],
    bannedWords: [],
  };
  const T = (id: string, section: string, title: string, body: string, min: number, pinned = false, list: ForumPost[] = []): DemoTopic => ({
    id, section, title, body, excerpt: body.slice(0, 140), author: 'Sauna Zapiecek', authorId: null, badge: 'zapiecek', mine: false,
    posts: list.length, lastAt: iso(list.length ? 5 : min), createdAt: iso(min), pinned, locked: false, hidden: false, hiddenReason: null, editedAt: null, list,
  });
  const P = (id: string, body: string, author: string, b: ForumBadge, min: number): ForumPost =>
    ({ id, body, author, authorId: b ? null : `u-${author}`, badge: b, mine: false, createdAt: iso(min), hidden: false, hiddenReason: null, editedAt: null });
  const topics: DemoTopic[] = [
    T('f-witamy', 'luzne', 'Witamy na forum! Przedstaw się 👋', 'Forum to miejsce, gdzie goście Zapiecka rozmawiają ze sobą — jak na ławce między wejściami do sauny. Napisz, skąd jesteś i co lubisz najbardziej.', 600, true,
      [P('fp1', 'Cześć! Marta z Wasilkowa, najbardziej lubię mokrą saunę i ognisko po wszystkim 🔥', 'Marta W.', null, 120)]),
    T('f-pierwszy', 'pierwszy-raz', 'Pierwszy raz w saunie? Zadaj tu każde pytanie', 'Ile wejść, jak długo, ręcznik czy strój… Na dobry początek: 2–3 wejścia po 8–12 minut, między nimi chłodny prysznic i odpoczynek.', 590),
    T('f-plecy', 'masaze', 'Jaki masaż na zmęczone plecy po pracy przy biurku?', 'Siedzicie cały dzień przy komputerze? Podzielcie się, co Wam pomogło.', 580, false,
      [P('fp2', 'Polecam relaksacyjny 60 min — po tygodniu przy biurku jak nowo narodzona.', 'Kasia L.', null, 200), P('fp3', 'Zapraszam — przy napiętych plecach zaczynam od rozgrzania, potem pracuję głębiej.', 'Ania', 'masazysta', 60)]),
    T('f-noc', 'wydarzenia', 'Jaką noc saunową mamy zrobić następną?', 'Noc przy świecach, ceremonie z muzyką na żywo, a może wieczór dla par? Piszcie pomysły.', 570),
  ];
  let seq = 1;
  let accepted = false;
  const view = (t: DemoTopic): ForumTopic => { const { list: _l, body: _b, ...rest } = t; return { ...rest, posts: t.list.filter((p) => !p.hidden).length }; };
  return {
    home: (): ForumHome => ({ enabled: settings.enabled, rules: settings.rules, owner: true, reports: 0,
      sections: settings.sections.map((x) => ({ ...x, topics: topics.filter((t) => t.section === x.key && !t.hidden).length,
        lastAt: topics.filter((t) => t.section === x.key).map((t) => t.lastAt).sort().at(-1) ?? null })),
      me: { loggedIn: true, nick: 'Ty (przykład)', acceptedRules: accepted, banned: false, bannedUntil: null, muted: [] } }),
    topics: (section: string | null) => topics.filter((t) => (!section || t.section === section) && !t.hidden)
      .sort((a, b) => Number(!!section && b.pinned) - Number(!!section && a.pinned) || b.lastAt.localeCompare(a.lastAt)).map(view),
    thread: (id: string): ForumThread => {
      const t = topics.find((x) => x.id === id);
      if (!t) throw new ApiError('Tego tematu już nie ma.');
      return { ...view(t), body: t.body, canReply: !t.locked && !t.hidden, posts_: t.list.filter((p) => !p.hidden || p.mine) };
    },
    newTopic: (p: { section: string; title: string; body: string }) => {
      if (!settings.sections.some((x) => x.key === p.section)) throw new ApiError('Wybierz dział.');
      if (p.title.trim().length < 3) throw new ApiError('Tytuł: co najmniej 3 znaki.');
      if (p.body.trim().length < 2) throw new ApiError('Napisz coś w treści.');
      const id = `f-${seq++}`;
      topics.unshift({ ...T(id, p.section, p.title.trim(), p.body.trim(), 0), author: 'Ty (przykład)', badge: null, mine: true });
      return id;
    },
    reply: (id: string, body: string) => {
      const t = topics.find((x) => x.id === id);
      if (!t) throw new ApiError('Tego tematu już nie ma.');
      if (body.trim().length < 2) throw new ApiError('Napisz coś w odpowiedzi.');
      t.list.push({ ...P(`fp-${seq++}`, body.trim(), 'Ty (przykład)', null, 0), mine: true });
      t.lastAt = new Date().toISOString();
    },
    hide: (kind: 'topic' | 'post', id: string, reason: string | null) => {
      const items: { hidden: boolean; hiddenReason: string | null; id: string }[] = kind === 'topic' ? topics : topics.flatMap((t) => t.list);
      const x = items.find((i) => i.id === id);
      if (x) { x.hidden = reason != null; x.hiddenReason = reason; }
    },
    edit: (kind: 'topic' | 'post', id: string, p: { title?: string; body?: string; section?: string }) => {
      const now = new Date().toISOString();
      if (p.body !== undefined && p.body.trim().length < 2) throw new ApiError('Napisz coś w treści.');
      if (kind === 'topic') {
        const t = topics.find((x) => x.id === id);
        if (!t) throw new ApiError('Nie ma takiego wpisu.');
        if (p.title !== undefined) { if (p.title.trim().length < 3) throw new ApiError('Tytuł: co najmniej 3 znaki.'); t.title = p.title.trim(); }
        if (p.body !== undefined) { t.body = p.body.trim(); t.excerpt = t.body.slice(0, 140); }
        if (p.section !== undefined) { if (!settings.sections.some((x) => x.key === p.section)) throw new ApiError('Wybierz dział.'); t.section = p.section; }
        t.editedAt = now;
      } else {
        const x = topics.flatMap((t) => t.list).find((i) => i.id === id);
        if (!x) throw new ApiError('Nie ma takiego wpisu.');
        if (p.body !== undefined) x.body = p.body.trim();
        x.editedAt = now;
      }
    },
    flag: (id: string, action: string) => {
      const t = topics.find((x) => x.id === id);
      if (!t) return;
      if (action === 'pin' || action === 'unpin') t.pinned = action === 'pin';
      if (action === 'lock' || action === 'unlock') t.locked = action === 'lock';
      if (action === 'delete') topics.splice(topics.indexOf(t), 1);
    },
    accept: () => { accepted = true; },
    settings: () => JSON.parse(JSON.stringify(settings)) as ForumSettings,
    saveSettings: (p: ForumSettings) => {
      if (!p.sections.length || p.sections.length > 12) throw new ApiError('Działów: od 1 do 12.');
      if (p.sections.some((x) => x.name.trim().length < 2)) throw new ApiError('Nazwa działu: od 2 do 40 znaków.');
      settings = JSON.parse(JSON.stringify({ ...p, sections: p.sections.map((x, i) => ({ ...x, key: x.key || `d${i + 1}` })) }));
    },
  };
})();
