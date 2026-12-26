import { useState } from 'react';
import { Redirect, router } from 'expo-router';
import { Check } from 'lucide-react-native';
import { AlarmPrompt, Invite, profileFields } from '@/Circle';
import { useApp } from '@/state';
import { Page, Label, Field, Button, Notice } from '@/ui';
export default function Circle() {
  const { user, t, mode, setStep, setup } = useApp();
  const [contact, update] = useState(user?.emergency_contact?.slice(-10) || '');
  const [error, fail] = useState(''),
    [busy, wait] = useState(false);
  if (!user || user.role !== 'ELDER') return <Redirect href="/" />;
  const handover = mode === 'assisted' && !!user.emergency_contact;
  async function finish() {
    if (!user) return;
    if (user.emergency_contact) {
      setStep(0);
      router.replace('/home');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(contact) || user.phone_number === '+91' + contact)
      return fail(t('invalidPhone'));
    wait(true);
    fail('');
    try {
      await setup({ ...profileFields(user), emergency_contact: '+91' + contact });
    } catch {
      fail(t('onlineRequired'));
    } finally {
      wait(false);
    }
  }
  return (
    <Page
      title={t(handover ? 'handover' : 'circle')}
      step={4}
      back={
        user.emergency_contact
          ? undefined
          : () => {
              setStep(3);
              router.replace('/onboarding/step3-medications');
            }
      }
    >
      {!user.emergency_contact ? (
        <Field
          label={t('contact') + '  (+91)'}
          keyboardType="phone-pad"
          maxLength={10}
          value={contact}
          onChangeText={(x) => update(x.replace(/\D/g, ''))}
        />
      ) : (
        <>
          {handover && <Label>{t('handoverHint')}</Label>}
          <Invite />
          <AlarmPrompt />
        </>
      )}
      <Notice text={error} />
      <Button
        title={t(user.emergency_contact ? 'finish' : 'continue')}
        icon={Check}
        loading={busy}
        onPress={finish}
      />
    </Page>
  );
}
