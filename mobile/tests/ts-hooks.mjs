// Pozwala testom w Node importować pliki .ts bez rozszerzenia (jak robi to bundler aplikacji)
// oraz podmienia moduły dostępne tylko w telefonie na proste atrapy.
const STUBS = {
  'expo': 'export const requireOptionalNativeModule = (n) => globalThis.__NATIVE__?.[n] ?? null;',
  'react-native': 'export const Platform = { OS: "web" }; export default {};',
  '@react-native-async-storage/async-storage': 'export default { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };',
  'react-native-url-polyfill/auto': 'export {};',
  'expo-linking': 'export const createURL = (p) => "saunazapiecek://" + p; export const useURL = () => null;',
  'expo-web-browser': 'export const openBrowserAsync = async (url) => { globalThis.__OPENED__?.(url); return { type: "opened" }; }; export const openAuthSessionAsync = async () => ({ type: "cancel" }); export const maybeCompleteAuthSession = () => {};',
};
export async function resolve(specifier, context, next) {
  if (specifier in STUBS) return { url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true };
  try { return await next(specifier, context); } catch (e) {
    if (specifier.startsWith('.') && !/\.\w+$/.test(specifier)) return next(specifier + '.ts', context);
    throw e;
  }
}
