// expo-router do testów ekranów Panelu (tests/panel.mjs): „wstecz” i „zamień ekran” zapisują się w __ROUTES__,
// a useFocusEffect wczytuje dane raz po otwarciu ekranu, tak jak pierwsze wejście w telefonie.
const ROUTER = `export const Stack = { Screen: 'Header' }; export const useLocalSearchParams = () => globalThis.__PARAMS__;
  export const useFocusEffect = (f) => globalThis.__FOCUS__(f); export const usePreventRemove = () => {};
  const go = (to) => { globalThis.__ROUTES__.push(to); };
  export const router = { push: go, replace: (to) => go({ replace: to }), back: () => go('wstecz') };`;

export const resolve = (specifier, context, next) => (specifier === 'expo-router'
  ? { url: 'data:text/javascript,' + encodeURIComponent(ROUTER), shortCircuit: true } : next(specifier, context));
