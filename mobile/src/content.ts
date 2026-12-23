// Aktualności i promocje (ekran Start) oraz artykuły (Wiedza): z bazy (migracja 0010) albo przykładowe.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode, refreshed } from './backend';
import { seedArticles, seedPosts } from './content-seed';
import type { Raw } from './sauna';

export type PostKind = 'news' | 'promo' | 'event';
export type PostState = 'draft' | 'live' | 'expired';
export type Post = {
  id: string; kind: PostKind; title: string; body: string; ctaLabel: string | null; ctaTarget: string | null;
  state: PostState; showUntil: string | null;
};
export type PostDraft = { id?: string | null; kind: PostKind; title: string; body: string; ctaTarget: string | null; published: boolean; showUntil: string | null };
export type Article = { id: string; title: string; topic: string; body: string; published: boolean };
export type ArticleDraft = { id?: string | null; title: string; topic: string; body: string; published: boolean };

export const POST_KINDS: Record<PostKind, string> = { news: 'Aktualność', promo: 'Promocja', event: 'Wydarzenie' };
// Przycisk we wpisie prowadzi tylko do ekranów aplikacji — tak samo pilnuje baza.
export const CTA_TARGETS = [
  { target: '/masaz', name: 'Masaż', label: 'Zarezerwuj masaż' },
  { target: '/wydarzenia', name: 'Wydarzenia', label: 'Zobacz wydarzenia' },
  { target: '/zapytanie', name: 'Wynajem', label: 'Zapytaj o termin' },
  { target: '/wiedza', name: 'Wiedza', label: 'Czytaj' },
  { target: '/bony', name: 'Bony', label: 'Kup bon' },
  { target: '/karnety', name: 'Karnety', label: 'Kup karnet' },
] as const;
export const ctaLabel = (target: string | null) => CTA_TARGETS.find((x) => x.target === target)?.label ?? null;

