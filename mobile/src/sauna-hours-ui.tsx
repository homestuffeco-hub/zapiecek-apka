// Pola „od – do” wpisywane ręcznie (Panel → Godziny pracy sauny), wspólne dla tygodnia i jednego dnia.
import { Text, View } from 'react-native';
import { as } from './admin-ui';
import type { Hours } from './sauna';
import { TimeInput } from './time-input';

export function HoursFields({ name, value, onChange }: { name: string; value: Hours; onChange: (v: Hours) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <Text style={as.body}>od</Text>
      <TimeInput label={`${name}: od`} value={value[0]} onChange={(v) => onChange([v, value[1]])} inputStyle={as.input} />
      <Text style={as.body}>do</Text>
      <TimeInput label={`${name}: do`} value={value[1]} onChange={(v) => onChange([value[0], v])} inputStyle={as.input} />
    </View>
  );
}
