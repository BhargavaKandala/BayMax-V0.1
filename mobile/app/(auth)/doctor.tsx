import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { Redirect, useFocusEffect } from 'expo-router';
import { useApp } from '@/state';
import { Button, Card, Label, Notice, Page } from '@/ui';
import { api, get } from '@/services/apiClient';
import { Registration, stamp } from '@/Vitals';
import { DoctorDashboard } from '@/DoctorDashboard';
import type { Report } from '@/doctorStats';
import { C } from '@/theme/tokens';

import { CheckTimes, DoctorApplication, Review } from '@/DoctorApplication';
import { ApplicationHistory } from '@/ApplicationHistory';
import { ConsultationButton } from '@/Consultations';
import { RenewalButton } from '@/Renewals';
import { Appointments } from '@/Appointments';

type Grant = { id: string; full_name: string; expires_at: string };
type Invite = { code: string; expires_at: string };

export default function Doctor() {
  const { t, logout, mode } = useApp();
  const [grants, list] = useState<Grant[]>([]);
  const [questions, count] = useState(0);
  const [active, select] = useState<Grant | null>(null);
  const [report, show] = useState<Report | null>(null);
  const [invite, issue] = useState<Invite | null>(null);
  const [review, update] = useState<Review | null>(null);
  const [error, fail] = useState(false),
    [busy, wait] = useState(false);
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
        count(0);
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
                ? await api<{ shares: Grant[]; pending_consultations?: number }>('/doctor/shares')
                : { shares: [], pending_consultations: 0 };
            if (alive && AppState.currentState === 'active') {
              update(status);
              if (status.status !== 'VERIFIED') issue(null);
              list(data.shares);
              count(data.pending_consultations ?? 0);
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
          <DoctorDashboard key={active.id} shareId={active.id} report={report} />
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
                <CheckTimes review={review} />
              </Card>
              <ConsultationButton doctor pending={questions} />
              <Appointments doctor />
              <RenewalButton doctor />
              {!!grants.length && (
                <Card tint={C.mint}>
                  <Label heavy size={20}>
                    {t('patients')} · {grants.length}
                  </Label>
                  <Label>
                    {t('expiring')} ·{' '}
                    {grants.filter((g) => Date.parse(g.expires_at) <= Date.now() + 86400000).length}
                  </Label>
                </Card>
              )}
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
                      select(g);
                    }}
                  />
                </Card>
              ))}
              <Label>{t('doctorHint')}</Label>
              <Button title={t('makeCode')} onPress={code} loading={busy} />
            </>
          ) : (
            <DoctorApplication
              key={('id' in review ? review.id : review.status) + '-' + review.provider}
              review={review}
              refresh={() => refresh((v) => v + 1)}
            />
          )}
          {review && review.status !== 'NEW' && <ApplicationHistory />}
          <Button title={t('refresh')} kind="outline" onPress={() => refresh((v) => v + 1)} />
        </>
      )}
      <Button title={t('signOut')} kind="plain" onPress={() => void logout()} />
    </Page>
  );
}
