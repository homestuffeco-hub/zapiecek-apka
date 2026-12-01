import { Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { A, act, as, Btn, Card, OwnerGate } from '@/src/admin-ui';
import { catalog, useCatalog } from '@/src/catalog';
import { confirmAsk, notify } from '@/src/ui';

export default function AdminCategoriesScreen() {
  return <OwnerGate title="Kategorie"><AdminCategories /></OwnerGate>;
}

function AdminCategories() {
  const cat = useCatalog();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const list = [...cat.categories].sort((a, b) => a.sort - b.sort);
  const count = (id: string) => cat.services.filter((s) => s.categoryId === id && !s.archived).length;

  const add = async () => {
    const err = await catalog.addCategory(name);
    if (err) return notify(err);
    setName('');
  };
  const rename = async (id: string) => {
    const e = await catalog.renameCategory(id, draft);
    if (e) notify(e); else setEditing(null);
  };

  return (
    <View style={as.screen}>
      <Stack.Screen options={{ title: 'Kategorie', headerStyle: { backgroundColor: A.bg }, headerTintColor: A.text }} />
      <ScrollView contentContainerStyle={as.content} keyboardShouldPersistTaps="handled">
        <Text style={as.hint}>Kategorie grupują masaże u klienta (np. Relaks, Terapeutyczne). Kolejność tutaj = kolejność w aplikacji.</Text>
        {list.map((c, i) => (
          <Card key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
            {editing === c.id ? (
              <>
                <TextInput value={draft} onChangeText={setDraft} autoFocus style={[as.input, { flex: 1 }]} accessibilityLabel="Nazwa kategorii"
                  onSubmitEditing={() => rename(c.id)} />
                <Btn label="OK" onPress={() => rename(c.id)} style={{ minHeight: 44 }} />
              </>
            ) : (
              <>
                <Pressable style={{ flex: 1 }} onPress={() => { setEditing(c.id); setDraft(c.name); }} accessibilityLabel={`Zmień nazwę ${c.name}`}>
                  <Text style={[as.body, { fontWeight: '700' }]}>{c.name}</Text>
                  <Text style={as.hint}>{count(c.id)} masaży · dotknij, by zmienić nazwę</Text>
                </Pressable>
                <View>
                  <Pressable disabled={i === 0} onPress={() => act(catalog.moveCategory(c.id, -1))} accessibilityLabel="Wyżej" hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: i === 0 ? A.line : A.muted }}>▲</Text></Pressable>
                  <Pressable disabled={i === list.length - 1} onPress={() => act(catalog.moveCategory(c.id, 1))} accessibilityLabel="Niżej" hitSlop={4} style={as.arrow}><Text style={{ fontSize: 18, color: i === list.length - 1 ? A.line : A.muted }}>▼</Text></Pressable>
                </View>
                <Pressable accessibilityLabel={`Usuń kategorię ${c.name}`} hitSlop={8}
                  onPress={() => confirmAsk('Usunąć kategorię?', `Masaże z „${c.name}” nie znikną — trafią do „Bez kategorii”.`, 'Usuń', () => act(catalog.removeCategory(c.id)))}>
                  <Text style={{ color: A.danger, fontSize: 22, paddingHorizontal: 4 }}>×</Text>
                </Pressable>
              </>
            )}
          </Card>
        ))}
        <Card>
          <TextInput value={name} onChangeText={setName} placeholder="Nowa kategoria, np. Masaże dla par" placeholderTextColor="#A99A8C"
            style={as.input} onSubmitEditing={add} accessibilityLabel="Nazwa nowej kategorii" />
          <Btn label="+ Dodaj kategorię" onPress={add} />
        </Card>
      </ScrollView>
    </View>
  );
}
