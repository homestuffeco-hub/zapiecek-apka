// „Moje masaże i ceny”: masażysta dodaje własne masaże (0058), a przy wspólnych wybiera, które robi, w jakim czasie i za ile (0025),
// pisze własny opis i dodaje własny czas. Puste pole ceny = cena Zapiecka. Właściciel otwiera z ?id=.
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, AdminSwitch, as, Btn, Card, Field, ModeBadge, Row } from '@/src/admin-ui';
import { BY_PHONE_HINT, usesDevice } from '@/src/booking-terms';
import { badgeLabel, formatPrice, isBookable, offersVariant, ownServices, setTherapistPrice, setTherapistService, therapistDoes, useCatalog, type Service, type Therapist, type Variant } from '@/src/catalog';
import { moneyFromText } from '@/src/number-text';
import { useSession } from '@/src/session';
import { MinutesInput } from '@/src/time-input';
import { confirmAsk, notify } from '@/src/ui';

type Run = (p: Promise<unknown>) => Promise<boolean>;

export default function PriceListScreen() {
  const s = useSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const targetId = s.isOwner && id ? id : s.me?.therapistId ?? (s.isOwner ? id : undefined);
  const t = cat.therapists.find((x) => x.id === targetId);
  const who = s.isOwner && id ? targetId : undefined; // masażysta zapisuje „swój” (baza sama wie, kto to)
  const [own, setOwn] = useState<Service[] | null>(null);
  const load = useCallback(async () => {
    if (!targetId) return;
    try { setOwn(await ownServices.list(who)); } catch (e) { setOwn([]); notify('Nie udało się wczytać masaży', (e as Error).message); }
  }, [targetId, who]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const title = s.isOwner && id ? `Cennik: ${t?.name ?? ''}` : 'Moje masaże i ceny';
  const header = <Stack.Screen options={{ title, headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!t) return <View style={[as.screen, as.content]}>{header}<Card><Text style={as.body}>{s.ready ? 'To konto nie jest kontem masażysty.' : 'Wczytuję…'}</Text></Card></View>;
  const shared = cat.services.filter((x) => isBookable(x) && !x.providerId);
  const run: Run = async (p) => { try { await p; return true; } catch (e) { notify('Nie udało się zapisać', (e as Error).message); return false; } };
  const act = async (sid: string, a: 'show' | 'hide' | 'restore' | 'up' | 'down') => { if (await run(ownServices.action(who, sid, a))) await load(); };
  const open = (sid: string) => router.push({ pathname: '/moj-masaz', params: { id: sid, ...(who ? { t: who } : {}) } });
  const canEdit = s.isOwner || t.selfManage !== false;
  const live = (own ?? []).filter((x) => !x.archived), archived = (own ?? []).filter((x) => x.archived);

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>{title}</Text>

        <Text style={as.h2}>{who ? `Własne masaże: ${t.name}` : 'Moje własne masaże'}</Text>
        <Text style={as.hint}>{canEdit ? 'Sam wymyślasz nazwę, opis, czas i cenę. Klienci zarezerwują je tylko u tej osoby.' : 'Dodawanie i zmiana masaży jest teraz wyłączona — napisz do właściciela Zapiecka.'}</Text>
        {!own ? <Text style={as.hint}>Wczytuję…</Text> : null}
        {live.map((x, i) => (
          <Card key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Edytuj ${x.name}`} disabled={!canEdit} onPress={() => open(x.id)} style={{ flex: 1, gap: 3 }}>
              <Text style={[as.body, { fontWeight: '700' }, x.visible === false && { color: A.muted }]}>{x.name}{x.badge ? ` · ${badgeLabel(x.badge)}` : ''}</Text>
              <Text style={as.hint}>{x.variants.map((v) => `${v.minutes} min ${formatPrice(v.price)}`).join(' · ')}{x.visible === false ? ' · ukryty' : ''}</Text>
              {canEdit ? <Text style={[as.hint, { color: A.accent, fontWeight: '700' }]}>Edytuj ›</Text> : null}
            </Pressable>
            {canEdit ? (
              <>
                {live.length > 1 ? (
                  <View>
                    <Pressable disabled={i === 0} accessibilityLabel={`${x.name}: wyżej`} onPress={() => act(x.id, 'up')} hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: i === 0 ? A.line : A.muted }}>▲</Text></Pressable>
                    <Pressable disabled={i === live.length - 1} accessibilityLabel={`${x.name}: niżej`} onPress={() => act(x.id, 'down')} hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: i === live.length - 1 ? A.line : A.muted }}>▼</Text></Pressable>
                  </View>
                ) : null}
                <AdminSwitch value={x.visible !== false} label={`${x.name} widoczny dla klientów`} onChange={(v) => act(x.id, v ? 'show' : 'hide')} />
              </>
            ) : null}
          </Card>
        ))}
        {canEdit ? <Btn label="+ Dodaj swój masaż" onPress={() => open('new')} /> : null}
        <Btn label="Przerwy między masażami ›" kind="secondary" onPress={() => router.push({ pathname: '/przerwy', params: who ? { id: who } : {} })} />
        <Btn label="Ceny wg dnia ›" kind="link" onPress={() => router.push({ pathname: '/ceny-dni', params: who ? { id: who } : {} })} />
        {archived.length ? (
          <Card>
            <Text style={as.body}>Archiwum</Text>
            {archived.map((x) => (
              <Row key={x.id} right={canEdit ? <Btn label="Przywróć" kind="link" onPress={() => act(x.id, 'restore')} /> : null}><Text style={as.hint}>{x.name}</Text></Row>
            ))}
          </Card>
        ) : null}

        <Text style={[as.h2, { marginTop: 8 }]}>Masaże Zapiecka</Text>
        <Text style={as.hint}>Zaznacz te, które robisz, i wpisz swoją cenę. Puste pole = cena Zapiecka. Zmiana nie rusza wizyt, które klienci już zarezerwowali.</Text>
        {shared.map((sv) => {
          const on = therapistDoes(t, sv.id);
          return (
            <Card key={sv.id}>
              <Row right={<AdminSwitch value={on} label={`Robię: ${sv.name}`} onChange={(v) => run(setTherapistService(who, sv.id, v))} />}>
                <Text style={as.h2}>{sv.name}</Text>
              </Row>
              {on ? sv.variants.filter((v) => !v.providerId).map((v) => <VariantRow key={v.id} t={t} v={v} who={who} run={run} />) : null}
              {on && canEdit ? (
                <>
                  {sv.variants.filter((v) => v.providerId === t.id).map((v) => <OwnVariantRow key={v.id} sv={sv} v={v} who={who} run={run} />)}
                  <SharedExtras sv={sv} t={t} who={who} run={run} />
                </>
              ) : null}
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}

const toPrice = moneyFromText;
const badMinutes = (m: number) => m < 5 || m > 480;
const badPrice = (p: number | null) => p != null && (!Number.isFinite(p) || p < 0 || p > 5000);

function VariantRow({ t, v, who, run }: { t: Therapist; v: Variant; who?: string; run: Run }) {
  const offered = offersVariant(t, v);
  const own = t.prices?.[v.id]?.price;
  const [text, setText] = useState(own != null ? String(own) : '');
  const save = () => {
    const price = toPrice(text);
    if (badPrice(price)) { notify('Cena', 'Wpisz cenę od 0 do 5000 zł.'); return; }
    if ((price ?? null) === (own ?? null)) return;
    run(setTherapistPrice(who, v.id, true, price));
  };
  return (
    <View style={{ borderTopWidth: 1, borderColor: A.line, paddingTop: 8, gap: 6 }}>
      <Row right={<AdminSwitch value={offered} label={`${v.minutes} min — robię`} onChange={(x) => run(setTherapistPrice(who, v.id, x, x ? (own ?? null) : null))} />}>
        <Text style={as.body}>{v.label ? `${v.label} · ` : ''}{v.minutes} min</Text>
      </Row>
      {offered ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TextInput value={text} onChangeText={setText} onBlur={save} onSubmitEditing={save} keyboardType="decimal-pad"
            placeholder={`cena Zapiecka: ${formatPrice(v.price)}`} placeholderTextColor="#A99A8C" accessibilityLabel={`Moja cena: ${v.minutes} min`}
            style={[as.input, { flex: 1 }]} />
          <Text style={as.body}>zł</Text>
        </View>
      ) : <Text style={as.hint}>Klienci nie zobaczą u Ciebie tego czasu.</Text>}
    </View>
  );
}

// Czas dodany przez masażystę do wspólnego masażu — tylko u niego
function OwnVariantRow({ sv, v, who, run }: { sv: Service; v: Variant; who?: string; run: Run }) {
  const [text, setText] = useState(v.price == null ? '' : String(v.price));
  const [minutes, setMinutes] = useState(v.minutes);
  const changed = minutes !== v.minutes || toPrice(text) !== v.price;
  const save = async () => {
    const price = toPrice(text);
    if (price == null || badPrice(price)) { notify('Cena', 'Wpisz cenę od 0 do 5000 zł.'); return; }
    if (badMinutes(minutes)) { notify('Czas', 'Wpisz czas od 5 do 480 minut.'); return; }
    if (await run(ownServices.saveVariant(who, { serviceId: sv.id, variantId: v.id, minutes, price }))) notify('Zapisano', 'Umówione wizyty zostają bez zmian.');
  };
  return (
    <View style={{ borderTopWidth: 1, borderColor: A.line, paddingTop: 8, gap: 6 }}>
      <Row right={<Btn label="Usuń" kind="link" onPress={() => confirmAsk('Usunąć ten czas?', `${sv.name}, ${v.minutes} min. Umówione wizyty zostają.`, 'Usuń', () => run(ownServices.removeVariant(who, sv.id, v.id)))} />}>
        <Text style={as.body}>Mój czas</Text>
      </Row>
      <MinutesInput value={minutes} label="Mój czas" inputStyle={as.input} textStyle={as.body} onChange={setMinutes} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TextInput value={text} onChangeText={setText} onBlur={() => { if (changed && minutes === v.minutes) save(); }} keyboardType="decimal-pad" accessibilityLabel={`Cena mojego czasu: ${v.minutes} min`} style={[as.input, { flex: 1 }]} />
        <Text style={as.body}>zł</Text>
      </View>
      {changed ? <Btn label="Zapisz czas i cenę" kind="secondary" onPress={save} /> : null}
    </View>
  );
}

// „Mój opis” i „Dodaj swój czas” przy wspólnym masażu — zwinięte, żeby lista została krótka
function SharedExtras({ sv, t, who, run }: { sv: Service; t: Therapist; who?: string; run: Run }) {
  const mine = t.texts?.[sv.id];
  const [open, setOpen] = useState<'text' | 'time' | null>(null);
  const [short, setShort] = useState(mine?.short ?? '');
  const [desc, setDesc] = useState(mine?.description ?? '');
  const [minutes, setMinutes] = useState(75);
  const [price, setPrice] = useState('');
  const saveText = async () => { if (await run(ownServices.saveText(who, { serviceId: sv.id, short, description: desc }))) { setOpen(null); notify('Zapisano', short.trim() || desc.trim() ? 'Klienci zobaczą Twój opis, gdy wybiorą Ciebie.' : 'Wrócił opis Zapiecka.'); } };
  const addTime = async () => {
    const p = toPrice(price);
    if (badMinutes(minutes)) return notify('Czas', 'Wpisz czas od 5 do 480 minut.');
    if (p == null || badPrice(p)) return notify('Cena', 'Wpisz cenę od 0 do 5000 zł.');
    if (await run(ownServices.saveVariant(who, { serviceId: sv.id, minutes, price: p }))) { setPrice(''); setOpen(null); }
  };
  return (
    <View style={{ borderTopWidth: 1, borderColor: A.line, paddingTop: 4, gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        <Btn kind="link" label={mine ? 'Zmień mój opis' : 'Napisz swój opis'} onPress={() => setOpen(open === 'text' ? null : 'text')} />
        <Btn kind="link" label="+ Dodaj swój czas" onPress={() => setOpen(open === 'time' ? null : 'time')} />
      </View>
      {open === 'text' ? (
        <>
          <Field label="Krótki opis" hint="Puste pola = opis Zapiecka" max={120} value={short} onChangeText={setShort} placeholder={sv.short} />
          <Field label="Pełny opis" max={4000} value={desc} onChangeText={setDesc} multiline placeholder={sv.description} />
          {usesDevice(`${short} ${desc}`) ? <Text style={as.hint}>{BY_PHONE_HINT} Także u innych osób, które go robią.</Text> : null}
          <Btn label="Zapisz opis" onPress={saveText} />
        </>
      ) : null}
      {open === 'time' ? (
        <>
          <Text style={as.body}>Ile trwa</Text>
          <MinutesInput value={minutes} label="Mój czas" inputStyle={as.input} textStyle={as.body} onChange={setMinutes} />
          <Field label="Cena (zł)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" max={7} placeholder="np. 190" />
          <Btn label="Dodaj czas" onPress={addTime} />
        </>
      ) : null}
    </View>
  );
}
