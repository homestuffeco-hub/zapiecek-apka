// Ekrany Panelu właściciela w testach: jak tests/screen.mjs, plus zalogowany właściciel, otwieranie ekranu, pisanie i dotykanie.
// Importuj ZAMIAST tests/screen.mjs.
import { register } from 'node:module';
import React from 'react';
import { alerts, all, button, close, db, idle, show, signIn, text } from './screen.mjs';
export * from './screen.mjs';
register('./panel-hooks.mjs', import.meta.url);
globalThis.__FOCUS__ = (f) => React.useEffect(f, [f]);

export const routes = globalThis.__ROUTES__;
const OWNER = { id: 'u1', email: 'u1@example.com', fullName: 'Paweł', role: 'admin', therapistId: null, methods: ['google'] };
export async function signInOwner(answers = {}) {
  Object.assign(db.answers, { app_me: OWNER, app_my_bookings: [], app_my_wallet: {}, app_catalog: { categories: [], services: [], therapists: [], rooms: [] },
    app_events: { types: [], events: [] }, app_availability: { busy: [], shifts: [], rules: { breakMin: 10, stepMin: 30, leadMin: 120, cancelHours: 3 } },
    app_voucher_shop: { offers: [], settings: {} }, app_my_vouchers: [] }, answers);
  const { bootstrap } = await import('../src/session.ts');
  signIn('u1'); await bootstrap(); await idle();
}

/** Otwiera ekran od zera; wynik = „narysuj jeszcze raz” (dwa razy, bo efekty działają po narysowaniu). */
export async function open(name, params = {}) {
  close(); alerts.length = 0; routes.length = 0; globalThis.__PARAMS__ = params;
  const Screen = (await import(`../app/${name}.tsx`)).default;
  const view = () => { show(Screen); return show(Screen); };
  view(); await idle();
  view(); await idle();
  db.calls = [];
  return view;
}
export async function press(view, label) {
  const b = button(view(), label);
  if (!b) throw new Error(`nie ma przycisku „${label}”, jest: ${all(view(), 'Pressable').map((p) => p.props.accessibilityLabel ?? text(p)).join(', ').slice(0, 400)}`);
  if (b.props.disabled || !b.props.onPress) throw new Error(`przycisk „${label}” jest wyłączony`);
  b.props.onPress(); await idle(); view();
}
const field = (view, label) => {
  const f = all(view(), 'TextInput').find((x) => x.props.accessibilityLabel === label);
  if (!f) throw new Error(`nie ma pola „${label}”`);
  return f;
};
export const valueOf = (view, label) => field(view, label).props.value;
/** Wpisuje znak po znaku, jak klawiatura telefonu: każdy znak trafia za to, co pole pokazuje w tej chwili. */
export function type(view, label, chars) {
  field(view, label).props.onFocus?.();
  field(view, label).props.onChangeText('');
  for (const c of chars) { const f = field(view, label); f.props.onChangeText(f.props.value + c); }
  view();
}
/** Kasuje cały tekst klawiszem, znak po znaku, i zostaje w polu. */
export function erase(view, label) {
  field(view, label).props.onFocus?.();
  for (let n = field(view, label).props.value.length; n > 0; n -= 1) { const f = field(view, label); f.props.onChangeText(f.props.value.slice(0, -1)); }
  view();
}
/** Ostatnie okienko i „tak” w pytaniu. */
export const asked = () => alerts.at(-1);
export async function yes(view) { asked().buttons[1].onPress(); await idle(); view?.(); }
/** Argumenty ostatniego wywołania funkcji bazy (undefined = nie było). */
export const sent = (fn) => db.calls.filter((c) => c.fn === fn).at(-1)?.args;
