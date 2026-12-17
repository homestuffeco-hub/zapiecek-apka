// Kalendarz miesięczny (promocje, uwaga Pawła 17.12.2026): klient wybiera dzień z wyznaczonych, właściciel zaznacza dni.
// Dni, których nie można wybrać, są wyszarzone. Kolory podaje ekran (klient — paleta C, panel — A).
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { monthWeeks } from './month-grid';

export type CalendarColors = { text: string; muted: string; accent: string; onAccent: string; soft: string };
const DOW = ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd'];
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
const MONTHS_OF = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const pad = (n: number) => String(n).padStart(2, '0');
const monthOf = (iso: string) => iso.slice(0, 7);
const addMonth = (m: string, n: number) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export function MonthCalendar({ first, last, enabled, selected, onPress, colors: c }: {
  first: string; last: string; // zakres RRRR-MM-DD (miesiące do przewijania)
  enabled: (iso: string) => boolean; selected: string[]; onPress: (iso: string) => void; colors: CalendarColors;
}) {
  const [shown, setShown] = useState<string | null>(null);
  const month = shown ?? monthOf(selected[0] && selected[0] >= first ? selected[0] : first);
  const [y, m] = month.split('-').map(Number);
  const nav = (n: -1 | 1) => {
    const to = addMonth(month, n);
    const ok = to >= monthOf(first) && to <= monthOf(last);
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={n < 0 ? 'Poprzedni miesiąc' : 'Następny miesiąc'} accessibilityState={{ disabled: !ok }} disabled={!ok}
        onPress={() => setShown(to)} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: ok ? 1 : 0.25 }}>
        <Text style={{ color: c.accent, fontSize: 26, fontWeight: '800' }}>{n < 0 ? '‹' : '›'}</Text>
      </Pressable>
    );
  };
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {nav(-1)}
        <Text style={{ color: c.text, fontSize: 16, fontWeight: '800' }}>{MONTHS[m - 1]} {y}</Text>
        {nav(1)}
      </View>
      <View style={{ flexDirection: 'row' }}>
        {DOW.map((d) => <Text key={d} style={{ flex: 1, textAlign: 'center', color: c.muted, fontSize: 12, fontWeight: '700' }}>{d}</Text>)}
      </View>
      {monthWeeks(month).map((w, i) => (
        <View key={i} style={{ flexDirection: 'row' }}>
          {w.map((iso, j) => {
            if (!iso) return <View key={j} style={{ flex: 1 }} />;
            const can = iso >= first && iso <= last && enabled(iso);
            const on = selected.includes(iso);
            const num = Number(iso.slice(8));
            return (
              <Pressable key={iso} accessibilityRole="button" accessibilityLabel={`${num} ${MONTHS_OF[m - 1]}${can ? '' : ' — niedostępny'}`}
                accessibilityState={{ selected: on, disabled: !can }} disabled={!can} onPress={() => onPress(iso)}
                style={{ flex: 1, height: 46, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : can ? c.soft : 'transparent' }}>
                  <Text style={{ fontSize: 15, fontWeight: can ? '800' : '400', color: on ? c.onAccent : can ? c.text : c.muted, opacity: can || on ? 1 : 0.5 }}>{num}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
