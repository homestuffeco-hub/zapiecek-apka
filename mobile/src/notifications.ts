// Powiadomienia na telefonie (tylko aplikacja na iPhone/Android, nie strona ani podgląd):
// zgoda na powiadomienia, zgłoszenie adresu telefonu do bazy (Expo push token), otwarcie właściwego ekranu po dotknięciu.
// Wymaga projektu EAS (extra.eas.projectId w app.json) — powstaje przy pierwszym buildzie aplikacji.
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import { call, getMode } from './backend';
import { messageRoute } from './push';

const native = Platform.OS === 'ios' || Platform.OS === 'android';
let lastToken: string | null = null;
const TOKEN_KEY = 'zapiecek.push.v1'; // adres zgłoszony do bazy; przeżywa zamknięcie aplikacji

if (native) {
  // Powiadomienie przy otwartej aplikacji też pokazujemy (baner + lista).
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unavailable';

export async function pushPermission(): Promise<PushPermission> {
  if (!native || !Device.isDevice) return 'unavailable';
  const { status } = await Notifications.getPermissionsAsync();
  return status as PushPermission;
}

// Po zalogowaniu: zgoda (jeśli jeszcze nie było pytania) → adres telefonu → baza. Zwraca adres albo null.
export async function registerForPush(ask = true): Promise<string | null> {
  if (!native || getMode() !== 'live' || !Device.isDevice) return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Zapiecek', importance: Notifications.AndroidImportance.HIGH, lightColor: '#D9A05B', vibrationPattern: [0, 200, 120, 200],
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return null;
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return null; // aplikacja bez projektu EAS (np. Expo Go bez konfiguracji) — bez powiadomień
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await call('register_push_token', { p_token: token, p_platform: Platform.OS });
  lastToken = token;
  await AsyncStorage.setItem(TOKEN_KEY, token).catch(() => {});
  return token;
}

// Przed wylogowaniem: ten telefon przestaje dostawać wiadomości tego konta.
export async function unregisterPush() {
  if (!native) return;
  const token = lastToken ?? await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
  lastToken = null;
  if (!token) return;
  try {
    await call('unregister_push_token', { p_token: token });
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch { await dropStalePush(); } // np. bez internetu
}

// Nikt nie jest zalogowany, a baza może jeszcze znać ten telefon (wylogowanie bez internetu): telefon rezygnuje z adresu,
// więc wiadomości poprzedniej osoby nie dojdą. Gdy i to się nie uda, spróbujemy przy następnym uruchomieniu.
export async function dropStalePush() {
  if (!native) return;
  try {
    if (!(await AsyncStorage.getItem(TOKEN_KEY))) return;
    await Notifications.unregisterForNotificationsAsync();
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch { /* następnym razem */ }
}

// Dotknięcie powiadomienia → właściwy ekran (i wiadomość oznaczona jako przeczytana).
function open(data: Record<string, unknown> | undefined) {
  if (!data) return;
  const route = typeof data.route === 'string' ? data.route : '/';
  const id = data.messageId != null ? Number(data.messageId) : null;
  if (id) call('mark_inbox_read', { p_id: id }).catch(() => {});
  if (route === '/artykul' && typeof data.routeId === 'string') router.push({ pathname: '/artykul', params: { id: data.routeId } });
  else if (route && route !== '/') router.push(messageRoute(route) as '/sauna');
  else router.push('/wiadomosci');
}

// To samo dotknięcie potrafi przyjść dwa razy (zdarzenie + „ostatnie powiadomienie” przy starcie aplikacji z powiadomienia),
// a „ostatnie powiadomienie” pamiętane jest do końca życia procesu — bez czyszczenia ekran otwierał się dwa razy
// albo aplikacja wracała do starego powiadomienia. Każde dotknięcie obsługujemy raz i czyścimy po obsłużeniu.
const handled = new Set<string>();
const responseKey = (r: Notifications.NotificationResponse) => `${r.notification.request.identifier}:${r.actionIdentifier}`;
function handleTap(r: Notifications.NotificationResponse | null | undefined) {
  if (!r) return;
  const key = responseKey(r);
  if (handled.has(key)) return;
  handled.add(key);
  try { Notifications.clearLastNotificationResponse(); } catch { Notifications.clearLastNotificationResponseAsync?.().catch(() => {}); }
  open(r.notification.request.content.data);
}

export function listenForNotificationTaps(): () => void {
  if (!native) return () => {};
  const sub = Notifications.addNotificationResponseReceivedListener(handleTap);
  try {
    handleTap(Notifications.getLastNotificationResponse());
  } catch {
    Notifications.getLastNotificationResponseAsync().then(handleTap).catch(() => {});
  }
  return () => sub.remove();
}
