// Aktualności i promocje (ekran Start) oraz artykuły (Wiedza): z bazy (migracja 0010) albo przykładowe.
import { useSyncExternalStore } from 'react';
import { ApiError, call, getMode } from './backend';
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
  { target: '/sauna', name: 'Sauna', label: 'Zarezerwuj saunę' },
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
const reloadAllPosts = () => Promise.all([reloadContent(), reloadAdminPosts()]);
const reloadAllArticles = () => Promise.all([reloadContent(), reloadAdminArticles()]);

// ---------- panel właściciela ----------
export const contentAdmin = {
  async savePost(p: PostDraft): Promise<string> {
    let id = p.id ?? '';
    if (isDemo()) {
      if (!p.title.trim()) throw new ApiError('Wpisz tytuł.');
      const list = demoPosts();
      const row: Post = { id: id || `p-${Date.now().toString(36)}`, kind: p.kind, title: p.title.trim(), body: p.body.trim(), ctaTarget: p.ctaTarget,
        ctaLabel: ctaLabel(p.ctaTarget), state: p.published ? 'live' : 'draft', showUntil: p.showUntil };
      const i = list.findIndex((x) => x.id === row.id);
      if (i >= 0) list[i] = row; else list.unshift(row);
      id = row.id;
    } else {
      id = await call<string>('admin_save_post', { p: { id: p.id ?? null, kind: p.kind, title: p.title, body: p.body,
        ctaTarget: p.ctaTarget, published: p.published, showUntil: p.showUntil } });
    }
    await reloadAllPosts();
    return id;
  },
  async deletePost(id: string) {
    if (isDemo()) { const l = demoPosts(); l.splice(l.findIndex((x) => x.id === id), 1); }
    else await call('admin_delete_post', { p_id: id });
    await reloadAllPosts();
  },
  async saveArticle(a: ArticleDraft): Promise<string> {
    let id = a.id ?? '';
    if (isDemo()) {
      if (!a.title.trim()) throw new ApiError('Wpisz tytuł artykułu.');
      if (!a.body.trim()) throw new ApiError('Wpisz treść artykułu.');
      const list = demoArticles();
      const row: Article = { id: id || `a-${Date.now().toString(36)}`, title: a.title.trim(), topic: a.topic.trim(), body: a.body.trim(), published: a.published };
      const i = list.findIndex((x) => x.id === row.id);
      if (i >= 0) list[i] = row; else list.push(row);
      id = row.id;
    } else {
      id = await call<string>('admin_save_article', { p: { id: a.id ?? null, title: a.title, topic: a.topic, body: a.body, published: a.published } });
    }
    await reloadAllArticles();
    return id;
  },
  async deleteArticle(id: string) {
    if (isDemo()) { const l = demoArticles(); l.splice(l.findIndex((x) => x.id === id), 1); }
    else await call('admin_delete_article', { p_id: id });
    await reloadAllArticles();
  },
  async moveArticle(id: string, dir: -1 | 1) {
    if (isDemo()) {
      const l = demoArticles();
      const i = l.findIndex((x) => x.id === id);
      const j = i + dir;
      if (i >= 0 && j >= 0 && j < l.length) [l[i], l[j]] = [l[j], l[i]];
    } else {
      await call('admin_move_article', { p_id: id, p_dir: dir });
    }
    await reloadAllArticles();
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
