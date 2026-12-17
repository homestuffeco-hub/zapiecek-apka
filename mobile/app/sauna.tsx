// Pojedynczych wejść na wieczór nie sprzedajemy (Paweł, 17.12.2026) — miejsca na saunę to bilety na wydarzenia.
// Trasa zostaje: prowadzą do niej starsze powiadomienia, wpisy i własne panele na Start.
import { Redirect } from 'expo-router';

export default function SaunaScreen() {
  return <Redirect href="/wydarzenia" />;
}
