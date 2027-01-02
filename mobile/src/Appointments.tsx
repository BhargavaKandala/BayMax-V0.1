import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';
import { CalendarDays, CalendarPlus, Video, FileText, Bell } from 'lucide-react-native';
import { useApp } from './state';
import { api, get, RequestError, videoRoomUrl } from './services/apiClient';
import { syncVisitAlarms } from './services/alarmScheduler';
import { VisitSummaries } from './VisitSummaries';
import {
  type Visit,
  type FollowUp,
  type ReminderList,
  allReminders,
  dueReviews,
  upcoming,
  availableTimes,
  suggestedDate,
  range,
  visitStart,
} from './services/appointments';
import { today } from './db/domain';
import { stamp } from './Vitals';
import { Button, Card, Field, Label, Notice, Row, Sheet } from './ui';
import { C } from './theme/tokens';
import type { Key } from './i18n';

type Calendar = { items: Visit[]; openings?: Visit[] };
const statuses = {
  OPEN: 'visitOpen',
  BOOKED: 'visitBooked',
  CANCELLED: 'visitCancelled',
  ENDED: 'visitEnded',
  UNAVAILABLE: 'visitUnavailable',
} as const;
type Panel = 'list' | 'browse' | 'publish' | 'confirm' | 'cancel' | 'launch';

function Details({ item }: { item: Visit }) {
  const { t } = useApp();
  return (
    <View style={{ gap: 5 }}>
      {item.doctor && (
        <>
          <Label bold>{item.doctor.full_name}</Label>
          <Label size={16} color={C.muted}>
            {item.doctor.council} · {item.doctor.registration}
          </Label>
        </>
      )}
      {!!item.patient && <Label bold>{item.patient}</Label>}
      <Label heavy color={C.teal}>
        {range(item)}
      </Label>
      <Label size={16}>{t('visitFee')}</Label>
    </View>
  );
}

