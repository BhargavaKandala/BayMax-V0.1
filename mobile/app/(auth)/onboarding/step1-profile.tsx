import { useState } from 'react';
import { router, Redirect } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { Page, Button, Row, Chip, Field, Notice, Label } from '@/ui';
import { useApp, destination } from '@/state';
import { get, set } from '@/services/apiClient';
export default function Profile() {
  const { mode, t, draft, setDraft, user, step, setStep, setup } = useApp();
  const [name, setName] = useState(draft.full_name || ''),
    [age, setAge] = useState(String(draft.age || '')),
    [gender, pick] = useState(draft.gender || '');
  const [error, fail] = useState(''),
    [busy, wait] = useState(false);
  if (user) return <Redirect href={destination(user, step)} />;
  if (!get('token')) return <Redirect href="/welcome" />;
  const family = mode === 'caretaker';
  async function next() {
    if (!name.trim() || (!family && (!gender || +age < 1 || +age > 125))) return fail(t('required'));
    if (family) {
      wait(true);
      try {
        setStep(0);
        await setup({ full_name: name.trim(), role: 'CARETAKER' });
      } catch {
        fail(t('onlineRequired'));
      } finally {
        wait(false);
      }
    } else {
      setDraft({ full_name: name.trim(), age: +age, gender, role: 'ELDER' });
      setStep(2);
      router.push('/onboarding/step2-conditions');
    }
  }
  return (
    <Page
      art
      title={t('profile')}
      step={family ? undefined : 1}
      back={() => {
        set('token', '');
        setStep(0);
        router.replace('/role-select');
      }}
    >
      <Field value={name} onChangeText={setName} label={t('name')} autoComplete="name" maxLength={120} />
      {!family && (
        <>
          <Field
            value={age}
            onChangeText={(s) => setAge(s.replace(/\D/g, '').slice(0, 3))}
            label={t('age')}
            keyboardType="number-pad"
          />
          <Label bold>{t('gender')}</Label>
          <Row wrap>
            {(['female', 'male', 'other'] as const).map((k) => (
              <Chip key={k} title={t(k)} selected={gender === k} onPress={() => pick(k)} />
            ))}
          </Row>
        </>
      )}
      <Notice text={error} />
      <Button title={t('continue')} after={ArrowRight} loading={busy} onPress={next} />
    </Page>
  );
}
