// Mała „przeglądarka” do testów ekranów w trybie live: rysuje prawdziwy ekran, pamięta stan między rysowaniami i pozwala pisać i klikać.
// Importuj ZAMIAST tests/live-client.mjs (eksportuje to samo i więcej), a ekrany i moduły z src/ wczytuj przez `await import`.
import { register } from 'node:module';
import React from 'react';
export * from './live-client.mjs';
register('./screen-hooks.mjs', import.meta.url);
globalThis.__DEV__ = false; globalThis.__PARAMS__ = {}; globalThis.__ROUTES__ = [];
export const alerts = globalThis.__ALERTS__;

// Haczyki Reacta na zwykłych tablicach; stan komponentu znika, gdy zniknie z ekranu albo zmieni `key`.
let cells = new Map(), hooks, i;
const effects = [];
const cell = (make) => { if (i === hooks.length) hooks.push(make()); return hooks[i++]; };
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
const HOOKS = {
  useState(init) {
    const c = cell(() => ({ v: typeof init === 'function' ? init() : init }));
    c.set ??= (x) => { c.v = typeof x === 'function' ? x(c.v) : x; };
    return [c.v, c.set];
  },
  useMemo(f, deps) { const c = cell(() => ({})); if (!same(c.deps, deps)) Object.assign(c, { v: f(), deps }); return c.v; },
  useCallback(f, deps) { const c = cell(() => ({})); if (!same(c.deps, deps)) Object.assign(c, { v: f, deps }); return c.v; },
  useRef: (v) => cell(() => ({ current: v })),
  useEffect(f, deps) { const c = cell(() => ({})); if (!same(c.deps, deps)) { c.deps = deps; effects.push(f); } },
  useSyncExternalStore(_, get) { cell(() => ({})); return get(); },
};

function draw(x, path, next) {
  if (x == null || typeof x === 'boolean') return [];
  if (typeof x !== 'object') return [String(x)];
  if (Array.isArray(x)) return x.flatMap((y, k) => draw(y, `${path}/${y?.key ?? k}`, next));
  const { type, props } = x;
  if (typeof type === 'function') {
    const id = `${path}:${type.name}:${x.key ?? ''}`;
    hooks = cells.get(id) ?? []; i = 0; next.set(id, hooks);
    return draw(type(props), id, next);
  }
  const kids = draw(props.children, `${path}:${String(type)}:${x.key ?? ''}`, next);
  return type === React.Fragment ? kids : [{ type, props, kids }];
}
/** Rysuje ekran jeszcze raz; wynik = to, co widać (efekty działają dopiero po narysowaniu, jak w telefonie). */
export function show(Screen) {
  const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE, next = new Map();
  internals.H = HOOKS;
  try {
    const kids = draw(React.createElement(Screen), '', next);
    cells = next;
    effects.splice(0).forEach((f) => f());
    return { type: 'screen', props: {}, kids };
  } finally { internals.H = null; }
}
/** Zamyka ekran: następne `show` zaczyna od zera. */
export const close = () => { cells = new Map(); };

export const text = (n) => (typeof n === 'string' ? n : n.kids.map(text).join(''));
export const all = (n, type) => (typeof n === 'string' ? [] : [...(n.type === type ? [n] : []), ...n.kids.flatMap((k) => all(k, type))]);
export const button = (n, label) => all(n, 'Pressable').find((p) => text(p) === label || p.props.accessibilityLabel === label);
/** Napisy zaznaczonych przycisków (masaż, osoba, godzina…). */
export const chosen = (n) => all(n, 'Pressable').filter((p) => p.props.accessibilityState?.selected).map(text);
