// „Mój profil” — masażysta sam opisuje siebie (migracja 0024): imię, krótki opis, „o mnie”, kolor, zdjęcia.
// Właściciel otwiera ten sam ekran z ?id= i może poprawić każdy profil.
// 0074: gallery, certificates and trainings, specialties and languages are part of the form and go with „Zapisz”.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { A, as, Btn, Card, Field, Label, ModeBadge, Pill } from '@/src/admin-ui';
import { bookingLink, shareText } from '@/src/booking-link';
import { saveTherapistProfile, useCatalog, type ProfileBg, type Therapist } from '@/src/catalog';
import { canUpload, mediaUrl, pickAndUploadProviderImage, removeMedia } from '@/src/media';
import { PhotoEditor } from '@/src/photo-editor';
import { Avatar, profileColors } from '@/src/profile-ui';
import { retry, useSession } from '@/src/session';
import { addSpecialty, certificateProblem, extrasProblem, LANGUAGES, MAX_CERTIFICATES, MAX_GALLERY, MAX_SPECIALTIES, type Certificate } from '@/src/therapist-extras';
import { SWATCHES } from '@/src/theme-ui';
import { notify } from '@/src/ui';

const COLORS = ['#9A5F24', ...SWATCHES];
const BACKGROUNDS: [ProfileBg, string][] = [['app', 'Jak w aplikacji'], ['light', 'Jasne'], ['dark', 'Ciemne'], ['color', 'W moim kolorze']];

// A certificate row carries a local id: rows are keyed by it and a photo upload finds its row by it after the await,
// so removing a row above meanwhile can never shift the photo onto a different certificate (an index would).
type CertRow = Certificate & { uid: string };
const newRow = (c: Certificate = { name: '', year: null, photo: null }): CertRow => ({ ...c, uid: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` });
// what goes to the database: no local id, name trimmed
const toCertificate = (r: CertRow): Certificate => ({ name: r.name.trim(), year: r.year, photo: r.photo });
type Form = { name: string; bio: string; about: string; color: string; bg: ProfileBg; gallery: string[]; certificates: CertRow[]; specialties: string[]; languages: string[] };
const formOf = (t: Therapist): Form => ({ name: t.name, bio: t.bio ?? '', about: t.about ?? '', color: t.color, bg: t.profileBg ?? 'app',
  gallery: t.gallery ?? [], certificates: (t.certificates ?? []).map((c) => newRow(c)), specialties: t.specialties ?? [], languages: t.languages ?? [] });
// one string per list for the "changed" check (order matters, object key order does not); names compared trimmed, as the database stores them
const key = (x: unknown) => JSON.stringify(x);
const certKey = (cs: Certificate[]) => JSON.stringify(cs.map((c) => [c.name.trim(), c.year, c.photo]));
// '2021' → 2021, '' → null (the field takes digits only)
const yearFrom = (text: string) => { const d = text.replace(/\D/g, ''); return d ? Number(d) : null; };

// Rows with a TextInput live at module level: defined inside the screen they would lose the keyboard after every letter.
// busy = this row's photo is being sent; disabled = anything on the screen is in flight (upload or save).
function CertificateRow({ c, index, busy, disabled, onChange, onPhoto, onDropPhoto, onRemove }: {
  c: Certificate; index: number; busy: boolean; disabled: boolean; onChange: (c: Certificate) => void; onPhoto: () => void; onDropPhoto: () => void; onRemove: () => void;
}) {
  const url = mediaUrl(c.photo);
  // while the year field is being typed in, the year is checked only once it has 4 digits ('2' and '20' would flash the hint);
  // after leaving the field — and before saving (extrasProblem) — it is always checked
  const [typingYear, setTypingYear] = useState(false);
  const yearReady = !typingYear || c.year == null || String(c.year).length === 4;
  // the red hint appears once the row has something in it — a freshly added row should not start with a reproach
  const problem = c.name.trim() || c.year != null ? certificateProblem(yearReady ? c : { ...c, year: null }) : null;
  const which = `certyfikat ${index + 1}${c.name.trim() ? `: ${c.name.trim()}` : ''}`;
  return (
    <View style={{ gap: 10, borderTopWidth: index ? 1 : 0, borderColor: A.line, paddingTop: index ? 12 : 0 }}>
      <Field label="Nazwa" accessibilityLabel={`Nazwa, certyfikat ${index + 1}`} hint={index === 0 ? 'Np. Kurs masażu tkanek głębokich' : undefined} value={c.name} max={80}
        onChangeText={(v) => onChange({ ...c, name: v })} />
      <Field label="Rok" accessibilityLabel={`Rok, ${which}`} hint="Puste = bez roku" value={c.year == null ? '' : String(c.year)} keyboardType="number-pad" maxLength={4}
        onFocus={() => setTypingYear(true)} onBlur={() => setTypingYear(false)} onChangeText={(v) => onChange({ ...c, year: yearFrom(v) })} />
      {problem ? <Text style={[as.hint, { color: A.danger, fontWeight: '700' }]}>{problem}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {url ? <Image source={{ uri: url }} accessibilityLabel={`Zdjęcie: ${which}`} accessibilityIgnoresInvertColors style={{ width: 56, height: 72, borderRadius: 8, backgroundColor: A.line }} /> : null}
        <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <Btn label={busy ? 'Wysyłam…' : url ? 'Zmień zdjęcie' : 'Dodaj zdjęcie'} kind="secondary" disabled={disabled} onPress={onPhoto} accessibilityLabel={`${url ? 'Zmień' : 'Dodaj'} zdjęcie, ${which}`} />
          {url ? <Btn label="Usuń zdjęcie" kind="link" onPress={onDropPhoto} accessibilityLabel={`Usuń zdjęcie, ${which}`} /> : null}
          {/* removing is off while anything is being sent: the photo on its way must still find this row, not an orphaned file */}
          <Btn label="Usuń certyfikat" kind="danger" disabled={disabled} onPress={onRemove} accessibilityLabel={`Usuń ${which}`} />
        </View>
      </View>
    </View>
  );
}

// Specialty as a chip; the whole chip removes it (48 pt touch area, the ✕ says what the tap does).
function SpecialtyPill({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Usuń specjalizację: ${label}`} onPress={onRemove} style={{ minHeight: 48, justifyContent: 'center' }}>
      <View style={[as.pill, { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: A.accentSoft, borderColor: A.accentSoft }]}>
        <Text style={as.pillText}>{label}</Text>
        <Text style={[as.pillText, { color: A.accent }]}>✕</Text>
      </View>
    </Pressable>
  );
}

