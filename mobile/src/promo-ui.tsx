// Karta promocji na ekranie Start (klient) — cena pakietu, co zawiera, do kiedy, ile zostało.
import { Text } from 'react-native';
import { formatPrice } from './catalog';
import { CoverImage } from './photo-gallery';
import { periodText, type Promotion } from './promotions';
import { C } from './theme';
import { Button, Card, st } from './ui';

// „250 zł” albo „od 250 zł”, gdy promocja ma kilka cen
export const promoPrice = (p: Promotion) => (p.options.some((o) => o.price !== p.price) ? `od ${formatPrice(p.price)}` : formatPrice(p.price));
const seatsText = (p: Promotion) => (p.options.length || p.eveningSeats < 2 ? '' : ` dla ${p.eveningSeats} osób`);
export const promoContents = (p: Promotion) => [
  p.serviceName ? `${p.serviceName}${p.minutes ? ` ${p.minutes} min` : ''}` : null,
  p.eveningMode !== 'none' ? `wieczór w saunie${seatsText(p)}` : null,
  p.eventMode !== 'none' ? `bilet na wydarzenie${seatsText(p)}` : null,
].filter(Boolean).join(' + ');

export function PromoCard({ p, onPress }: { p: Promotion; onPress?: () => void }) {
  const period = periodText(p);
  return (
    <Card style={{ backgroundColor: C.promo, borderColor: C.promo }}>
      <CoverImage photos={p.photos} height={140} />
      <Text style={[st.label, { color: C.text }]}>PROMOCJA</Text>
      <Text style={st.h2}>{p.title}</Text>
      <Text style={[st.body, { fontWeight: '700' }]}>{promoContents(p)}{p.therapistName ? ` · u: ${p.therapistName}` : ''}</Text>
      {p.body ? <Text style={st.muted}>{p.body}</Text> : null}
      <Text style={[st.h2, { color: C.text }]}>{promoPrice(p)}</Text>
      {p.options.length ? <Text style={st.body}>{p.options.map((o) => `${o.label}: ${formatPrice(o.price)}`).join(' · ')}</Text> : null}
      {period || p.left != null ? (
        <Text style={st.muted}>{[period, p.left != null ? `zostało ${p.left}` : null].filter(Boolean).join(' · ')}</Text>
      ) : null}
      <Button label="Zarezerwuj" style={{ alignSelf: 'flex-start' }} onPress={onPress} />
    </Card>
  );
}
