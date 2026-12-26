import { router, useLocalSearchParams } from 'expo-router';
import { Pill } from 'lucide-react-native';
import { Page, Button } from '@/ui';
import { useApp, useTick } from '@/state';
import { Timeline } from '@/Doses';
import { Medications } from '@/Medications';
import MedicineForm from '@/MedicineForm';
import { dosesForDay } from '@/db/repository';
export default function AllMeds() {
  const { t, user } = useApp();
  useTick();
  const { manage } = useLocalSearchParams<{ manage?: string }>();
  if (!user) return null;
  if (manage === 'new') {
    const home = () => router.replace('/home');
    return (
      <Page title={t('addMed')} back={home}>
        <MedicineForm elderId={user.id} onDone={home} onCancel={home} />
      </Page>
    );
  }
  return (
    <Page
      title={t(manage ? 'manage' : 'schedule')}
      back={() => (manage ? router.setParams({ manage: '' }) : router.replace('/home'))}
    >
      {manage ? (
        <Medications elderId={user.id} />
      ) : (
        <>
          <Button
            title={t('manage')}
            onPress={() => router.setParams({ manage: '1' })}
            kind="soft"
            icon={Pill}
          />
          <Timeline doses={dosesForDay(user.id)} />
        </>
      )}
    </Page>
  );
}
