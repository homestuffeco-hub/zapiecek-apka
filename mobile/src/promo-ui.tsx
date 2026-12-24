// Karta promocji na ekranie Start (klient) — cena pakietu, co zawiera, do kiedy, ile zostało.
import { Text } from 'react-native';
import { formatPrice } from './catalog';
import { CoverImage } from './photo-gallery';
import { lowestText, periodText, type Promotion } from './promotions';
import { C } from './theme';
import { Button, Card, st, TextLink } from './ui';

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
  const lowest = lowestText(p);
  return (
    <Card style={{ backgroundColor: C.promo, borderColor: C.promo }}>
      <CoverImage photos={p.photos} height={140} />
      <Text style={[st.label, { color: C.text }]}>PROMOCJA</Text>
      <Text style={st.h2}>{p.title}</Text>
      <Text style={[st.body, { fontWeight: '700' }]}>{promoContents(p)}{p.therapistName ? ` · u: ${p.therapistName}` : ''}</Text>
      {/* uwaga Pawła nr 29: na karcie tylko początek opisu, całość po wejściu w promocję */}
      {p.body ? <Text style={st.muted} numberOfLines={2}>{p.body.replace(/\s+/g, ' ')}</Text> : null}
      {p.body && onPress ? <TextLink label="Czytaj więcej" onPress={onPress} /> : null}
      <Text style={[st.h2, { color: C.text }]}>{promoPrice(p)}</Text>
      {p.options.length ? <Text style={st.body}>{p.options.map((o) => `${o.label}: ${formatPrice(o.price)}`).join(' · ')}</Text> : null}
      {lowest ? <Text style={st.muted}>{lowest}</Text> : null}
      {period || p.left != null ? (
        <Text style={st.muted}>{[period, p.left != null ? `zostało ${p.left}` : null].filter(Boolean).join(' · ')}</Text>
      ) : null}
      <Button label="Zarezerwuj" style={{ alignSelf: 'flex-start' }} onPress={onPress} />
    </Card>
  );
}
