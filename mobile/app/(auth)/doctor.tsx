import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { Redirect, useFocusEffect } from 'expo-router';
import { useApp } from '@/state';
import { Button, Card, Field, Label, Notice, Page } from '@/ui';
import { api, get } from '@/services/apiClient';
import { DoctorIdentity, Registration, Kind, Picker, Reading, Readings, stamp } from '@/Vitals';

type Review =
  | (DoctorIdentity & { status: 'VERIFIED' })
  | { status: 'NEW' | 'PENDING' | 'EXPIRED' | 'REVOKED' | 'REJECTED' };

type Grant = { id: string; full_name: string; expires_at: string };
type Report = {
  readings: Reading[];
  doses: { name: string; taken_at: string }[] | null;
  expires_at: string;
};
type Invite = { code: string; expires_at: string };

export default function Doctor() {
  const { t, logout, mode } = useApp();
  const [grants, list] = useState<Grant[]>([]);
  const [active, select] = useState<Grant | null>(null);
  const [report, show] = useState<Report | null>(null);
  const [invite, issue] = useState<Invite | null>(null);
  const [review, update] = useState<Review | null>(null);
  const [name, setName] = useState(''),
    [council, setCouncil] = useState(''),
    [registration, setRegistration] = useState('');
  const [error, fail] = useState(false),
    [busy, wait] = useState(false);
  const [kind, pick] = useState<Kind>('BP');
  const [version, refresh] = useState(0);
  const signedIn = mode === 'doctor' && !!get('token');
  useFocusEffect(
    useCallback(() => {
      if (!signedIn) return;
      let alive = true,
        pending = false;
      function clear() {
        update(null);
        show(null);
        list([]);
      }
      async function read() {
        if (!alive || pending || AppState.currentState !== 'active') return;
        pending = true;
        try {
          if (active) {
            const data = await api<Report>('/doctor/shares/' + active.id);
            if (alive && AppState.currentState === 'active') show(data);
          } else {
            const status = await api<Review>('/doctor/credential');
            const data =
              status.status === 'VERIFIED'
                ? await api<{ shares: Grant[] }>('/doctor/shares')
                : { shares: [] };
            if (alive && AppState.currentState === 'active') {
              update(status);
              if (status.status !== 'VERIFIED') issue(null);
              list(data.shares);
            }
          }
          if (alive) fail(false);
        } catch {
          if (alive) {
            clear();
            fail(true);
            select(null);
          }
        } finally {
          pending = false;
        }
      }
      clear();
      void read();
      const timer = setInterval(() => {
        void read();
        issue((old) => (old && Date.parse(old.expires_at) > Date.now() ? old : null));
      }, 5000);
      const listener = AppState.addEventListener('change', (state) => {
        if (state === 'active') void read();
        else clear();
      });
      return () => {
        alive = false;
        clearInterval(timer);
        listener.remove();
        clear();
      };
    }, [active, signedIn, version]),
  );
  if (!signedIn) return <Redirect href="/welcome" />;
  async function apply() {
    wait(true);
    try {
      await api('/doctor/credential', { full_name: name, council, registration });
      refresh((v) => v + 1);
      fail(false);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  async function code() {
    wait(true);
    try {
      issue(await api<Invite>('/doctor/code', {}));
      fail(false);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <Page
      title={active ? active.full_name : t('doctorView')}
      back={active ? () => select(null) : undefined}
    >
      {error && <Notice text={t('error')} />}
      {active ? (
        report ? (
          <>
            <Label>
              {t('expires')} · {stamp(report.expires_at)}
            </Label>
            <Label bold>{t('historyWindow')}</Label>
            <Picker kind={kind} pick={pick} />
            <Readings key={kind} items={report.readings} kind={kind} />
            {report.doses && (
              <>
                <Label bold>{t('doseRecords')}</Label>
                {!report.doses.length && <Label>{t('noReadings')}</Label>}
                {report.doses.map((dose, i) => (
                  <Card key={i}>
                    <Label bold>{dose.name}</Label>
                    <Label>{stamp(dose.taken_at)}</Label>
                  </Card>
                ))}
              </>
            )}
          </>
        ) : (
          <Label>{t('loading')}</Label>
        )
      ) : (
        <>
          {!review ? (
            <Label>{t('loading')}</Label>
          ) : review.status === 'VERIFIED' ? (
            <>
              <Card>
                <Registration doctor={review} />
              </Card>
              <Label>{t('doctorHint')}</Label>
              {invite && (
                <Card>
                  <Label center heavy size={32}>
                    {invite.code}
                  </Label>
                  <Label>
                    {t('expires')} · {stamp(invite.expires_at)}
                  </Label>
                </Card>
              )}
              <Button title={t('makeCode')} onPress={code} loading={busy} />
              {!grants.length && !error && <Label>{t('noShares')}</Label>}
              {grants.map((g) => (
                <Card key={g.id}>
                  <Label>
                    {t('expires')} · {stamp(g.expires_at)}
                  </Label>
                  <Button
                    title={g.full_name}
                    onPress={() => {
                      issue(null);
                      pick('BP');
                      select(g);
                    }}
                  />
                </Card>
              ))}
            </>
          ) : review.status === 'PENDING' ? (
            <Card>
              <Label bold>{t('reviewPending')}</Label>
              <Label>{t('reviewHint')}</Label>
            </Card>
          ) : (
            <>
              {review.status !== 'NEW' && <Notice text={t('reviewEnded')} />}
              <Label>{t('reviewHint')}</Label>
              <Field label={t('name')} value={name} onChangeText={setName} maxLength={120} />
              <Field label={t('council')} value={council} onChangeText={setCouncil} maxLength={100} />
              <Field
                label={t('regNumber')}
                value={registration}
                onChangeText={setRegistration}
                autoCapitalize="characters"
                maxLength={40}
              />
              <Button
                title={t('requestReview')}
                loading={busy}
                disabled={
                  name.trim().length < 2 ||
                  council.trim().length < 2 ||
                  !/^[a-zA-Z0-9][a-zA-Z0-9./-]+$/.test(registration.trim())
                }
                onPress={apply}
              />
            </>
          )}
          <Button title={t('refresh')} kind="outline" onPress={() => refresh((v) => v + 1)} />
        </>
      )}
      <Button title={t('signOut')} kind="plain" onPress={() => void logout()} />
    </Page>
  );
}
