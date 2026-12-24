// „Historia zmian ›” under one booking, voucher, pass or rental (0094). Only the owner reads the history, so nobody else sees the button.
import { router } from 'expo-router';
import { Btn } from './admin-ui';
import type { HistoryKind } from './history';
import { useSession } from './session';

export function HistoryLink({ kind, id }: { kind: HistoryKind; id: string | undefined }) {
  const { isOwner } = useSession();
  if (!isOwner || !id) return null;
  return <Btn kind="link" label="Historia zmian ›" onPress={() => router.push({ pathname: '/admin/historia', params: { kind, id } })} style={{ alignSelf: 'flex-start' }} />;
}