type State = { posts: Post[]; articles: Article[]; adminPosts: Post[]; adminArticles: Article[]; loaded: boolean };
let state: State = { posts: [], articles: [], adminPosts: [], adminArticles: [], loaded: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useContent = () => useSyncExternalStore(subscribe, () => state, () => state);
export const getContentState = () => state;
export function clearContent() { set({ posts: [], articles: [], adminPosts: [], adminArticles: [], loaded: false }); }
const isDemo = () => getMode() === 'demo';

const parsePost = (r: Raw): Post => ({
  id: String(r.id), kind: (r.kind as PostKind) ?? 'news', title: String(r.title ?? ''), body: String(r.body ?? ''),
  ctaLabel: r.ctaLabel == null ? null : String(r.ctaLabel), ctaTarget: r.ctaTarget == null ? null : String(r.ctaTarget),
  state: (r.state as PostState) ?? 'live', showUntil: r.showUntil == null ? null : String(r.showUntil),
});
const parseArticle = (r: Raw): Article => ({
  id: String(r.id), title: String(r.title ?? ''), topic: String(r.topic ?? ''), body: String(r.body ?? ''), published: r.published == null ? true : !!r.published,
});

// ---------- odczyt ----------
export async function reloadContent() {
  if (isDemo()) {
    set({ posts: demoPosts().filter((p) => p.state === 'live'), articles: demoArticles().filter((a) => a.published), loaded: true });
    return;
  }
  const [posts, articles] = await Promise.all([call<Raw[]>('app_posts'), call<Raw[]>('app_articles')]);
  set({ posts: (posts ?? []).map(parsePost), articles: (articles ?? []).map(parseArticle), loaded: true });
}
export async function reloadAdminPosts() {
  if (isDemo()) { set({ adminPosts: [...demoPosts()] }); return; }
  set({ adminPosts: ((await call<Raw[]>('admin_posts')) ?? []).map(parsePost) });
}
export async function reloadAdminArticles() {
  if (isDemo()) { set({ adminArticles: [...demoArticles()] }); return; }
  set({ adminArticles: ((await call<Raw[]>('admin_articles')) ?? []).map(parseArticle) });
}
// Po zapisie (backend.ts → refreshed): zmiana od razu na liście w Panelu i u klienta, potem świeże dane z bazy.
const freshPosts = () => refreshed(reloadContent(), reloadAdminPosts());
const freshArticles = () => refreshed(reloadContent(), reloadAdminArticles());
/** Pozycja na liście zostaje na swoim miejscu; nowy wpis baza oddaje na początku, nowy artykuł na końcu. */
const put = <T extends { id: string }>(list: T[], x: T, first = false) =>
  list.some((y) => y.id === x.id) ? list.map((y) => (y.id === x.id ? x : y)) : first ? [x, ...list] : [...list, x];
const without = <T extends { id: string }>(list: T[], id: string) => list.filter((x) => x.id !== id);
const swap = <T extends { id: string }>(list: T[], id: string, dir: -1 | 1) => {
  const i = list.findIndex((x) => x.id === id), j = i + dir, next = [...list];
  if (i >= 0 && j >= 0 && j < list.length) [next[i], next[j]] = [next[j], next[i]];
  return next;
};
const postOf = (id: string, p: PostDraft): Post => ({ id, kind: p.kind, title: p.title.trim(), body: p.body.trim(), ctaTarget: p.ctaTarget,
  ctaLabel: ctaLabel(p.ctaTarget), state: p.published ? 'live' : 'draft', showUntil: p.showUntil });
const articleOf = (id: string, a: ArticleDraft): Article => ({ id, title: a.title.trim(), topic: a.topic.trim(), body: a.body.trim(), published: a.published });

// ---------- panel właściciela ----------
export const contentAdmin = {
  async savePost(p: PostDraft): Promise<string> {
    let id = p.id ?? '';
    if (isDemo()) {
      if (!p.title.trim()) throw new ApiError('Wpisz tytuł.');
      id ||= `p-${Date.now().toString(36)}`;
      dPosts = put(demoPosts(), postOf(id, p), true);
    } else {
      id = await call<string>('admin_save_post', { p: { id: p.id ?? null, kind: p.kind, title: p.title, body: p.body,
        ctaTarget: p.ctaTarget, published: p.published, showUntil: p.showUntil } });
      const row = postOf(id, p);
      set({ adminPosts: put(state.adminPosts, row, true), posts: p.published ? put(state.posts, row, true) : without(state.posts, id) });
    }
    await freshPosts();
    return id;
  },
  /** Zmiana jednego pola wpisu (np. przełącznik na liście): reszta z bazy, nie z pamięci telefonu. */
  async editPost(id: string, change: Partial<PostDraft>): Promise<string> {
    await reloadAdminPosts();
    const p = state.adminPosts.find((x) => x.id === id);
    if (!p) throw new ApiError('Nie ma już tego wpisu.');
    return contentAdmin.savePost({ kind: p.kind, title: p.title, body: p.body, ctaTarget: p.ctaTarget, published: p.state === 'live',
      showUntil: p.state === 'expired' ? null : p.showUntil, ...change, id });
  },
  async deletePost(id: string) {
    if (isDemo()) dPosts = without(demoPosts(), id);
    else {
      await call('admin_delete_post', { p_id: id });
      set({ adminPosts: without(state.adminPosts, id), posts: without(state.posts, id) });
    }
    await freshPosts();
  },
  async saveArticle(a: ArticleDraft): Promise<string> {
    let id = a.id ?? '';
    if (isDemo()) {
      if (!a.title.trim()) throw new ApiError('Wpisz tytuł artykułu.');
      if (!a.body.trim()) throw new ApiError('Wpisz treść artykułu.');
      id ||= `a-${Date.now().toString(36)}`;
      dArticles = put(demoArticles(), articleOf(id, a));
    } else {
      id = await call<string>('admin_save_article', { p: { id: a.id ?? null, title: a.title, topic: a.topic, body: a.body, published: a.published } });
      const row = articleOf(id, a);
      set({ adminArticles: put(state.adminArticles, row), articles: a.published ? put(state.articles, row) : without(state.articles, id) });
    }
    await freshArticles();
    return id;
  },
  async editArticle(id: string, change: Partial<ArticleDraft>): Promise<string> {
    await reloadAdminArticles();
    const a = state.adminArticles.find((x) => x.id === id);
    if (!a) throw new ApiError('Nie ma już tego artykułu.');
    return contentAdmin.saveArticle({ title: a.title, topic: a.topic, body: a.body, published: a.published, ...change, id });
  },
  async deleteArticle(id: string) {
    if (isDemo()) dArticles = without(demoArticles(), id);
    else {
      await call('admin_delete_article', { p_id: id });
      set({ adminArticles: without(state.adminArticles, id), articles: without(state.articles, id) });
    }
    await freshArticles();
  },
  async moveArticle(id: string, dir: -1 | 1) {
    if (isDemo()) dArticles = swap(demoArticles(), id, dir);
    else {
      await call('admin_move_article', { p_id: id, p_dir: dir });
      const adminArticles = swap(state.adminArticles, id, dir); // klient widzi opublikowane w tej samej kolejności
      set({ adminArticles, articles: adminArticles.filter((a) => a.published) });
    }
    await freshArticles();
  },
};

// ---------- tryb przykładowy ----------
let dPosts: Post[] | null = null;
let dArticles: Article[] | null = null;
function demoPosts(): Post[] {
  // w trybie przykładowym wpis startowy jest od razu widoczny, żeby było widać, jak wygląda na ekranie Start
  if (!dPosts) dPosts = seedPosts.map((p) => ({ id: p.key, kind: p.kind, title: p.title, body: p.body, ctaTarget: p.ctaTarget,
    ctaLabel: ctaLabel(p.ctaTarget), state: 'live' as PostState, showUntil: null }));
  return dPosts;
}
function demoArticles(): Article[] {
  if (!dArticles) dArticles = seedArticles.map((a) => ({ id: a.key, title: a.title, topic: a.topic, body: a.body, published: true }));
  return dArticles;
}
