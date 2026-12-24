import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { AppState, KeyboardAvoidingView } from 'react-native';
import 'react-native-reanimated';
import { startAutoUpdates } from '@/src/app-updates';
import { initBackend } from '@/src/backend';
import { setNavBarStyle } from '@/src/nav-bar';
import { listenForNotificationTaps } from '@/src/notifications';
import { bootstrap } from '@/src/session';
import { sweepSharedFiles } from '@/src/shared-files';
import { barStyle } from '@/src/status-bar';
import { C } from '@/src/theme';


// Ekran „Coś poszło nie tak” po polsku; zgłasza też awarię.
export { ErrorScreen as ErrorBoundary } from '@/src/error-screen';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  anchor: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({});
  // Ekrany dopiero po wyborze trybu (baza / podgląd / przykład). Ekran otwarty prosto ze startu (powiadomienie, link) pytał
  // o tryb za wcześnie i wczytywał dane przykładowe z opcjami właściciela.
  const [modeReady, setModeReady] = useState(false);
  useEffect(() => { initBackend().finally(() => setModeReady(true)); }, []);

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  // Połączenie z bazą (albo podgląd / dane przykładowe) i pierwsze wczytanie danych.
  useEffect(() => { bootstrap(); }, []);
  // Dotknięcie powiadomienia otwiera właściwy ekran (tylko aplikacja na telefonie).
  useEffect(() => listenForNotificationTaps(), []);
  // Nowe wersje aplikacji przychodzą same (src/app-updates.ts; tylko aplikacja na telefonie).
  useEffect(() => startAutoUpdates(), []);
  // Wysłane kiedyś bony PDF i lista klientów nie zostają w telefonie.
  useEffect(() => { sweepSharedFiles(); }, []);

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded && modeReady) {
      SplashScreen.hideAsync();
    }
  }, [loaded, modeReady]);

  if (!loaded || !modeReady) {
    return null;
  }

  return <RootLayoutNav />;
}

// Nagłówki ekranów i pasek stanu w kolorach wybranej palety (src/theme.ts; jasne palety — ciemne napisy).
const navTheme = {
  ...(C.dark ? DarkTheme : DefaultTheme), dark: C.dark,
  colors: { ...(C.dark ? DarkTheme : DefaultTheme).colors, primary: C.accent, background: C.bg, card: C.bar, text: C.text, border: C.line, notification: C.danger },
};

// Osobno, żeby zmiana ekranu odświeżała tylko ikonki, a nie cały układ.
function AppStatusBar() {
  const style = barStyle(useSegments(), C.dark);
  // Po powrocie do aplikacji (np. z logowania Google) okno bywa nowe i nie pamięta koloru dolnych przycisków.
  useEffect(() => {
    setNavBarStyle(style);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') setNavBarStyle(style); });
    return () => sub.remove();
  }, [style]);
  return <StatusBar style={style} />;
}

function RootLayoutNav() {
  return (
    <ThemeProvider value={navTheme}>
      <AppStatusBar />
      {/* Android: ekran jest od krawędzi do krawędzi i sam się nie zmniejsza — bez tego klawiatura zasłaniała pola na dole */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: C.bg }}>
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
      </KeyboardAvoidingView>
    </ThemeProvider>
  );
}