function CalendarSheet({
  initial,
  doctor,
  close,
  notes,
  changed,
  permission,
  ask,
}: {
  doctor: boolean;
  close: () => void;
  notes: () => void;
  changed: () => void;
  permission: Awaited<ReturnType<typeof syncVisitAlarms>>;
  ask: () => void;
  initial?: FollowUp;
}) {
  const { t, lang } = useApp();
  const base = doctor ? '/doctor/appointments' : '/appointments';
  const [data, set] = useState<Calendar | null>(null);
  const [version, refresh] = useState(0);
  const [panel, show] = useState<Panel>(initial ? 'browse' : 'list');
  const [follow, link] = useState(initial);
  const [selected, choose] = useState<Visit>();
  const [moving, move] = useState<Visit>();
  const [offset, day] = useState(0);
  const [time, write] = useState('');
  const [error, fail] = useState<Key>();
  const [success, notice] = useState<Key>();
  const [busy, wait] = useState(false);
  const [launch, ready] = useState('');
  const [past, history] = useState(false);
  const date = today(offset);
  const start = visitStart(date, time);
  const list = data?.items ?? [];
  const current = list.filter((item) => item.can_cancel);
  const previous = list.filter((item) => !item.can_cancel).reverse();
  const groups = availableTimes(data?.openings ?? [], moving, Date.now(), follow);
  const titles = {
    list: 'visitTitle',
    browse: follow ? 'rxBook' : 'visitFind',
    confirm: 'visitConfirm',
    cancel: 'visitCancel',
    publish: 'visitPublish',
    launch: 'callTitle',
  } as const;
  function home() {
    link(undefined);
    move(undefined);
    choose(undefined);
    ready('');
    show('list');
    fail(undefined);
    notice(undefined);
    refresh((n) => n + 1);
  }
  useEffect(() => {
    let live = true,
      id = 0;
    async function load() {
      const turn = ++id;
      if (AppState.currentState !== 'active') {
        set(null);
        return;
      }
      try {
        const calendar = await api<Calendar>(base);
        if (live && id === turn) {
          set(calendar);
          fail(undefined);
        }
      } catch {
        if (live && id === turn) {
          set(null);
          fail('onlineRequired');
        }
      }
    }
    if (panel === 'list' || panel === 'browse') void load();
    const timer = setInterval(() => {
      if (panel === 'list' || panel === 'browse') void load();
    }, 12000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load();
      else {
        id++;
        set(null);
        choose(undefined);
        ready('');
        link(undefined);
        move(undefined);
        show('list');
      }
    });
    return () => {
      live = false;
      clearInterval(timer);
      listener.remove();
    };
  }, [version, panel, base]);

  async function action(item?: Visit) {
    if (busy) return;
    wait(true);
    fail(undefined);
    notice(undefined);
    try {
      if (item) {
        const result = await api<{ ticket: string }>(base + '/' + item.id + '/ticket', {});
        ready(videoRoomUrl(result.ticket, lang));
        choose(item);
        show('launch');
        return;
      }
      if (panel === 'publish' && start) {
        await api(base, { starts_at: start, approve: true });
        write('');
      } else if (panel === 'cancel' && selected) {
        await api(
          base + '/' + selected.id + (doctor ? '?booked=' + String(selected.status === 'BOOKED') : ''),
          undefined,
          'DELETE',
        );
      } else if (panel === 'confirm' && selected) {
        await api(base + '/' + selected.id + '/book', {
          approve: true,
          replaces: moving?.id,
          follow_up_of: follow?.id,
        });
      } else return;
      const result =
        panel === 'publish' ? 'visitOpen' : panel === 'cancel' ? 'visitCancelled' : 'visitBooked';
      set(null);
      home();
      notice(result);
      changed();
    } catch (e) {
      fail(
        e instanceof RequestError && [403, 404, 409, 422].includes(e.status) ? 'visitChanged' : 'error',
      );
    } finally {
      wait(false);
    }
  }
  async function launchRoom() {
    try {
      if (Platform.OS === 'web') window.open(launch, '_blank', 'noopener,noreferrer');
      else await Linking.openURL(launch);
      home();
    } catch {
      fail('callLost');
    }
  }
  function browse(old?: Visit) {
    move(old);
    notice(undefined);
    show('browse');
  }
  function renderVisit(item: Visit) {
    return (
      <Card key={item.id} tint={item.can_join ? C.soft : C.white}>
        <Label bold size={17} color={item.status === 'BOOKED' ? C.teal : C.muted}>
          {t(statuses[item.status])}
        </Label>
        <Details item={item} />
        {item.can_join && (
          <Button title={t('visitJoin')} icon={Video} onPress={() => action(item)} disabled={busy} />
        )}
        {!doctor && item.status === 'BOOKED' && Date.parse(item.starts_at) > Date.now() && (
          <Button title={t('visitMove')} kind="outline" onPress={() => browse(item)} />
        )}
        {item.can_cancel && (
          <Button
            title={t('visitCancel')}
            kind="plain"
            onPress={() => {
              choose(item);
              show('cancel');
              notice(undefined);
            }}
          />
        )}
      </Card>
    );
  }
  const publishedDay = date.split('-').reverse().join('/');
  return (
    <Sheet
      key={panel}
      title={t(titles[panel])}
      onClose={() => {
        if (!busy) close();
      }}
    >
      {error && <Notice text={t(error)} />}
      {success && (!data || success === 'visitCancelled') && <Notice good text={t(success)} />}
      {follow && (panel === 'browse' || panel === 'confirm') && (
        <Card tint={C.soft}>
          <Label bold>
            {t('rxOriginal')} · {follow.doctor?.full_name}
          </Label>
          <Label size={16}>{stamp(follow.starts_at)}</Label>
          {!!follow.days && (
            <Label size={17}>
              {t('rxSuggested')} · {suggestedDate(follow.starts_at, follow.days)}
            </Label>
          )}
        </Card>
      )}
      {panel === 'list' && (
        <>
          <Label size={17} color={C.muted}>
            {t('visitHint')}
          </Label>
          <Button
            icon={CalendarPlus}
            title={t(doctor ? 'visitPublish' : 'visitFind')}
            onPress={() => {
              if (doctor) {
                show('publish');
                notice(undefined);
              } else browse();
            }}
          />
          {!data && !error && <Label>{t('loading')}</Label>}
          {data && !current.length && <Label>{t('visitEmpty')}</Label>}
          {current.map(renderVisit)}
          <Button title={t('visitNotes')} icon={FileText} kind="outline" onPress={notes} />
          <Label size={16} color={C.muted}>
            {t(
              permission === 'browser'
                ? 'visitInApp'
                : permission === 'allowed'
                  ? 'visitNotify'
                  : 'visitLimited',
            )}
          </Label>
          {permission === 'blocked' && (
            <Button title={t('visitAllow')} icon={Bell} kind="outline" onPress={ask} />
          )}
          {!!previous.length && (
            <Button kind="outline" title={t('visitPast')} onPress={() => history((v) => !v)} />
          )}
          {past && previous.map(renderVisit)}
          <Button kind="outline" title={t('refresh')} onPress={() => refresh((n) => n + 1)} />
        </>
      )}
      {panel === 'publish' && (
        <>
          <Label>{t('visitPublic')}</Label>
          <Label bold color={C.teal}>
            {publishedDay} · IST
          </Label>
          <Row wrap>
            <Button
              kind="outline"
              title={t('visitPrev')}
              disabled={!offset}
              onPress={() => day((v) => v - 1)}
            />
            <Button
              kind="outline"
              title={t('visitNext')}
              disabled={offset >= 14}
              onPress={() => day((v) => v + 1)}
            />
          </Row>
          <Field
            label={t('visitTime')}
            value={time}
            placeholder="14:30"
            maxLength={5}
            keyboardType="numbers-and-punctuation"
            onChangeText={write}
          />
          {start && (
            <Card tint={C.soft}>
              <Label bold>{stamp(start)}</Label>
              <Label>{t('visitFee')}</Label>
            </Card>
          )}
          {!!time && !start && (
            <Label size={16} color={C.brown}>
              {t('visitFuture')}
            </Label>
          )}
          <Button title={t('visitOffer')} disabled={!start} loading={busy} onPress={() => action()} />
        </>
      )}
      {panel === 'browse' && (
        <>
          {moving && (
            <Label bold>
              {t('visitMove')} · {range(moving)}
            </Label>
          )}
          <Label color={C.muted} size={17}>
            {t('visitFee')}
          </Label>
          {!data && !error && <Label>{t('loading')}</Label>}
          {data && !groups.length && <Label>{t('visitNone')}</Label>}
          {groups.map((group) => {
            const doc = group[0].doctor!;
            return (
              <Card key={doc.id}>
                <Label size={16} bold color={C.teal}>
                  {t('verifiedDoctor')}
                </Label>
                <Label bold>{doc.full_name}</Label>
                <Label size={16} color={C.muted}>
                  {doc.council} · {doc.registration}
                </Label>
                {group.map((slot) => (
                  <Button
                    key={slot.id}
                    title={range(slot)}
                    kind="outline"
                    onPress={() => {
                      choose(slot);
                      show('confirm');
                    }}
                  />
                ))}
              </Card>
            );
          })}
          <Button title={t('refresh')} kind="outline" onPress={() => refresh((n) => n + 1)} />
        </>
      )}
      {panel === 'confirm' && selected && (
        <>
          {moving && (
            <Label>
              {t('visitMove')} · {range(moving)}
            </Label>
          )}
          <Card tint={C.soft}>
            <Details item={selected} />
          </Card>
          <Label>{t('visitConsent')}</Label>
          <Button
            title={t(moving ? 'visitMove' : follow ? 'rxBook' : 'visitBook')}
            loading={busy}
            onPress={() => action()}
          />
        </>
      )}
      {panel === 'cancel' && selected && (
        <>
          <Details item={selected} />
          <Label>{t('visitCancelHint')}</Label>
          <Button kind="danger" title={t('visitRemove')} loading={busy} onPress={() => action()} />
        </>
      )}
      {panel === 'launch' && selected && (
        <>
          <Details item={selected} />
          <Label>{t('visitBrowser')}</Label>
          <Button icon={Video} title={t('visitLaunch')} onPress={launchRoom} />
        </>
      )}
      <Button
        disabled={busy}
        title={t(panel === 'list' ? 'done' : 'back')}
        kind="plain"
        onPress={() => {
          if (panel === 'list') close();
          else if (panel === 'confirm') {
            fail(undefined);
            show('browse');
          } else home();
        }}
      />
    </Sheet>
  );
}

