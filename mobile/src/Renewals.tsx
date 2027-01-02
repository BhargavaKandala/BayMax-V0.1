import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { ClipboardList, CalendarPlus } from 'lucide-react-native';
import { useApp } from './state';
import { C } from './theme/tokens';
import { Button, Card, Field, Label, Notice, Progress, Sheet } from './ui';
import { api, RequestError } from './services/apiClient';
import { syncNow } from './db/network';
import {
  currentProfile,
  listMedications,
  mergeReply,
  pendingBatch,
  type Medication,
} from './db/repository';
import { ScheduleSummary } from './ScheduleHistory';
import { stamp } from './Vitals';
import { Prescription } from './Prescription';
import { checkDraft } from './services/interactions';
import { Findings } from './Interactions';
import { reviewedVersions } from './services/prescription';
import {
  type Course,
  type Pending,
  type Decision,
  actions,
  extensionDates,
  localDay,
  renewalStates,
} from './services/renewals';
import type { Key } from './i18n';

type Page =
  | { mode: 'ask' | 'withdraw' | 'apply'; course: Course }
  | { mode: 'doctor' | 'decline' | 'approve'; request: Pending };

export function RenewalButton({ doctor = false }: { doctor?: boolean }) {
  const { user, demo, t } = useApp();
  const [open, show] = useState(false);
  if (!doctor && (demo || user?.role !== 'ELDER')) return null;
  return (
    <>
      <Button
        kind="outline"
        icon={ClipboardList}
        title={t(doctor ? 'renewInbox' : 'renewTracker')}
        onPress={() => show(true)}
      />
      {open && <Panel doctor={doctor} close={() => show(false)} />}
    </>
  );
}

function Result({ item }: { item: Decision }) {
  const { t } = useApp();
  return (
    <Card tint={item.status === 'APPROVED' ? C.mint : C.bg}>
      <Label bold color={C.teal}>
        {t(renewalStates[item.status])}
      </Label>
      <Label size={16}>
        {t('renewRequested', { n: item.days })} · {stamp(item.requested_at)}
      </Label>
      {!!item.approved_days && <Label bold>{t('renewApprovedDays', { n: item.approved_days })}</Label>}
      {!!item.through_date && !!item.starts_on && (
        <Label bold>
          {localDay(item.starts_on)} – {localDay(item.through_date)}
        </Label>
      )}
      {(item.status === 'APPROVED' || item.status === 'PENDING') && (
        <Label size={16}>
          {t('renewUntil')} · {stamp(item.expires_at)}
        </Label>
      )}
    </Card>
  );
}

function CourseCard({ course, open }: { course: Course; open: (page: Page) => void }) {
  const { t } = useApp();
  const { medicine: m, doctor, renewals } = course;
  const done = course.status === 'ENDED';
  const [expanded, expand] = useState(false);
  const options = actions(course);
  return (
    <Card>
      <Label bold color={C.teal} size={16}>
        {t(done ? 'renewEnded' : course.status === 'ACTIVE' ? 'renewActive' : 'scheduleArchived')}
      </Label>
      <Label heavy size={23}>
        {m.name}
      </Label>
      <Label size={17}>{m.dosage}</Label>
      {!!doctor && <Label bold>{doctor.full_name}</Label>}
      <Label size={17}>
        {t('courseEnd')} · {localDay(m.through_date!)}
      </Label>
      <View style={{ gap: 9 }}>
        <Label bold color={C.teal}>
          {course.due ? t('renewCounts', { taken: course.taken, due: course.due }) : t('renewNotDue')}
        </Label>
        {course.total > 0 && <Progress pct={Math.round((100 * course.taken) / course.total)} />}
        <Label size={16} color={C.muted}>
          {t('renewTotal', { n: course.total })}
        </Label>
      </View>
      {done && <Label size={16}>{t('renewEndedHint')}</Label>}
      {renewals.slice(0, expanded ? undefined : 1).map((r) => (
        <Result key={r.id} item={r} />
      ))}
      {renewals.length > 1 && (
        <Button
          kind="plain"
          title={t(expanded ? 'back' : 'renewLog')}
          onPress={() => expand(!expanded)}
        />
      )}
      {options.ask && (
        <Button
          title={t('renewAsk')}
          icon={CalendarPlus}
          onPress={() => open({ mode: 'ask', course })}
        />
      )}
      {options.apply && (
        <Button title={t('renewCheck')} onPress={() => open({ mode: 'apply', course })} />
      )}
      {options.withdraw && (
        <Button
          kind="outline"
          title={t('renewWithdraw')}
          onPress={() => open({ mode: 'withdraw', course })}
        />
      )}
      {!doctor && course.status !== 'ARCHIVED' && (
        <Label size={16} color={C.muted}>
          {t('renewUnavailable')}
        </Label>
      )}
    </Card>
  );
}

