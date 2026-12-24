// Atrapy modułów telefonu do testów trybu live (prawdziwe pliki z src/ na sztucznym kliencie Supabase, zero ruchu do sieci).
// Włącza je tests/live-client.mjs; reszta (importy .ts bez rozszerzenia, pozostałe atrapy) w tests/ts-hooks.mjs.
// Ekran .tsx też da się wczytać: elementy oddają sam tekst, a przyciski trafiają do globalThis.__BUTTONS__ (napis → onPress).
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const NOTHING = 'export {};';
const BOX = '({ children }) => children ?? null';
const STUBS = {
  'react-native': `export const Platform = { OS: "android", select: (o) => o.android ?? o.default }; export const AppState = { addEventListener: (_, f) => { globalThis.__APPSTATE__ = f; return { remove() {} }; } };
    export const Linking = {}, Alert = {}; const Box = ${BOX}; export const View = Box, Text = Box, ScrollView = Box, Pressable = Box, TextInput = () => null; export default {};`,
  'react-native-safe-area-context': `export const SafeAreaView = ${BOX};`,
  '@react-native-async-storage/async-storage': 'const s = globalThis.__STORE__; export default { getItem: async (k) => s.get(k) ?? null, setItem: async (k, v) => { s.set(k, v); }, removeItem: async (k) => { s.delete(k); } };',
  '@supabase/supabase-js': 'export const createClient = () => globalThis.__FAKE__;',
  'expo-constants': 'export default {};',
  'expo-device': 'export const isDevice = false;',
  'expo-notifications': 'export const setNotificationHandler = () => {}; export const AndroidImportance = {}; export const unregisterForNotificationsAsync = async () => {};',
  'expo-router': 'export const router = { push() {} }; export const useFocusEffect = () => {};',
  'expo-image-manipulator': 'export const ImageManipulator = {}; export const SaveFormat = {};',
  'expo-image-picker': NOTHING, 'expo-updates': NOTHING, 'expo-observe': NOTHING,
  './ui': `export const notify = (title, message) => { globalThis.__ALERTS__.push({ title, message }); }; export const confirmAsk = (title, message, yes, onYes, onNo) => { globalThis.__ASKS__.push({ title, message, onYes, onNo }); };
    export const st = {}; export const Card = ${BOX}, PrivacyLink = () => null, LegalLinks = () => null, PasswordInput = () => null; export const Button = ({ label, onPress }) => { globalThis.__BUTTONS__.set(label, onPress); return "[" + label + "]"; }; export const TextLink = Button;`,
  './login-ui': 'export const LoginScreen = () => "EKRAN LOGOWANIA", NamePrompt = () => null;',
  './crash-card': 'export const CrashReportsCard = () => null;',
  './theme': 'export const C = {}; export const isHex = () => true; export const PALETTES = [];',
  './theme-ui': 'export const choiceName = () => "";',
  './appearance': 'export const syncTheme = async () => {}; export const useAppearance = () => ({ mine: null });',
};
export async function resolve(specifier, context, next) {
  const name = specifier.replace(/^@\/src\//, './'); // skrót „@/src/…” z ekranów
  if (name in STUBS) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[name]), shortCircuit: true };
  if (name === specifier) return next(specifier, context);
  const file = (ext) => new URL(`../src/${name}${ext}`, import.meta.url);
  return next((existsSync(file('.tsx')) ? file('.tsx') : file('.ts')).href, context);
}
export async function load(url, context, next) {
  if (!url.endsWith('.tsx')) return next(url, context);
  const { outputText } = ts.transpileModule(await readFile(new URL(url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } });
  return { format: 'module', source: outputText, shortCircuit: true };
}
