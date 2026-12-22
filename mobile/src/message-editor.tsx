// Card for editing one automatic message (0076): title, body, fields to insert, live preview, back to the default text.
// Used by the owner (admin/teksty-automatow) and by therapists (moje-wiadomosci).
import { Pressable, Text, View } from 'react-native';
import { A, AdminSwitch, as, Btn, Card, Field, Label, Row } from './admin-ui';
import { fillText, insertTag, textLength } from './automation-texts';

export type MessageEditorProps = {
  label: string; hint?: string;
  title: string; body: string; defaults: { title: string; body: string };
  fields: { tag: string; label: string; sample: string }[];
  maxTitle: number; maxBody: number;
  enabled?: boolean | null; onToggle?: (v: boolean) => void; switchHint?: string; offNote?: string;
  onChange: (next: { title: string; body: string }) => void;
  previewVars: Record<string, string>;
};

export function MessageEditor({ label, hint, title, body, defaults, fields, maxTitle, maxBody, enabled, onToggle, switchHint, offNote = 'Wyłączona. Klienci nie dostają tej wiadomości.', onChange, previewVars }: MessageEditorProps) {
  const hints = [hint, switchHint].filter(Boolean).join(' · ') || undefined;
  const head = <Label hint={hints}>{label}</Label>;
  const changed = title !== defaults.title || body !== defaults.body;
  // an empty field means the default text, so the preview shows what the client will really get
  const shown = (text: string, def: string) => fillText(text.trim() || def, previewVars);
  return (
    <Card>
      {typeof enabled === 'boolean' && onToggle
        ? <Row right={<AdminSwitch value={enabled} label={label} onChange={onToggle} />}>{head}</Row> : head}
      {enabled === false ? <Text style={[as.hint, { color: A.danger }]}>{offNote}</Text> : null}
      <Field label="Tytuł" accessibilityLabel={`${label}: tytuł`} value={title} max={maxTitle} count={textLength(title)}placeholder={defaults.title} placeholderTextColor={A.muted}
        onChangeText={(v) => onChange({ title: v, body })} />
      <Field label="Treść" accessibilityLabel={`${label}: treść`} value={body} max={maxBody} count={textLength(body)}multiline placeholder={defaults.body} placeholderTextColor={A.muted}
        onChangeText={(v) => onChange({ title, body: v })} />
      {fields.length ? (
        <View style={as.wrap}>
          {fields.map((f) => (
            <Pressable key={f.tag} accessibilityRole="button" accessibilityLabel={`Wstaw pole: ${f.label}`} style={{ minHeight: 48, minWidth: 48, justifyContent: 'center' }}
              onPress={() => onChange({ title, body: insertTag(body, f.tag, f.sample) })}>
              <View style={as.pill}><Text style={as.pillText}>+ {f.label}</Text></View>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={{ backgroundColor: A.bg, borderRadius: 12, padding: 12 }}>
        <Text style={as.body}>Podgląd: <Text style={{ fontWeight: '800' }}>{shown(title, defaults.title)}</Text> — {shown(body, defaults.body)}</Text>
      </View>
      {changed
        ? <Btn kind="link" label="Przywróć domyślny" accessibilityLabel={`Przywróć domyślny tekst: ${label}`} style={{ alignSelf: 'flex-start' }} onPress={() => onChange({ ...defaults })} />
        : <Text style={as.hint}>Tekst domyślny</Text>}
    </Card>
  );
}
