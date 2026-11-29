// Lista zadań właściciela (to-do) — w bazie, ta sama na każdym urządzeniu.
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { A, as, Btn, Pill } from './admin-ui';
import { deleteTask, reloadTasks, saveTask, setTaskDone, useOwner, type Task } from './owner';
import { useSession } from './session';
import { dayLabel, dayOf, isoDate } from './slots';
import { confirmAsk, notify } from './ui';

const plusDays = (n: number) => { const t = new Date(); return isoDate(new Date(t.getFullYear(), t.getMonth(), t.getDate() + n)); };
function dueLabel(t: Task): { text: string; late: boolean } | null {
  if (!t.dueDate) return null;
  const today = plusDays(0);
  if (t.dueDate === today) return { text: 'dziś', late: false };
  if (t.dueDate === plusDays(1)) return { text: 'jutro', late: false };
  if (t.dueDate < today) {
    const days = Math.round((+dayOf(today).date - +dayOf(t.dueDate).date) / 86_400_000);
    return { text: `zaległe ${days} ${days === 1 ? 'dzień' : 'dni'}`, late: true };
  }
  return { text: dayLabel(dayOf(t.dueDate)), late: false };
}

export function TasksCard() {
  const { tasks, tasksLoaded } = useOwner();
  const session = useSession();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState<'none' | 'today' | 'tomorrow'>('none');
  const [important, setImportant] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { reloadTasks().catch(() => {}); }, [session.mode, session.me?.id]);

  const add = async () => {
    if (!title.trim()) return notify('Wpisz, co trzeba zrobić');
    setSaving(true);
    try {
      await saveTask({ title, dueDate: due === 'today' ? plusDays(0) : due === 'tomorrow' ? plusDays(1) : null, important });
      setTitle(''); setDue('none'); setImportant(false);
    } catch (e) {
      notify('Nie udało się dodać', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const toggle = (t: Task) => setTaskDone(t.id, !t.done).catch((e) => notify('Nie udało się', (e as Error).message));
  const remove = (t: Task) => confirmAsk('Usunąć zadanie?', t.title, 'Usuń', () => {
    deleteTask(t.id).catch((e) => notify('Nie udało się usunąć', (e as Error).message));
  });
  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done).slice(0, 5);

  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 14, padding: 12, gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <TextInput value={title} onChangeText={setTitle} placeholder="Nowe zadanie…" placeholderTextColor="#A99A8C"
          accessibilityLabel="Nowe zadanie" onSubmitEditing={add} returnKeyType="done" style={[as.input, { flex: 1 }]} maxLength={200} />
        <Btn label={saving ? '…' : 'Dodaj'} onPress={add} disabled={saving} style={{ minHeight: 48 }} />
      </View>
      {title.trim() ? (
        <View style={as.wrap}>
          <Pill label="Bez terminu" selected={due === 'none'} onPress={() => setDue('none')} />
          <Pill label="Na dziś" selected={due === 'today'} onPress={() => setDue('today')} />
          <Pill label="Na jutro" selected={due === 'tomorrow'} onPress={() => setDue('tomorrow')} />
          <Pill label="Ważne" selected={important} onPress={() => setImportant(!important)} />
        </View>
      ) : null}
      {!tasksLoaded ? <Text style={as.hint}>Wczytuję…</Text> : null}
      {tasksLoaded && !open.length ? <Text style={as.hint}>Wszystko zrobione. 👌</Text> : null}
      {[...open, ...done].map((t) => {
        const dl = dueLabel(t);
        return (
          <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: t.done }} accessibilityLabel={t.title} onPress={() => toggle(t)} hitSlop={6}
              style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: A.accent, backgroundColor: t.done ? A.accent : 'transparent' }} />
            <Pressable onPress={() => toggle(t)} style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontSize: 14, color: t.done ? '#8A7B6E' : A.text, textDecorationLine: t.done ? 'line-through' : 'none', fontWeight: t.important && !t.done ? '700' : '400' }}>
                {t.important && !t.done ? '❗ ' : ''}{t.title}
              </Text>
              {dl && !t.done ? <Text style={{ fontSize: 12, color: dl.late ? A.danger : A.muted, fontWeight: dl.late ? '700' : '400' }}>{dl.text}</Text> : null}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Usuń zadanie ${t.title}`} onPress={() => remove(t)} hitSlop={8}>
              <Text style={{ color: A.muted, fontSize: 20, paddingHorizontal: 4 }}>×</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}