function Panel({ doctor, close }: { doctor: boolean; close: () => void }) {
  const { t, user } = useApp();
  const [data, set] = useState<(Course | Pending)[]>();
  const [page, go] = useState<Page>();
  const [days, input] = useState('');
  const [error, fail] = useState<Key>();
  const [success, show] = useState<Key>();
  const [busy, wait] = useState(false);
  const [version, refresh] = useState(0);
  const [active, review] = useState<Medication[]>([]);
  const [read, ack] = useState(false);
  const course = page && 'course' in page ? page.course : undefined;
  const request = page && 'request' in page ? page.request : undefined;
  const latest = course?.renewals[0];
  const proposed = request && extensionDates(request.prior_end, days, request.days);
  const quantity = course && extensionDates(course.medicine.through_date!, days);
  const findings = course && checkDraft(course.medicine, active);
  function open(next?: Page) {
    go(next);
    input('');
    fail(undefined);
    show(undefined);
    ack(false);
    if (next?.mode === 'apply') review(listMedications(next.course.medicine.elder_id));
  }
  useEffect(() => {
    let live = true,
      seq = 0;
    async function load() {
      if (page || AppState.currentState !== 'active') return;
      const id = ++seq;
      try {
        const res = await api<{ items: (Course | Pending)[] }>(doctor ? '/doctor/renewals' : '/courses');
        if (live && id === seq) {
          set(res.items);
          fail((old) => (old === 'onlineRequired' ? undefined : old));
        }
      } catch {
        if (live && id === seq) {
          set(undefined);
          fail('onlineRequired');
        }
      }
    }
    if (!doctor && !page) void syncNow();
    void load();
    const timer = setInterval(load, 15000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void load();
      else {
        seq++;
        set(undefined);
        open();
        review([]);
      }
    });
    return () => {
      live = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [page, doctor, version]);

  async function send() {
    if (!page || busy) return;
    wait(true);
    fail(undefined);
    try {
      if (request && (page.mode === 'approve' || page.mode === 'decline')) {
        const approve = page.mode === 'approve';
        if (approve && !proposed) return;
        await api('/doctor/renewals/' + request.id + '/decision', {
          decision: approve ? 'APPROVE' : 'DECLINE',
          days: approve ? proposed?.days : null,
          starts_on: approve ? proposed?.start : null,
          confirm: true,
        });
      } else if (
        course &&
        user &&
        currentProfile()?.id === user.id &&
        user.id === course.medicine.elder_id
      ) {
        const med = course.medicine;
        if (page.mode === 'withdraw' && latest) {
          await api('/renewals/' + latest.id, undefined, 'DELETE');
        } else if (page.mode === 'ask' && quantity) {
          if (pendingBatch(user.id).medications.length) throw new RequestError(409);
          await api('/courses/' + med.id + '/renewals', {
            version: med.client_updated_at,
            days: quantity.days,
            approve: true,
          });
        } else if (page.mode === 'apply' && latest?.through_date) {
          const reviewed = reviewedVersions(active);
          if (
            pendingBatch(user.id).medications.length ||
            JSON.stringify(reviewed) !== JSON.stringify(reviewedVersions(listMedications(user.id)))
          )
            throw new RequestError(409);
          const saved = await api<Medication>('/renewals/' + latest.id + '/apply', {
            through_date: latest.through_date,
            approve: true,
            reviewed,
          });
          mergeReply(
            user.id,
            { medications: [], dose_logs: [] },
            {
              synced_medication_ids: [],
              synced_dose_log_ids: [],
              server_updates: { medications: [saved], dose_logs: [] },
            },
          );
        } else return;
      } else return;
      open();
      set(undefined);
      show(
        page.mode === 'ask'
          ? 'reviewPending'
          : page.mode === 'approve'
            ? 'renewApproved'
            : page.mode === 'decline'
              ? 'renewDeclined'
              : page.mode === 'apply'
                ? 'renewApplied'
                : 'applicationWithdrawn',
      );
      refresh((v) => v + 1);
    } catch (e) {
      open();
      set(undefined);
      refresh((v) => v + 1);
      fail(
        e instanceof RequestError
          ? e.status === 422
            ? 'courseTimes'
            : 'renewChanged'
          : 'onlineRequired',
      );
    } finally {
      wait(false);
    }
  }
  const title = doctor ? 'renewInbox' : 'renewTracker';
  return (
    <Sheet
      key={page?.mode ?? 'list'}
      title={t(title)}
      onClose={() => {
        if (!busy) close();
      }}
    >
      {error && <Notice text={t(error)} />}
      {success && <Notice good text={t(success)} />}
      {!page ? (
        <>
          {!data && !error && <Label>{t('loading')}</Label>}
          {data?.length === 0 && <Label>{t(doctor ? 'renewNone' : 'renewEmpty')}</Label>}
          {data?.map((item) =>
            'medicine' in item ? (
              <CourseCard key={item.medicine.id} course={item} open={open} />
            ) : (
              <Card key={item.id}>
                <Label heavy>{item.patient}</Label>
                <Label bold color={C.teal}>
                  {item.line.name} · {item.line.strength}
                </Label>
                <Label>{t('renewRequested', { n: item.days })}</Label>
                <Label size={16}>
                  {t('renewUntil')} · {stamp(item.expires_at)}
                </Label>
                <Button
                  title={t('renewReview')}
                  onPress={() => open({ mode: 'doctor', request: item })}
                />
              </Card>
            ),
          )}
          <Button title={t('refresh')} kind="outline" onPress={() => refresh((v) => v + 1)} />
          <Button title={t('done')} onPress={close} />
        </>
      ) : (
        <>
          {request && (
            <>
              <Label heavy>{request.patient}</Label>
              <Label bold>{t('renewRequested', { n: request.days })}</Label>
              <Label>
                {t('courseEnd')} · {localDay(request.prior_end)}
              </Label>
              {page.mode === 'doctor' ? (
                <>
                  <Prescription rows={[request.line]} />
                  <Field
                    label={t('renewDays')}
                    keyboardType="number-pad"
                    maxLength={2}
                    value={days}
                    onChangeText={input}
                  />
                  {!!days && !proposed && <Notice text={t('renewMax', { n: request.days })} />}
                  <Button
                    title={t('renewCheck')}
                    disabled={!proposed}
                    onPress={() => go({ mode: 'approve', request })}
                  />
                  <Button
                    title={t('renewDecline')}
                    kind="outline"
                    onPress={() => go({ mode: 'decline', request })}
                  />
                </>
              ) : (
                <>
                  <Card tint={C.soft}>
                    <Label bold>
                      {request.line.name} · {request.line.strength}
                    </Label>
                    <Label>
                      {request.line.dose} · {request.line.route}
                    </Label>
                    {page.mode === 'approve' && proposed && (
                      <Label bold color={C.teal}>
                        {t('renewDays')} · {proposed.days}
                        {'\n'}
                        {localDay(proposed.start)} – {localDay(proposed.end)}
                      </Label>
                    )}
                  </Card>
                  <Notice text={t('rxPilot')} />
                  <Label>{t('renewNoChange')}</Label>
                  <Button
                    kind={page.mode === 'approve' ? 'primary' : 'danger'}
                    title={t(page.mode === 'approve' ? 'renewApprove' : 'renewReject')}
                    loading={busy}
                    onPress={send}
                  />
                </>
              )}
            </>
          )}
          {course && (
            <>
              <Card tint={C.soft}>
                {course.doctor && <Label heavy>{course.doctor.full_name}</Label>}
                <ScheduleSummary med={course.medicine} />
              </Card>
              {page.mode === 'ask' ? (
                <>
                  <Notice text={t('rxPilot')} />
                  <Label>{t('renewConsent')}</Label>
                  <Field
                    label={t('renewAskDays')}
                    keyboardType="number-pad"
                    maxLength={2}
                    value={days}
                    onChangeText={input}
                  />
                  {!!days && !quantity && <Notice text={t('rxRange')} />}
                  <Button title={t('renewSend')} disabled={!quantity} loading={busy} onPress={send} />
                </>
              ) : (
                latest && (
                  <>
                    <Result item={latest} />
                    {page.mode === 'withdraw' ? (
                      <Button
                        title={t('confirmWithdrawal')}
                        kind="danger"
                        loading={busy}
                        onPress={send}
                      />
                    ) : (
                      <>
                        <Notice text={t('rxPilot')} />
                        {!!findings && <Findings result={findings} />}
                        {!!findings?.warnings.length && !read && (
                          <Button title={t('ddiRead')} onPress={() => ack(true)} />
                        )}
                        <Label>{t('renewReminderConsent')}</Label>
                        <Button
                          title={t('renewApply')}
                          disabled={!!findings?.warnings.length && !read}
                          loading={busy}
                          onPress={send}
                        />
                      </>
                    )}
                  </>
                )
              )}
            </>
          )}
          <Button
            kind="plain"
            title={t('back')}
            disabled={busy}
            onPress={() =>
              request && page.mode !== 'doctor' ? go({ mode: 'doctor', request }) : open()
            }
          />
        </>
      )}
    </Sheet>
  );
}
