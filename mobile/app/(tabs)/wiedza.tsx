import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { articles } from '@/src/mock';
import { Card, st } from '@/src/ui';

export default function KnowledgeScreen() {
  return (
    <SafeAreaView style={st.screen} edges={['top']}>
      <ScrollView contentContainerStyle={st.content}>
        <Text style={st.h1}>Wiedza</Text>
        <Text style={st.muted}>Jak saunować, przeciwwskazania, ceremonie i masaże</Text>
        {articles.map((a) => (
          <Card key={a.id}>
            <Text style={st.label}>{a.topic}</Text>
            <Text style={st.h2}>{a.title}</Text>
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
