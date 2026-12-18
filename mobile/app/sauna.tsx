// Pojedynczych wejść na wieczór nie sprzedajemy (Paweł, 17.12.2026) — miejsca na saunę to bilety na wydarzenia.
// Trasa zostaje: prowadzą do niej starsze powiadomienia, wpisy i własne panele na Start. Otwiera najbliższe wydarzenie.
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { nearestEventHref } from '@/src/sauna';

export default function SaunaScreen() {
  const [href] = useState(nearestEventHref);
  return <Redirect href={href} />;
}
