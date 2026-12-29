import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { Redirect, useFocusEffect } from 'expo-router';
import { useApp } from '@/state';
import { Button, Card, Label, Notice, Page } from '@/ui';
import { api, get } from '@/services/apiClient';
import { Kind, Picker, Reading, Readings, stamp } from '@/Vitals';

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
            const data = await api<{ shares: Grant[] }>('/doctor/shares');
            if (alive && AppState.currentState === 'active') list(data.shares);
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
          <Button title={t('refresh')} kind="outline" onPress={() => refresh((v) => v + 1)} />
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
      )}
      <Button title={t('signOut')} kind="plain" onPress={() => void logout()} />
    </Page>
  );
}
