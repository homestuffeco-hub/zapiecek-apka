// Odwołanie wizyty klienta z Panelu (0088). Po terminie bezpłatnego odwołania pytamy, kto rezygnuje: gdy klient, bon albo wejście
// z karnetu przepada i zostaje ślad w jego karcie; gdy my, wszystko wraca.
// Termin podaje baza, ta sama, która potem decyduje: zna drugą część pakietu i wydarzenia, które sami przełożyliśmy (po zmianie nikt nie jest spóźniony).
import { type ApiError, call, getMode } from './backend';
import type { MassageRules } from './massage-rules';
import { packageCancelText, type PackageOther } from './packages';
import { chooseAsk, confirmAsk, notify } from './ui';

type Rules = Pick<MassageRules, 'cancelEnforce'>;

/** Czy termin bezpłatnego odwołania już minął. Bez terminu (wieczór w saunie, wyłączona zasada) i w bazie sprzed 0088: nie. */
async function pastCancel(bookingId: string): Promise<boolean> {
  if (getMode() === 'demo') return false;
  try {
    const until = await call<string | null>('visit_cancel_until', { p_booking: bookingId });
    return !!until && +new Date(until) < Date.now();
  } catch (e) {
    if (['PGRST202', '42883'].includes((e as ApiError).code ?? '')) return false;
    throw e;
  }
}

export const whoText = (r: Rules): string => (r.cancelEnforce
  ? 'Klient zrezygnował: bon albo wejście z karnetu przepada, a w karcie klienta zostaje „odwołana w ostatniej chwili”.\n\nMy odwołujemy: bon albo wejście wraca, a klientowi nic nie zapisujemy.'
  : 'Klient zrezygnował: w jego karcie zostaje „odwołana w ostatniej chwili”.\n\nMy odwołujemy: klientowi nic nie zapisujemy.\n\nBon i wejście z karnetu wracają w obu przypadkach.');

type Ask = { bookingId: string; title: string; message: string; yes: string; rules: Rules; hasAccount: boolean; pack?: PackageOther | null; owner?: boolean }; // owner: tylko do tekstu o pakiecie
let asking = false; // drugie dotknięcie, zanim baza poda termin, nie otwiera drugiego pytania
/** Zwykłe „Na pewno?”, a po terminie u klienta z kontem i przy pakiecie (0095) „Kto odwołuje?”. `run(true)` = zrezygnował klient. */
export async function askCancel({ bookingId, title, message, yes, rules, hasAccount, pack, owner = false }: Ask, run: (byClient: boolean) => void) {
  if (asking) return;
  asking = true;
  let late: boolean;
  try { late = hasAccount && await pastCancel(bookingId); } catch (e) { return notify('Nie udało się', (e as Error).message); } finally { asking = false; }
  if (!late && !pack) return confirmAsk(title, message, yes, () => run(false));
  chooseAsk('Kto odwołuje?', [message, pack && packageCancelText(pack, owner), late && `Termin bezpłatnego odwołania już minął.\n\n${whoText(rules)}`].filter(Boolean).join('\n\n'),
    [{ label: 'My odwołujemy', onPress: () => run(false) }, { label: 'Klient zrezygnował', onPress: () => run(true) }]);
}
