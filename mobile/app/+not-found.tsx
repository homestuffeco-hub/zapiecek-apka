import { Link, Stack } from 'expo-router';
import { Text, View } from 'react-native';
import { C } from '@/src/theme';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Nie znaleziono' }} />
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 12 }}>
        <Text style={{ color: C.text, fontSize: 20, fontWeight: '700' }}>Tego ekranu nie ma.</Text>
        <Link href="/" style={{ color: C.accent, fontSize: 15 }}>Wróć do startu</Link>
      </View>
    </>
  );
}
