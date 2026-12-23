// Ekrany klienta bez internetu: zamiast „Nie ma takiego bonu” albo „Wczytuję…” bez końca ekran mówi, że dane nie przyszły,
// i daje przycisk „Spróbuj ponownie”. „Nie ma” wolno napisać dopiero wtedy, gdy baza naprawdę odpowiedziała.
import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { accountMissing, retry, useSession } from './session';
import { Button, Card, st } from './ui';

const NO_NETWORK = 'Sprawdź połączenie z internetem i spróbuj ponownie.';

export type Attempt = { error: string | null; again: () => Promise<unknown> };

export function LoadFailed({ why, again }: { why?: string | null; again: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const press = async () => {
    setBusy(true);
    try { await again(); } catch { /* powód pokazuje ekran, który wczytuje dane */ } finally { setBusy(false); }
  };
  return (
    <Card>
      <Text accessibilityRole="header" style={st.h2}>Nie udało się wczytać</Text>
      <Text style={st.body}>{why || NO_NETWORK}</Text>
      <Button label={busy ? 'Wczytuję…' : 'Spróbuj ponownie'} disabled={busy} onPress={press} />
    </Card>
  );
}

/** Nie ma czego pokazać: baza odpowiedziała (`loaded`) i rzeczy nie ma, dane nie przyszły (`error`) albo jeszcze czekamy. */
export function NotHere({ loaded, gone, error, again }: { loaded: boolean; gone: string } & Attempt) {
  if (loaded) return <Text style={st.body}>{gone}</Text>;
  return error ? <LoadFailed why={error} again={again} /> : <Text style={st.muted}>Wczytuję…</Text>;
}

/** Wczytanie na żądanie: `done` = ostatnia próba się udała, `error` = powód, gdy nie. Spóźniona odpowiedź starszej próby nic nie zmienia. */
export function useAttempt(load: () => Promise<unknown>): Attempt & { done: boolean } {
  const [state, setState] = useState<{ done: boolean; error: string | null }>({ done: false, error: null });
  const last = useRef(0);
  const again = async () => {
    const n = ++last.current;
    setState((cur) => ({ ...cur, done: false }));
    const error = await load().then(() => null, (e: unknown) => (e as Error).message || NO_NETWORK);
    if (n === last.current) setState({ done: !error, error });
  };
  return { ...state, again };
}

/** To samo, ale od razu po otwarciu ekranu i po każdej zmianie `deps`; `when` = dopiero gdy jest o co pytać. */
export function useLoad(load: () => Promise<unknown>, deps: unknown[], when = true) {
  const attempt = useAttempt(load);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (when) attempt.again(); }, [...deps, when]);
  return attempt;
}

/** Dane z konta (bony, karnety, portfel, skrzynka): pytamy dopiero, gdy wiadomo, kto jest zalogowany.
 *  `lost` = zalogowany, ale konta nie udało się wczytać: wtedy ponawiamy konto, bo bez niego baza oddałaby pustą listę. */
export function useMine(load: (loggedIn: boolean) => Promise<unknown>, key?: string) {
  const s = useSession(), lost = accountMissing(s);
  const own = useLoad(() => load(!!s.me), [s.me?.id, s.mode, key], s.ready && !lost);
  return lost ? { lost, done: false, error: s.error, again: retry } : { ...own, lost };
}

/** Dane, które aplikacja sama wczytuje przy starcie (wydarzenia, promocje, artykuły, masażyści). */
export function useStartLoad(): Attempt {
  const s = useSession();
  return { error: s.ready ? s.error ?? NO_NETWORK : null, again: retry };
}