export default function ProfileEditScreen() {
  const s = useSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cat = useCatalog();
  const targetId = s.isOwner && id ? id : s.me?.therapistId ?? (s.isOwner ? id : undefined);
  const t = cat.therapists.find((x) => x.id === targetId);
  const [retrying, setRetrying] = useState(false);
  const header = <Stack.Screen options={{ title: s.isOwner && id ? `Profil: ${t?.name ?? ''}` : 'Mój profil', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />;
  // the form is created only with the data in place, separately for every person
  if (t) return <>{header}<ProfileForm key={t.id} t={t} other={s.isOwner && !!id} /></>;
  const waiting = !s.ready || retrying;
  const failed = !waiting && !!s.error;
  return (
    <View style={[as.screen, as.content]}>{header}
      <Card>
        <Text style={as.body}>{waiting ? 'Wczytuję…' : failed ? `Nie udało się wczytać profilu. ${s.error}`
          : 'To konto nie jest kontem masażysty. Właściciel wpisuje e-mail albo telefon Twojego konta w Panel → Masażyści → „Konto do logowania”.'}</Text>
        {failed ? <Btn label="Spróbuj ponownie" onPress={() => { setRetrying(true); retry().finally(() => setRetrying(false)); }} /> : null}
      </Card>
    </View>
  );
}

// other = the owner edits somebody else's profile
function ProfileForm({ t, other }: { t: Therapist; other: boolean }) {
  const [form, setForm] = useState<Form>(() => formOf(t));
  const [busy, setBusy] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false); // gallery upload in progress — „Zapisz” waits for it
  const [draft, setDraft] = useState(''); // specialty being typed

  const changed = form.name !== t.name || form.bio !== (t.bio ?? '') || form.about !== (t.about ?? '') || form.color.toUpperCase() !== t.color.toUpperCase() || form.bg !== (t.profileBg ?? 'app')
    || key(form.gallery) !== key(t.gallery ?? []) || certKey(form.certificates) !== certKey(t.certificates ?? [])
    || key(form.specialties) !== key(t.specialties ?? []) || key(form.languages) !== key(t.languages ?? []);
  const save = async () => {
    // the same rules as the database, shown at once; the database checks again and its message wins
    const problem = extrasProblem(form);
    if (problem) return notify('Sprawdź profil', problem);
    setBusy('save');
    try {
      // the form itself is left alone after the await: anything typed meanwhile stays, and `changed` compares names trimmed
      await saveTherapistProfile({ id: t.id, name: form.name, bio: form.bio, about: form.about, color: form.color, bg: form.bg,
        gallery: form.gallery, certificates: form.certificates.map(toCertificate), specialties: form.specialties, languages: form.languages });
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
  // certificates: rows edited in the form, photo uploaded at once. A row is always found by its uid, never by index —
  // the upload finishes after an await, when rows may have been added or removed (state changed functionally).
  const patchCert = (uid: string, patch: Partial<Certificate>) => setForm((cur) => ({ ...cur, certificates: cur.certificates.map((x) => (x.uid === uid ? { ...x, ...patch } : x)) }));
  const addCert = () => setForm((cur) => (cur.certificates.length >= MAX_CERTIFICATES ? cur : { ...cur, certificates: [...cur.certificates, newRow()] }));
  const removeCert = (uid: string) => setForm((cur) => ({ ...cur, certificates: cur.certificates.filter((x) => x.uid !== uid) }));
  const certPhoto = async (uid: string) => {
    setBusy(`cert-${uid}`);
    try {
      const path = await pickAndUploadProviderImage(t.id, 'document');
      if (path) patchCert(uid, { photo: path });
    } catch (e) { notify('Zdjęcie', (e as Error).message); } finally { setBusy(null); }
  };
  const addSpec = () => {
    const r = addSpecialty(form.specialties, draft);
    if (r.problem) return notify('Specjalizacja', r.problem);
    setForm((cur) => ({ ...cur, specialties: r.list }));
    setDraft('');
  };
  const toggleLang = (code: string) => setForm((cur) => {
    const on = cur.languages.includes(code);
    return { ...cur, languages: LANGUAGES.filter((l) => (l.code === code ? !on : cur.languages.includes(l.code))).map((l) => l.code) };
  });
  const cover = mediaUrl(t.cover);
  // link „u Ani” (edycja na maxa, M7): z zapisanego imienia, więc po zmianie imienia zmieni się po „Zapisz profil”
  const link = bookingLink({ id: t.id, name: t.name });
  const shareLink = () => Share.share({ message: shareText({ id: t.id, name: t.name }), title: 'Link do rezerwacji' })
    .catch(() => notify('Twój link do rezerwacji', `${link}\n\nSkopiuj go i wklej tam, gdzie chcesz.`));
  const openLink = () => Linking.openURL(link).catch(() => notify('Nie udało się otworzyć strony', link));

  return (
    <View style={as.screen}>
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <ModeBadge />
        <Text style={as.h1}>{other ? `Profil: ${t.name}` : 'Mój profil'}</Text>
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

        <PhotoEditor photos={form.gallery} onChange={(p) => setForm((cur) => ({ ...cur, gallery: p }))} folder="" label="Galeria"
          hint={`Do ${MAX_GALLERY} zdjęć — klienci zobaczą je na Twojej karcie.`} upload={() => pickAndUploadProviderImage(t.id, 'gallery')} onBusy={setUploading} />

        <Card>
          <Label hint="Nazwa kursu albo dyplomu, rok i zdjęcie — klient zobaczy je pod opisem.">Certyfikaty i szkolenia{form.certificates.length ? ` (${form.certificates.length}/${MAX_CERTIFICATES})` : ''}</Label>
          {form.certificates.map((c, i) => (
            <CertificateRow key={c.uid} c={c} index={i} busy={busy === `cert-${c.uid}`} disabled={!!busy} onChange={(x) => patchCert(c.uid, x)} onPhoto={() => certPhoto(c.uid)}
              onDropPhoto={() => patchCert(c.uid, { photo: null })} onRemove={() => removeCert(c.uid)} />
          ))}
          {form.certificates.length < MAX_CERTIFICATES
            ? <Btn label={form.certificates.length ? '+ Dodaj kolejny certyfikat' : '+ Dodaj certyfikat'} kind="secondary" onPress={addCert} />
            : <Text style={as.hint}>To już komplet ({MAX_CERTIFICATES}). Usuń któryś, żeby dodać nowy.</Text>}
        </Card>

        <Card>
          <Label hint="Np. masaż sportowy, drenaż limfatyczny — krótko, do 40 znaków.">Specjalizacje{form.specialties.length ? ` (${form.specialties.length}/${MAX_SPECIALTIES})` : ''}</Label>
          {form.specialties.length ? (
            <View style={as.wrap}>
              {form.specialties.map((x, i) => <SpecialtyPill key={`${x}-${i}`} label={x} onRemove={() => setForm((cur) => ({ ...cur, specialties: cur.specialties.filter((_, j) => j !== i) }))} />)}
            </View>
          ) : null}
          {form.specialties.length < MAX_SPECIALTIES ? (
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Field label="Nowa specjalizacja" value={draft} max={40} onChangeText={setDraft} onSubmitEditing={addSpec} returnKeyType="done" />
              </View>
              <Btn label="Dodaj" kind="secondary" onPress={addSpec} accessibilityLabel="Dodaj specjalizację" />
            </View>
          ) : <Text style={as.hint}>To już komplet ({MAX_SPECIALTIES}). Usuń którąś, żeby dodać nową.</Text>}
        </Card>

        <Card>
          <Label hint="Klient może wybrać osobę, która mówi w jego języku.">Języki</Label>
          <View style={as.wrap}>
            {LANGUAGES.map((l) => {
              const on = form.languages.includes(l.code);
              return <Pill key={l.code} label={`${on ? '✓ ' : ''}${l.name}`} selected={on} onPress={() => toggleLang(l.code)} />;
            })}
          </View>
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

        <Btn label={busy === 'save' ? 'Zapisuję…' : uploading ? 'Wysyłam zdjęcie…' : changed ? 'Zapisz profil' : 'Zapisane'} disabled={!changed || !!busy || uploading} onPress={save} />
        <Btn label="Zobacz, jak widzą mnie klienci" kind="secondary" onPress={() => router.push({ pathname: '/masazysta', params: { id: t.id } })} />

        <Card>
          <Text style={as.h2}>{other ? `Link do rezerwacji u: ${t.name}` : 'Mój link do rezerwacji'}</Text>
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
