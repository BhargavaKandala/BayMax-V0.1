import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { FileText, Download, CalendarPlus, Pill } from 'lucide-react-native';
import { useApp } from './state';
import { api, RequestError } from './services/apiClient';
import { type Visit, type FollowUp, suggestedDate } from './services/appointments';
import { downloadConsultation } from './services/report';
import { RenewalButton } from './Renewals';
import { PrescriptionHistory } from './PrescriptionHistory';
import { EditLine, Prescription } from './Prescription';
import { reviewDays, type MedicineLine } from './services/prescription';
import { stamp } from './Vitals';
import { Button, Card, Field, Label, Notice, Sheet } from './ui';
import { C } from './theme/tokens';
import type { Key } from './i18n';

type Entry = Pick<Visit, 'id' | 'doctor' | 'patient' | 'starts_at'> & {
  can_allow_pdf?: boolean;
  can_follow_up?: boolean;
  summary: null | {
    discussion: string;
    follow_up: string;
    shared_at: string;
    prescription: MedicineLine[];
    review_days: number | null;
    next_time: string | null;
    allow_pdf: boolean;
  };
};

export function VisitSummaries({
  doctor,
  book,
  back,
  close,
  changed,
}: {
  doctor: boolean;
  book: (v: FollowUp) => void;
  back: () => void;
  close: () => void;
  changed: () => void;
}) {
  const { t } = useApp();
  const base = doctor ? '/doctor/appointments' : '/appointments';
  const [items, set] = useState<Entry[]>();
  const [selected, select] = useState('');
  const [text, write] = useState('');
  const [follow, plan] = useState('');
  type Screen = 'compose' | 'line' | 'review' | 'erase' | 'allow' | 'stop' | 'download';
  const [screen, view] = useState<Screen>('compose');
  const [rows, medicines] = useState<MedicineLine[]>([]);
  const [index, choose] = useState(0);
  const [approved, approve] = useState(false);
  const [days, interval] = useState('');
  const dayCount = reviewDays(days);
  function enter(id: string, next: Screen) {
    fail(undefined);
    select(id);
    view(next);
  }
  function edit(i: number) {
    approve(false);
    choose(i);
    view('line');
  }
  const [error, fail] = useState<Key>();
  const [busy, wait] = useState(false);
  const [version, refresh] = useState(0);
  const item = items?.find((v) => v.id === selected);
  function reset() {
    select('');
    write('');
    plan('');
    view('compose');
    medicines([]);
    approve(false);
    interval('');
    fail(undefined);
  }
  useEffect(() => {
    let live = true;
    let request = 0;
    async function read() {
      if (AppState.currentState !== 'active') return;
      const id = ++request;
      try {
        const { items } = await api<{ items: Entry[] }>(base + '/summaries');
        if (!live || id !== request) return;
        set(items);
        fail((old) => (old === 'onlineRequired' ? undefined : old));
      } catch {
        if (live && id === request) {
          set(undefined);
          reset();
          fail('onlineRequired');
        }
      }
    }
    void read();
    const timer = setInterval(read, 15000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
      else {
        request++;
        reset();
        set(undefined);
      }
    });
    return () => {
      live = false;
      clearInterval(timer);
      listener.remove();
    };
  }, [version, base]);
  useEffect(() => {
    if (
      selected &&
      items &&
      (!item ||
        (doctor && item.summary && screen !== 'download') ||
        (screen === 'download' && doctor && !item?.summary?.allow_pdf))
    )
      reset();
  }, [item, items, selected, doctor, screen]);
  async function save() {
    if (busy || !item) return;
    wait(true);
    fail(undefined);
    try {
      const url = base + '/' + item.id;
      if (screen === 'download') {
        await downloadConsultation(item.id, doctor);
      } else if (screen === 'allow' || screen === 'stop') {
        await api(url + '/pdf-access', { allow: screen === 'allow' });
      } else if (screen === 'review' && doctor && dayCount !== undefined && (!rows.length || approved)) {
        await api(url + '/summary', {
          discussion: text.trim(),
          follow_up: follow.trim(),
          approve: true,
          prescription: rows,
          approve_prescription: rows.length > 0 && approved,
          review_days: dayCount,
        });
      } else if (screen === 'erase' && !doctor) await api(url + '/summary', undefined, 'DELETE');
      else return;
      reset();
      set(undefined);
      refresh((v) => v + 1);
      changed();
    } catch (e) {
      if (e instanceof RequestError && [403, 404, 409].includes(e.status)) {
        reset();
        set(undefined);
        refresh((v) => v + 1);
        fail('rxUnavailable');
      } else if (e instanceof RequestError && e.status === 422 && screen === 'download') fail('rxFont');
      else fail('error');
    } finally {
      wait(false);
    }
  }
  function identity(v: Entry) {
    return (
      <>
        <Label heavy>{v.doctor?.full_name || v.patient}</Label>
        <Label color={C.teal} bold size={17}>
          {stamp(v.starts_at)}
        </Label>
        {v.doctor && (
          <Label size={16} color={C.muted}>
            {v.doctor.council} · {v.doctor.registration}
          </Label>
        )}
      </>
    );
  }
  function note(discussion: string, steps: string) {
    return (
      <>
        <Label size={16} bold color={C.teal}>
          {t('visitDiscussion')}
        </Label>
        <Label>{discussion}</Label>
        {!!steps && (
          <>
            <Label size={16} bold color={C.teal}>
              {t('visitSteps')}
            </Label>
            <Label>{steps}</Label>
          </>
        )}
      </>
    );
  }
  return (
    <Sheet
      key={item ? screen : 'list'}
      title={t(screen === 'line' ? 'rxTitle' : screen === 'download' ? 'downloadPdf' : 'visitNotes')}
      onClose={() => {
        if (!busy) close();
      }}
    >
      {error && <Notice text={t(error)} />}
      {!item ? (
        <>
          <Label size={17} color={C.muted}>
            {t(doctor ? 'visitNoteDoctor' : 'visitNoteElder')}
          </Label>
          {!doctor && <PrescriptionHistory />}
          <RenewalButton doctor={doctor} />
          {!items && !error && <Label>{t('loading')}</Label>}
          {items?.length === 0 && <Label>{t('visitNoNotes')}</Label>}
          {items?.map((v) => (
            <Card key={v.id}>
              {identity(v)}
              {v.summary ? (
                <>
                  {note(v.summary.discussion, v.summary.follow_up)}
                  <Prescription rows={v.summary.prescription ?? []} />
                  {!!v.summary.review_days && (
                    <Label bold>
                      {t('rxSuggested')} · {suggestedDate(v.starts_at, v.summary.review_days)}
                    </Label>
                  )}
                  {v.summary.next_time ? (
                    <Label bold color={C.teal}>
                      {t('rxFollow')} · {stamp(v.summary.next_time)}
                    </Label>
                  ) : (
                    !doctor &&
                    v.can_follow_up && (
                      <Button
                        icon={CalendarPlus}
                        title={t('rxBook')}
                        onPress={() =>
                          book({
                            id: v.id,
                            doctor: v.doctor,
                            starts_at: v.starts_at,
                            days: v.summary!.review_days,
                          })
                        }
                      />
                    )
                  )}
                  {(!doctor || v.summary.allow_pdf) && (
                    <Button
                      icon={Download}
                      title={t('downloadPdf')}
                      kind="outline"
                      onPress={() => enter(v.id, 'download')}
                    />
                  )}
                  {!doctor && (v.can_allow_pdf || v.summary.allow_pdf) && (
                    <Button
                      kind="outline"
                      title={t(v.summary.allow_pdf ? 'rxStop' : 'rxAllow')}
                      onPress={() => enter(v.id, v.summary?.allow_pdf ? 'stop' : 'allow')}
                    />
                  )}
                  <Label size={16} color={C.muted}>
                    {t('visitShared')} · {stamp(v.summary.shared_at)}
                  </Label>
                  {!doctor && (
                    <Button
                      title={t('visitRemoveNote')}
                      kind="plain"
                      onPress={() => {
                        enter(v.id, 'erase');
                      }}
                    />
                  )}
                </>
              ) : (
                <Button icon={FileText} title={t('visitWrite')} onPress={() => enter(v.id, 'compose')} />
              )}
            </Card>
          ))}
          <Button title={t('refresh')} kind="outline" onPress={() => refresh((v) => v + 1)} />
        </>
      ) : (
        <>
          <Card tint={C.soft}>
            {identity(item)}
            {screen === 'review' && note(text.trim(), follow.trim())}
            {screen === 'review' && !!dayCount && (
              <Label bold>
                {t('rxSuggested')} · {suggestedDate(item.starts_at, dayCount)}
              </Label>
            )}
          </Card>
          {screen === 'line' ? (
            <EditLine
              rows={rows}
              index={index}
              save={(row) => {
                const next = [...rows];
                next[index] = row;
                medicines(next);
                view('compose');
              }}
            />
          ) : screen === 'review' ? (
            <>
              <Prescription rows={rows} />
              {!!rows.length && (
                <Button
                  title={t(approved ? 'rxChecked' : 'rxCheck')}
                  kind={approved ? 'outline' : 'primary'}
                  onPress={() => approve(!approved)}
                />
              )}
              <Label>{t('visitPublishNoteHint')}</Label>
              <Button
                title={t('visitPublishNote')}
                disabled={!!rows.length && !approved}
                loading={busy}
                onPress={save}
              />
            </>
          ) : screen !== 'compose' ? (
            <>
              <Label>
                {t(
                  screen === 'download'
                    ? 'rxSaveHint'
                    : screen === 'erase'
                      ? 'rxEraseHint'
                      : screen === 'allow'
                        ? 'rxAllowHint'
                        : 'pdfWarning',
                )}
              </Label>
              {screen === 'erase' && (
                <>
                  <Label bold>{t('courseKeep')}</Label>
                  <Label>{t('renewErase')}</Label>
                </>
              )}
              <Button
                title={t(
                  screen === 'download'
                    ? 'save'
                    : screen === 'erase'
                      ? 'visitErase'
                      : screen === 'allow'
                        ? 'approveShare'
                        : 'stopPdf',
                )}
                kind={screen === 'erase' ? 'danger' : 'primary'}
                loading={busy}
                onPress={save}
              />
            </>
          ) : (
            <>
              <Field
                multiline
                label={t('visitDiscussion')}
                value={text}
                onChangeText={write}
                maxLength={1600}
              />
              <Field
                multiline
                label={t('visitSteps')}
                value={follow}
                onChangeText={plan}
                maxLength={800}
              />
              <Field
                label={t('rxDays')}
                keyboardType="number-pad"
                maxLength={2}
                value={days}
                onChangeText={interval}
              />
              {dayCount === undefined && <Notice text={t('rxRange')} />}
              <Prescription
                rows={rows}
                edit={edit}
                remove={(i) => {
                  medicines(rows.filter((_, n) => n !== i));
                  approve(false);
                }}
              />
              {rows.length < 8 && (
                <Button
                  icon={Pill}
                  kind="outline"
                  title={t('rxAdd')}
                  onPress={() => edit(rows.length)}
                />
              )}
              <Button
                title={t('visitPreviewNote')}
                disabled={!text.trim() || dayCount === undefined}
                onPress={() => {
                  approve(false);
                  view('review');
                }}
              />
            </>
          )}
        </>
      )}
      <Button
        kind="plain"
        title={t('back')}
        disabled={busy}
        onPress={() => {
          if (!item) back();
          else if (screen === 'review' || screen === 'line') view('compose');
          else reset();
        }}
      />
    </Sheet>
  );
}
