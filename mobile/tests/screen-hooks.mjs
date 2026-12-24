// Prawdziwe ekrany .tsx w testach: elementy telefonu są tu samymi nazwami, więc tests/screen.mjs widzi ich właściwości.
// Działa przed live-hooks.mjs; to, czego tu nie ma (Supabase, pamięć telefonu, moduły Expo), zostaje z tamtych atrap.
import { existsSync } from 'node:fs';

const VIEWS = ['View', 'Text', 'ScrollView', 'Pressable', 'TextInput', 'Image', 'SafeAreaView', 'RefreshControl'];
const STUBS = {
  'react-native': `${VIEWS.map((v) => `export const ${v} = '${v}';`).join(' ')}
    export const Platform = { OS: 'android', select: (o) => o.android ?? o.default }; export const AppState = { addEventListener: () => ({ remove() {} }) };
    export const Alert = { alert: (title, message, buttons, options) => { globalThis.__ALERTS__.push({ title, message, buttons, options }); } };
    export const StyleSheet = { create: (x) => x }; export const useWindowDimensions = () => ({ width: 390, height: 800, fontScale: 1 });
    export const Linking = { openURL: async (url) => { globalThis.__ROUTES__.push(url); } }, Share = {}; export default {};`,
  'react-native-safe-area-context': `export const SafeAreaView = 'SafeAreaView'; export const useSafeAreaInsets = () => ({ top: 0, bottom: 0, left: 0, right: 0 });`,
  'expo-router': `export const Stack = { Screen: 'Header' }; export const useLocalSearchParams = () => globalThis.__PARAMS__; export const useFocusEffect = () => {}; export const usePreventRemove = () => {};
    export const router = { push: (to) => { globalThis.__ROUTES__.push(to); } };`,
};
// druk i udostępnianie bonu (src/voucher-ui.tsx): w testach ekranów nic nie robią
Object.assign(STUBS, { 'expo-asset': 'export const Asset = {};', 'expo-print': 'export default {};', 'expo-sharing': 'export default {};' });
const KEEP = ['./login-ui', './appearance']; // atrapy z live-hooks.mjs wystarczą

export async function resolve(specifier, context, next) {
  if (specifier in STUBS) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
  const name = specifier.replace(/^@\/src\//, './');
  if (/^\.\/[\w-]+$/.test(name) && !KEEP.includes(name) && (name !== specifier || context.parentURL?.includes('/mobile/src/'))) {
    for (const ext of ['.tsx', '.ts']) {
      const url = new URL(`../src/${name}${ext}`, import.meta.url);
      if (existsSync(url)) return next(url.href, context);
    }
  }
  return next(specifier, context);
}
