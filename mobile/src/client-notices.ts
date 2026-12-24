// Ostrzeżenie przed blokadą i blokada z powodem dla klienta (0095). Prywatny powód właściciela (blockReason) to osobna rzecz i nigdy nie wychodzi do klienta.
// Baza wysyła wiadomość w aplikacji, a automat blokuje dopiero po ostrzeżeniu.
import { ApiError, call, getMode } from './backend';
import { type ClientFlags } from './client-flags';
import { loadClientFlags, saveClientFlags } from './client-flags-api';

export type ClientNotice = { warnedAt: string | null; reason: string };
export const CLIENT_REASON_MIN = 3;
export const CLIENT_REASON_MAX = 200;

/** Te same granice i te same słowa co w bazie. */
export const reasonProblem = (reason: string): string | null => {
  const n = reason.trim().length;
  return n < CLIENT_REASON_MIN || n > CLIENT_REASON_MAX ? `Powód dla klienta: od ${CLIENT_REASON_MIN} do ${CLIENT_REASON_MAX} znaków.` : null;
};
const checked = (reason: string) => {
  const problem = reasonProblem(reason);
  if (problem) throw new ApiError(problem);
  return reason.trim();
};
const toNotice = (r: Partial<ClientNotice> | null): ClientNotice => ({ warnedAt: r?.warnedAt ?? null, reason: r?.reason ?? '' });

const demo = new Map<string, ClientNotice>([['k-darek', { warnedAt: new Date(Date.now() - 20 * 86_400_000).toISOString(), reason: '2 nieobecności na umówionych wizytach' }]]);

export async function loadNotice(clientId: string): Promise<ClientNotice> {
  if (getMode() === 'demo') return toNotice(demo.get(clientId) ?? null);
  return toNotice(await call<ClientNotice | null>('admin_client_notice', { p_client: clientId }));
}

export async function warnClient(clientId: string, reason: string): Promise<ClientNotice> {
  const text = checked(reason);
  if (getMode() !== 'demo') return toNotice(await call<ClientNotice | null>('admin_warn_client', { p_client: clientId, p_reason: text }));
  demo.set(clientId, { warnedAt: new Date().toISOString(), reason: text });
  return loadNotice(clientId);
}

export async function blockClient(clientId: string, reason: string): Promise<ClientFlags> {
  const text = checked(reason);
  if (getMode() === 'demo') {
    demo.set(clientId, { warnedAt: demo.get(clientId)?.warnedAt ?? null, reason: text });
    return saveClientFlags({ clientId, blocked: true });
  }
  await call('admin_block_client', { p_client: clientId, p_reason: text });
  return loadClientFlags(clientId);
}
