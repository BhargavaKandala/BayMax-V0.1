import { useState } from 'react';
import { Redirect, router } from 'expo-router';
import { Page, Chip, Row, Button, Notice } from '@/ui';
import { useApp, destination } from '@/state';
const items = [
  'bp',
  'diabetes',
  'heart',
  'thyroid',
  'cholesterol',
  'arthritis',
  'asthma',
  'kidney',
  'surgery',
  'other',
] as const;
export default function Conditions() {
  const { t, draft, user, step, setup, setStep } = useApp();
  const [selected, pick] = useState<string[]>([]),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  if (user) return <Redirect href={destination(user, step)} />;
  if (!draft.role) return <Redirect href="/onboarding/step1-profile" />;
  async function save(values: string[]) {
    if (busy) return;
    wait(true);
    try {
      setStep(3);
      await setup({ ...draft, health_conditions: values });
    } catch {
      setStep(2);
      fail(t('onlineRequired'));
    } finally {
      wait(false);
    }
  }
  return (
    <Page
      step={2}
      title={t('conditions')}
      sub={t('conditionsHint')}
      back={() => {
        setStep(1);
        router.replace('/onboarding/step1-profile');
      }}
    >
      <Row wrap>
        {items.map((k) => (
          <Chip
            key={k}
            title={t(k)}
            selected={selected.includes(k)}
            onPress={() => pick((old) => (old.includes(k) ? old.filter((x) => x !== k) : [...old, k]))}
          />
        ))}
      </Row>
      <Notice text={error} />
      <Button loading={busy} title={t('continue')} onPress={() => save(selected)} />
      <Button kind="outline" disabled={busy} title={t('skip')} onPress={() => save([])} />
    </Page>
  );
}
