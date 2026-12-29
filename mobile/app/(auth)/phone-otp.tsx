import React, { useEffect, useRef, useState } from 'react';
import { router, Redirect } from 'expo-router';
import { ArrowRight, ShieldCheck } from 'lucide-react-native';
import { Page, Field, Notice, Button, Label, goBack } from '@/ui';
import { useApp, destination } from '@/state';
import {
  api,
  set,
  sendOtp,
  type User,
  testCode,
  RequestError,
  firebaseEnabled,
  type PhoneProof,
} from '@/services/apiClient';
import { C } from '@/theme/tokens';

export default function Phone() {
  const { t, user, step, saveUser, setStep, mode, expired } = useApp();
  const [phone, number] = useState(user?.phone_number.slice(-10) || ''),
    [pin, code] = useState(''),
    [error, fail] = useState('');
  const [sent, show] = useState(false),
    [busy, wait] = useState(false);
  const check = useRef<Awaited<ReturnType<typeof sendOtp>> | null>(null);
  const [seconds, setSeconds] = useState(0);
  const stop = useRef<(() => void) | undefined>(undefined);
  const attempt = useRef(0);
  const exchanged = useRef(false);
  function cancel() {
    attempt.current++;
    stop.current?.();
    stop.current = undefined;
    check.current = null;
    exchanged.current = false;
  }
  useEffect(() => () => cancel(), []);
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  if (user && !expired) return <Redirect href={destination(user, step)} />;
  const full = '+91' + phone;
  function feedback(e: unknown) {
    const key = (e as { code?: string })?.code;
    if (
      key === 'auth/too-many-requests' ||
      key === 'auth/quota-exceeded' ||
      (e instanceof RequestError && e.status === 429)
    )
      return t('otpLimit');
    if (key === 'auth/invalid-phone-number') return t('invalidPhone');
    if (
      key === 'auth/operation-not-allowed' ||
      key === 'auth/app-not-authorized' ||
      key === 'auth/billing-not-enabled'
    )
      return t('otpUnavailable');
    if (
      (e instanceof RequestError && [400, 401, 422].includes(e.status)) ||
      key === 'auth/session-expired' ||
      String(e).includes('verification-code')
    )
      return t('invalidCode');
    return t('onlineRequired');
  }
  async function exchange(credentials: PhoneProof, id: number) {
    if (attempt.current !== id || exchanged.current) return;
    exchanged.current = true;
    wait(true);
    fail('');
    try {
      const result = await api<{ access_token: string; user: User | null }>('/auth/verify-otp', {
        phone_number: full,
        doctor_view: mode === 'doctor',
        ...credentials,
      });
      if (attempt.current !== id) return;
      if (expired && result.user?.id !== user?.id) {
        exchanged.current = false;
        return fail(t('invalidPhone'));
      }
      stop.current?.();
      set('token', result.access_token);
      if (mode === 'doctor') {
        setStep(0);
        router.replace('/doctor');
        return;
      }
      if (result.user) {
        if (!expired) setStep(result.user.role === 'ELDER' && !result.user.emergency_contact ? 4 : 0);
        saveUser(result.user);
      } else {
        setStep(1);
        router.replace('/onboarding/step1-profile');
      }
    } catch (e) {
      if (attempt.current === id) {
        exchanged.current = false;
        fail(feedback(e));
      }
    } finally {
      if (attempt.current === id) wait(false);
    }
  }
  async function submit(resend = false) {
    if (!/^[6-9]\d{9}$/.test(phone)) return fail(t('invalidPhone'));
    if (sent && !resend && !/^\d{6}$/.test(pin)) return fail(t('invalidCode'));
    if (busy || (resend && seconds)) return;
    if (!sent || resend) cancel();
    const id = attempt.current;
    wait(true);
    fail('');
    try {
      if (!sent || resend) {
        const session = await sendOtp(full, resend);
        if (attempt.current !== id) return;
        check.current = session;
        code('');
        show(true);
        if (firebaseEnabled) setSeconds(60);
        stop.current = session.watch?.((proof) => void exchange(proof, id));
      } else if (check.current) {
        await exchange(await check.current.confirm(pin), id);
      }
    } catch (e) {
      if (attempt.current === id && !exchanged.current) {
        if (!check.current) show(false);
        fail(feedback(e));
      }
    } finally {
      if (attempt.current === id && !exchanged.current) wait(false);
    }
  }
  return (
    <Page
      art
      title={t('phoneTitle')}
      sub={sent ? t('otpSent', { phone: full }) : mode === 'assisted' ? t('assistedHint') : undefined}
      back={() => {
        cancel();
        wait(false);
        if (sent) {
          show(false);
          fail('');
        } else goBack(expired ? '/home' : '/role-select');
      }}
    >
      {sent ? (
        <Field
          label={t('otp')}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          value={pin}
          onChangeText={(s) => code(s.replace(/\D/g, '').slice(0, 6))}
          maxLength={6}
          onSubmitEditing={() => submit()}
        />
      ) : (
        <Field
          label={t('phone') + '  (+91)'}
          placeholder="00000 00000"
          keyboardType="phone-pad"
          editable={!expired}
          value={phone}
          onChangeText={(s) =>
            number(
              s
                .replace(/\D/g, '')
                .replace(/^(?:91)?(\d{10})$/, '$1')
                .slice(0, 10),
            )
          }
          onSubmitEditing={() => submit()}
        />
      )}
      {firebaseEnabled && !sent && <Label color={C.muted}>{t('phoneConsent')}</Label>}
      {sent && !!testCode && (
        <Label color={C.teal} bold>
          {t('demoCode', { code: testCode })}
        </Label>
      )}
      <Notice text={error} />
      <Button
        title={t(sent ? 'verify' : 'sendCode')}
        loading={busy}
        onPress={() => submit()}
        after={sent ? ShieldCheck : ArrowRight}
      />
      {sent && (
        <Button
          title={t('resend') + (seconds ? ' (' + seconds + ')' : '')}
          kind="plain"
          disabled={busy || seconds > 0}
          onPress={() => submit(true)}
        />
      )}
    </Page>
  );
}