export function Appointments({ doctor = false }: { doctor?: boolean }) {
  const { t, lang } = useApp();
  const [panel, show] = useState<'calendar' | 'notes'>();
  const [follow, link] = useState<FollowUp>();
  const [version, refresh] = useState(0);
  const [reviews, setReviews] = useState<ReturnType<typeof dueReviews>>([]);
  const [due, notify] = useState<ReminderList['items'][number]>();
  const [permission, status] = useState<Awaited<ReturnType<typeof syncVisitAlarms>>>(
    Platform.OS === 'web' ? 'browser' : 'limited',
  );
  const base = doctor ? '/doctor/appointments' : '/appointments';
  const token = get('token');
  const changed = () => refresh((n) => n + 1);
  useEffect(() => {
    if (!token) {
      notify(undefined);
      setReviews([]);
      return;
    }
    let live = true;
    let seq = 0;
    async function read() {
      if (!token || get('token') !== token || AppState.currentState !== 'active') return;
      const id = ++seq;
      try {
        const data = await api<ReminderList>(base + '/reminders');
        if (!live || id !== seq || get('token') !== token) return;
        notify(upcoming(data.items, Date.parse(data.now)));
        setReviews(dueReviews(data));
        const result = await syncVisitAlarms(allReminders(data), lang, token);
        if (live && id === seq) status(result);
      } catch {
        if (live && id === seq) {
          notify(undefined);
          setReviews([]);
          if (Platform.OS !== 'web') status('limited');
        }
      }
    }
    void read();
    const timer = setInterval(read, 20000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
      else {
        seq++;
        notify(undefined);
        setReviews([]);
      }
    });
    return () => {
      live = false;
      clearInterval(timer);
      listener.remove();
    };
  }, [base, lang, token, version, panel]);
  async function ask() {
    if (!token) return;
    try {
      const data = await api<ReminderList>(base + '/reminders');
      status(await syncVisitAlarms(allReminders(data), lang, token, true));
    } catch {
      status('blocked');
    }
  }
  const close = () => {
    link(undefined);
    show(undefined);
  };
  return (
    <>
      {due && (
        <Card tint={C.mint}>
          <Row>
            <Bell color={C.teal} size={22} />
            <Label bold color={C.teal}>
              {t('visitSoon')}
            </Label>
          </Row>
          <Label>{range(due)}</Label>
        </Card>
      )}
      {!doctor && !!reviews.length && (
        <Card tint={C.soft}>
          <Row>
            <Bell color={C.teal} size={22} />
            <Label bold color={C.teal}>
              {t('rxFollow')}
            </Label>
          </Row>
          <Label>{t('courseDue')}</Label>
          {reviews.map((r) => (
            <Label bold key={r.id}>
              {t('rxSuggested')} · {r.suggested.split('-').reverse().join('/')}
            </Label>
          ))}
          <Button kind="outline" title={t('visitNotes')} onPress={() => show('notes')} />
        </Card>
      )}
      <Button
        kind={due ? 'primary' : 'outline'}
        icon={CalendarDays}
        title={t('visitTitle')}
        onPress={() => show('calendar')}
      />
      {panel === 'calendar' && (
        <CalendarSheet
          initial={follow}
          doctor={doctor}
          close={close}
          notes={() => {
            link(undefined);
            show('notes');
          }}
          changed={changed}
          permission={permission}
          ask={ask}
        />
      )}
      {panel === 'notes' && (
        <VisitSummaries
          doctor={doctor}
          back={() => show('calendar')}
          close={close}
          changed={changed}
          book={(v) => {
            link(v);
            show('calendar');
          }}
        />
      )}
    </>
  );
}
