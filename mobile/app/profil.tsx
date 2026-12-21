// „Mój profil” — masażysta sam opisuje siebie (migracja 0024): imię, krótki opis, „o mnie”, kolor, zdjęcia.
// Właściciel otwiera ten sam ekran z ?id= i może poprawić każdy profil.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, ModeBadge } from '@/src/admin-ui';
import { bookingLink, shareText } from '@/src/booking-link';
import { saveTherapistProfile, useCatalog, type ProfileBg } from '@/src/catalog';
import { canUpload, mediaUrl, pickAndUploadProviderImage, removeMedia } from '@/src/media';
import { Avatar, profileColors } from '@/src/profile-ui';
import { useSession } from '@/src/session';
import { SWATCHES } from '@/src/theme-ui';
import { notify } from '@/src/ui';

const COLORS = ['#9A5F24', ...SWATCHES];
const BACKGROUNDS: [ProfileBg, string][] = [['app', 'Jak w aplikacji'], ['light', 'Jasne'], ['dark', 'Ciemne'], ['color', 'W moim kolorze']];

export default function ProfileEditScreen() {
  const s = useSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const targetId = s.isOwner && id ? id : s.me?.therapistId ?? (s.isOwner ? id : undefined);
  const t = cat.therapists.find((x) => x.id === targetId);
  const [form, setForm] = useState<{ name: string; bio: string; about: string; color: string; bg: ProfileBg }>({ name: '', bio: '', about: '', color: '#9A5F24', bg: 'app' });
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { if (t) setForm({ name: t.name, bio: t.bio ?? '', about: t.about ?? '', color: t.color, bg: t.profileBg ?? 'app' }); }, [t?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = <Stack.Screen options={{ title: s.isOwner && id ? `Profil: ${t?.name ?? ''}` : 'Mój profil', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  if (!t) {
    return (
      <View style={[as.screen, as.content]}>{header}
        <Card><Text style={as.body}>{s.ready ? 'To konto nie jest kontem masażysty. Właściciel wpisuje e-mail albo telefon Twojego konta w Panel → Masażyści → „Konto do logowania”.' : 'Wczytuję…'}</Text></Card>
      </View>
    );
  }

  const changed = form.name !== t.name || form.bio !== (t.bio ?? '') || form.about !== (t.about ?? '') || form.color.toUpperCase() !== t.color.toUpperCase() || form.bg !== (t.profileBg ?? 'app');
  const save = async () => {
    setBusy('save');
    try {
      await saveTherapistProfile({ id: t.id, name: form.name, bio: form.bio, about: form.about, color: form.color, bg: form.bg });
      notify('Zapisano', 'Klienci widzą już nowy profil.');
    } catch (e) { notify('Nie udało się zapisać', (e as Error).message); } finally { setBusy(null); }
  };
  const image = async (kind: 'photo' | 'cover') => {
    setBusy(kind);
    try {
      const path = await pickAndUploadProviderImage(t.id, kind);
      if (!path) return;
      const old = kind === 'photo' ? t.photo : t.cover;
      await saveTherapistProfile(kind === 'photo' ? { id: t.id, photoPath: path } : { id: t.id, coverPath: path });
      removeMedia(old);
    } catch (e) { notify('Zdjęcie', (e as Error).message); } finally { setBusy(null); }
  };
  const dropImage = async (kind: 'photo' | 'cover') => {
    const old = kind === 'photo' ? t.photo : t.cover;
    try {
      await saveTherapistProfile(kind === 'photo' ? { id: t.id, photoPath: null } : { id: t.id, coverPath: null });
      removeMedia(old);
    } catch (e) { notify('Nie udało się', (e as Error).message); }
  };
  const cover = mediaUrl(t.cover);
  // link „u Ani” (edycja na maxa, M7): z zapisanego imienia, więc po zmianie imienia zmieni się po „Zapisz profil”
  const link = bookingLink({ id: t.id, name: t.name });
  const shareLink = () => Share.share({ message: shareText({ id: t.id, name: t.name }), title: 'Link do rezerwacji' })
    .catch(() => notify('Twój link do rezerwacji', `${link}\n\nSkopiuj go i wklej tam, gdzie chcesz.`));
  const openLink = () => Linking.openURL(link).catch(() => notify('Nie udało się otworzyć strony', link));

  return (
    <View style={as.screen}>
      {header}
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>{s.isOwner && id ? `Profil: ${t.name}` : 'Mój profil'}</Text>
        <Text style={as.hint}>Tak przedstawiasz się klientom. Opisz siebie i swoje masaże — klient wybiera człowieka, nie tylko godzinę.</Text>

        <Card>
          <View style={{ height: 110, borderRadius: 14, overflow: 'hidden', backgroundColor: form.color }}>
            {cover ? <Image source={{ uri: cover }} resizeMode="cover" style={{ width: '100%', height: '100%' }} /> : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar t={{ ...t, color: form.color, name: form.name }} size={72} />
            <View style={{ flex: 1, gap: 6 }}>
              <Btn label={busy === 'photo' ? 'Wysyłam…' : t.photo ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'} kind="secondary" disabled={!!busy} onPress={() => image('photo')} />
              <Btn label={busy === 'cover' ? 'Wysyłam…' : t.cover ? 'Zmień zdjęcie w tle' : 'Dodaj zdjęcie w tle'} kind="secondary" disabled={!!busy} onPress={() => image('cover')} />
            </View>
          </View>
          {t.photo || t.cover ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {t.photo ? <Btn label="Usuń zdjęcie" kind="secondary" style={{ flex: 1 }} onPress={() => dropImage('photo')} /> : null}
              {t.cover ? <Btn label="Usuń tło" kind="secondary" style={{ flex: 1 }} onPress={() => dropImage('cover')} /> : null}
            </View>
          ) : null}
          {!canUpload() ? <Text style={as.hint}>Zdjęcia dodasz w aplikacji na telefonie, po zalogowaniu (tu, w podglądzie, wysyłanie plików nie działa).</Text> : null}
        </Card>

        <Card>
          <Field label="Imię" value={form.name} max={40} onChangeText={(v) => setForm({ ...form, name: v })} />
          <Field label="Krótko o mnie" hint="Jedno zdanie pod imieniem" value={form.bio} max={200}
            onChangeText={(v) => setForm({ ...form, bio: v })} />
          <Field label="O mnie" hint="Kim jesteś i jak pracujesz" value={form.about} max={2000} multiline
            onChangeText={(v) => setForm({ ...form, about: v })} />
        </Card>

        <Card>
          <Text style={as.h2}>Mój kolor</Text>
          <Text style={as.hint}>Twój wyróżnik: tło profilu, przycisk „Zarezerwuj” i oznaczenie w kalendarzu.</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {COLORS.map((c) => (
              <Pressable key={c} accessibilityRole="radio" accessibilityState={{ selected: form.color.toUpperCase() === c }} accessibilityLabel={`Kolor ${c}`}
                onPress={() => setForm({ ...form, color: c })}
                style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c, borderWidth: form.color.toUpperCase() === c ? 4 : 0, borderColor: A.text }} />
            ))}
          </View>
        </Card>

        <Card>
          <Text style={as.h2}>Tło mojego profilu</Text>
          <Text style={as.hint}>Tak klienci zobaczą całą Twoją stronę. Napisy same dobierają się do tła.</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {BACKGROUNDS.map(([bg, label]) => {
              const p = profileColors({ color: form.color, profileBg: bg });
              const on = form.bg === bg;
              return (
                <Pressable key={bg} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={`Tło: ${label}`} onPress={() => setForm({ ...form, bg })}
                  style={{ flexGrow: 1, flexBasis: 130, borderRadius: 14, borderWidth: on ? 3 : 1, borderColor: on ? A.text : A.line, backgroundColor: p.bg, padding: 10, gap: 6 }}>
                  <View style={{ backgroundColor: p.surface, borderRadius: 8, borderWidth: 1, borderColor: p.line, padding: 8, gap: 2 }}>
                    <Text style={{ color: p.text, fontWeight: '800' }}>{form.name || 'Imię'}</Text>
                    <Text style={{ color: p.accent, fontSize: 12, fontWeight: '700' }}>60 min · 180 zł</Text>
                  </View>
                  <Text style={{ color: p.text, fontSize: 13, fontWeight: '700' }}>{on ? '✓ ' : ''}{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        <Btn label={busy === 'save' ? 'Zapisuję…' : changed ? 'Zapisz profil' : 'Zapisane'} disabled={!changed || !!busy} onPress={save} />
        <Btn label="Zobacz, jak widzą mnie klienci" kind="secondary" onPress={() => router.push({ pathname: '/masazysta', params: { id: t.id } })} />

        <Card>
          <Text style={as.h2}>{s.isOwner && id ? `Link do rezerwacji u: ${t.name}` : 'Mój link do rezerwacji'}</Text>
          <Text style={as.hint}>
            Wklej na Instagram albo Facebook, wyślij klientowi. Kto ma aplikację, trafi od razu na Twoją kartę w Masażu;
            kto nie ma, zobaczy stronę z przyciskiem „Pobierz aplikację”.
          </Text>
          <Text selectable accessibilityLabel={`Link: ${link}`} style={{ color: A.accent, fontSize: 14, fontWeight: '700', lineHeight: 20 }}>{link}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn label="Udostępnij link" style={{ flex: 1 }} onPress={shareLink} />
            <Btn label="Otwórz stronę" kind="secondary" style={{ flex: 1 }} onPress={openLink} />
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}
