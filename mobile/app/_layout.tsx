import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import 'react-native-reanimated';
import { startAutoUpdates } from '@/src/app-updates';
import { listenForNotificationTaps } from '@/src/notifications';
import { bootstrap } from '@/src/session';
import { C } from '@/src/theme';


export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  anchor: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({});

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  // Połączenie z bazą (albo podgląd / dane przykładowe) i pierwsze wczytanie danych.
  useEffect(() => { bootstrap(); }, []);
  // Dotknięcie powiadomienia otwiera właściwy ekran (tylko aplikacja na telefonie).
  useEffect(() => listenForNotificationTaps(), []);
  // Nowe wersje aplikacji przychodzą same (src/app-updates.ts; tylko aplikacja na telefonie).
  useEffect(() => startAutoUpdates(), []);

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return <RootLayoutNav />;
}

// Nagłówki ekranów i pasek stanu w kolorach wybranej palety (src/theme.ts; jasne palety — ciemne napisy).
const navTheme = {
  ...(C.dark ? DarkTheme : DefaultTheme), dark: C.dark,
  colors: { ...(C.dark ? DarkTheme : DefaultTheme).colors, primary: C.accent, background: C.bg, card: C.bar, text: C.text, border: C.line, notification: C.danger },
};

function RootLayoutNav() {
  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={C.dark ? 'light' : 'dark'} />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="auth-callback" options={{ headerShown: false }} />
        <Stack.Screen name="masaz" options={{ title: 'Masaż' }} />
        <Stack.Screen name="sauna" options={{ title: 'Strefa saun' }} />
        <Stack.Screen name="zapytanie" options={{ title: 'Wynajem dla grupy' }} />
        <Stack.Screen name="powiadomienia" options={{ title: 'Powiadomienia' }} />
        <Stack.Screen name="wiadomosci" options={{ title: 'Wiadomości' }} />
        <Stack.Screen name="opinia" options={{ title: 'Oceń wizytę' }} />
        <Stack.Screen name="portfel" options={{ title: 'Mój portfel' }} />
        <Stack.Screen name="wyglad" options={{ title: 'Wygląd' }} />
      </Stack>
    </ThemeProvider>
  );
}
