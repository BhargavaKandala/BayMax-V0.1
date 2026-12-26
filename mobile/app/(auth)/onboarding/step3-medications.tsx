import { router, Redirect } from 'expo-router';
import { Page } from '@/ui';
import { useApp } from '@/state';
import { Medications } from '@/Medications';
export default function InitialMeds() {
  const { t, setStep, user } = useApp();
  if (!user || user.role !== 'ELDER') return <Redirect href="/" />;
  return (
    <Page step={3} title={t('medicines')}>
      <Medications
        elderId={user.id}
        next={() => {
          setStep(4);
          router.replace('/onboarding/step4-care-circle');
        }}
      />
    </Page>
  );
}
