// Opinie po wizycie (migracja 0020): ocena dla właściciela + link do opinii Google (pokazywany każdemu, bez względu na ocenę).
import { ApiError, call, getMode } from './backend';

export type ReviewInfo = { googleUrl: string | null; booking: { id: string; service: string | null; end: string } | null; mine: { rating: number; comment: string | null } | null };
export type ReviewSettings = { enabled: boolean; googleUrl: string | null; delayHours: number };
export type ReviewItem = { id: string; rating: number; comment: string | null; at: string; name: string; phone: string | null; email: string | null; service: string | null };
export type AdminReviews = { settings: ReviewSettings; avg: number | null; count: number; asked: number; items: ReviewItem[] };

type Raw = Record<string, unknown>;
const DEMO_SETTINGS: ReviewSettings = { enabled: true, googleUrl: null, delayHours: 3 };
let demoSettings = { ...DEMO_SETTINGS };
const demoItems: ReviewItem[] = [
  { id: 'd1', rating: 5, comment: 'Ania ma złote ręce, wieczór w saunie cudowny!', at: new Date(Date.now() - 86_400_000).toISOString(), name: 'Marta K.', phone: '600 100 200', email: null, service: 'Masaż relaksacyjny' },
  { id: 'd2', rating: 3, comment: 'Za mało ręczników przy basenie.', at: new Date(Date.now() - 3 * 86_400_000).toISOString(), name: 'Piotr', phone: null, email: 'piotr@example.com', service: 'Wieczór w saunie' },
];
const parseSettings = (r: Raw | null | undefined): ReviewSettings => ({
  enabled: r?.enabled !== false, googleUrl: r?.googleUrl ? String(r.googleUrl) : null, delayHours: Number(r?.delayHours ?? 3),
});

export async function loadReviewInfo(bookingId: string | null): Promise<ReviewInfo> {
  if (getMode() !== 'live') return { googleUrl: demoSettings.googleUrl, booking: null, mine: null };
  const r = await call<Raw>('app_review_info', { p_booking: bookingId });
  const b = r?.booking as Raw | null;
  const m = r?.mine as Raw | null;
  return {
    googleUrl: r?.googleUrl ? String(r.googleUrl) : null,
    booking: b ? { id: String(b.id), service: b.service ? String(b.service) : null, end: String(b.end) } : null,
    mine: m ? { rating: Number(m.rating), comment: m.comment ? String(m.comment) : null } : null,
  };
}

// Uwaga Pawła nr 28: zakończona wizyta znika z „Moich wizyt”, gdy klient ją ocenił.
// Pytamy tylko o zakończone (baza oddaje je najwyżej z ostatniej doby). Gdy sprawdzenie się nie uda, wizyta zostaje.
export async function hideReviewed<T extends { id: string }>(list: T[], isOver: (b: T) => boolean,
  isReviewed: (id: string) => Promise<boolean> = async (id) => !!(await loadReviewInfo(id)).mine): Promise<T[]> {
  const hide = await Promise.all(list.map((b) => (isOver(b) ? isReviewed(b.id).catch(() => false) : false)));
  return list.filter((_, i) => !hide[i]);
}

export async function submitReview(bookingId: string | null, rating: number, comment: string) {
  if (getMode() === 'preview') throw new ApiError('W podglądzie ocena jest wyłączona — klient ocenia w aplikacji po zalogowaniu.');
  if (getMode() === 'demo') { demoItems.unshift({ id: `d${Date.now()}`, rating, comment: comment || null, at: new Date().toISOString(), name: 'Ty', phone: null, email: null, service: null }); return; }
  await call('submit_review', { p_booking: bookingId, p_rating: rating, p_comment: comment });
}

export async function loadAdminReviews(): Promise<AdminReviews> {
  if (getMode() === 'demo') {
    const rated = demoItems.filter((x) => x.rating);
    return { settings: { ...demoSettings }, avg: rated.length ? Math.round((rated.reduce((a, x) => a + x.rating, 0) / rated.length) * 10) / 10 : null,
      count: rated.length, asked: 0, items: [...demoItems] };
  }
  const r = await call<Raw>('admin_reviews');
  return {
    settings: parseSettings(r?.settings as Raw), avg: r?.avg == null ? null : Number(r.avg), count: Number(r?.count ?? 0), asked: Number(r?.asked ?? 0),
    items: ((r?.items as Raw[]) ?? []).map((x) => ({
      id: String(x.id), rating: Number(x.rating ?? 0), comment: x.comment ? String(x.comment) : null, at: String(x.at ?? ''),
      name: String(x.name ?? 'Klient'), phone: x.phone ? String(x.phone) : null, email: x.email ? String(x.email) : null, service: x.service ? String(x.service) : null,
    })),
  };
}

const GOOGLE_RE = /^https:\/\/([a-z0-9-]+\.)*(google\.[a-z.]+|g\.page|goo\.gl|maps\.app\.goo\.gl)(\/|$)/i;
export async function saveReviewSettings(s: ReviewSettings): Promise<ReviewSettings> {
  const url = s.googleUrl?.trim() || null;
  if (url && !GOOGLE_RE.test(url)) throw new ApiError('To nie wygląda na link Google. Skopiuj go z Profilu Firmy w Google: „Poproś o opinie”.');
  if (getMode() === 'demo') { demoSettings = { ...s, googleUrl: url }; return { ...demoSettings }; }
  return parseSettings(await call<Raw>('admin_save_review_settings', { p: { enabled: s.enabled, googleUrl: url, delayHours: s.delayHours } }));
}
