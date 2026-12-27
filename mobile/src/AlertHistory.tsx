import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  Check,
  Clock3,
  Phone,
  PhoneMissed,
  Pill,
  RefreshCw,
  Siren,
  TriangleAlert,
} from 'lucide-react-native';
import { useApp } from './state';
import { Button, Card, Label, Notice, Row, Sheet } from './ui';
import { C } from './theme/tokens';
import { api, get, RequestError } from './services/apiClient';
import { openCallback } from './services/callback';
import { timeLabel } from './db/repository';

type Filter = 'all' | 'failures' | 'followup';
type Outcome = 'REACHED' | 'NO_ANSWER';
type Delivery = 'QUEUED' | 'UNSENT' | 'ACCEPTED' | 'DISPLAYED' | 'SEEN' | 'UNCONFIRMED' | 'STOPPED';
type Entry = {
  id: string;
  kind: 'SOS' | 'MISSED_DOSE';
  elder_name: string;
  created_at: string;
  med_name: string | null;
  scheduled_time: string | null;
  scheduled_date: string | null;
  ended: boolean;
  recorded: boolean;
  delivery: Delivery;
  attempts: number;
  failure: 'NO_DEVICE' | 'INVALID_DEVICE' | 'SEND_FAILED' | null;
  failed_at: string | null;
  accepted_at: string | null;
  displayed_at: string | null;
  seen_at: string | null;
  callback: Outcome | null;
  callback_at: string | null;
};
type Result = { alerts: Entry[]; next: string | null };

function stamp(iso: string) {
  // Medication schedules are in India time, even when the caregiver is travelling.
  const local = new Date(Date.parse(iso) + 330 * 60000).toISOString();
  return local.slice(8, 10) + '/' + local.slice(5, 7) + ' · ' + timeLabel(local.slice(11, 16));
}

function FollowUp({ item, close, reload }: { item: Entry; close: () => void; reload: () => void }) {
  const { t } = useApp();
  const [busy, wait] = useState(false);
  const [error, report] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function act(outcome?: Outcome) {
    if (busy) return;
    const session = get('token');
    wait(true);
    report('');
    try {
      const path = '/alert-history/' + item.id;
      if (outcome) {
        await api(path + '/callback', { outcome }, 'PATCH');
        if (alive.current) {
          close();
          reload();
        }
      } else {
        await openCallback(
          () => api(path + '/contact'),
          () =>
            alive.current && !!session && session === get('token') && AppState.currentState === 'active',
          (uri) => Linking.openURL(uri).catch(() => report(t('dialError'))),
        );
      }
    } catch (err) {
      if (err instanceof RequestError && err.status === 404) {
        close();
        reload();
      } else report(t('error'));
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet title={item.elder_name} onClose={close}>
      <Label bold>
        {item.med_name || 'SOS'} · {stamp(item.created_at)} IST
      </Label>
      <Label color={C.muted}>{t('pushAttempts', { count: item.attempts })}</Label>
      {item.failure && item.failed_at && (
        <Notice text={t(item.failure) + ' · ' + stamp(item.failed_at)} />
      )}
      {item.accepted_at && (
        <Label>
          {t('ACCEPTED')} · {stamp(item.accepted_at)}
        </Label>
      )}
      {item.displayed_at && (
        <Label>
          {t('DISPLAYED')} · {stamp(item.displayed_at)}
        </Label>
      )}
      {item.seen_at && (
        <Label>
          {t('SEEN')} · {stamp(item.seen_at)}
        </Label>
      )}
      {item.callback && item.callback_at && (
        <Label bold>
          {t(item.callback)} · {stamp(item.callback_at)}
        </Label>
      )}
      <Button icon={Phone} title={t('openDialer')} loading={busy} onPress={() => void act()} />
      <Label>{t('recordCall')}</Label>
      <Button
        icon={Check}
        title={t('REACHED')}
        kind="soft"
        disabled={busy}
        onPress={() => void act('REACHED')}
      />
      <Button
        icon={PhoneMissed}
        title={t('NO_ANSWER')}
        kind="outline"
        disabled={busy}
        onPress={() => void act('NO_ANSWER')}
      />
      <Notice text={error} />
    </Sheet>
  );
}

function HistoryCard({ item, open }: { item: Entry; open: () => void }) {
  const { t } = useApp();
  const sos = item.kind === 'SOS';
  const Icon = sos ? Siren : Pill;
  const urgent = sos && !item.ended;
  const warning = item.delivery === 'UNSENT' || item.delivery === 'UNCONFIRMED';
  const Status = warning ? TriangleAlert : Clock3;
  return (
    <Card>
      <Row>
        <View style={{ borderRadius: 14, padding: 11, backgroundColor: urgent ? C.rose : C.mint }}>
          <Icon color={urgent ? C.red : C.teal} size={24} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Label heavy size={19}>
            {item.elder_name}
          </Label>
          <Label size={14} color={C.muted}>
            {stamp(item.created_at)} IST
          </Label>
        </View>
      </Row>
      {sos ? (
        <Label bold color={urgent ? C.red : C.ink}>
          {t(item.ended ? 'sosEnded' : 'sosActive')}
        </Label>
      ) : (
        <View style={{ gap: 5 }}>
          <Label bold>
            {item.med_name} · {item.scheduled_time && timeLabel(item.scheduled_time)}
          </Label>
          <Label size={15} color={item.recorded ? C.green : C.brown}>
            {item.scheduled_date} · {t(item.recorded ? 'doseLater' : 'doseAlert')}
          </Label>
        </View>
      )}
      <View style={{ padding: 12, borderRadius: 14, gap: 7, backgroundColor: warning ? C.pale : C.soft }}>
        <Row>
          <Status size={18} color={warning ? C.brown : C.teal} />
          <Label size={15} bold color={warning ? C.brown : C.teal}>
            {t(item.delivery)}
          </Label>
        </Row>
        {item.failure && (
          <Label size={14} color={C.muted}>
            {t(item.failure)}
          </Label>
        )}
      </View>
      {item.callback && item.callback_at && (
        <Label bold color={item.callback === 'REACHED' ? C.green : C.brown}>
          {t(item.callback)} · {stamp(item.callback_at)}
        </Label>
      )}
      <Button
        icon={Phone}
        kind={urgent || item.callback === 'NO_ANSWER' ? 'primary' : 'outline'}
        title={t('callBack')}
        onPress={open}
      />
    </Card>
  );
}

export function AlertHistory() {
  const { t, user } = useApp();
  const [filter, setFilter] = useState<Filter>('all');
  const [pages, setPages] = useState<string[]>([]);
  const [result, update] = useState<Result | null>(null);
  const [selected, choose] = useState<string | null>(null);
  const [error, fail] = useState(false);
  const [revision, bump] = useState(0);
  const cursor = pages[pages.length - 1];
  const refresh = () => bump((n) => n + 1);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      let pending = false;
      update(null);
      choose(null);
      fail(false);
      async function load() {
        if (!alive || pending || AppState.currentState !== 'active') return;
        pending = true;
        try {
          const data = await api<Result>(
            '/alert-history?limit=6&view=' + filter + (cursor ? '&before=' + cursor : ''),
          );
          if (!alive) return;
          if (cursor && !data.alerts.length) {
            setPages([]);
            return;
          }
          update(data);
          fail(false);
          choose((id) => (data.alerts.some((a) => a.id === id) ? id : null));
        } catch (err) {
          if (!alive) return;
          update(null);
          choose(null);
          if (cursor && err instanceof RequestError && err.status === 404) setPages([]);
          else fail(true);
        } finally {
          pending = false;
        }
      }
      void load();
      const timer = setInterval(load, 10000);
      const listener = AppState.addEventListener('change', (state) => {
        if (state === 'active') void load();
      });
      return () => {
        alive = false;
        clearInterval(timer);
        listener.remove();
      };
    }, [user?.id, cursor, filter, revision]),
  );
  const active = result?.alerts.find((a) => a.id === selected);
  return (
    <>
      <Row>
        <View style={{ flex: 1 }}>
          <Label heavy size={22}>
            {t('alertHistory')}
          </Label>
          <Label color={C.muted} size={14}>
            {t('historyWindow')}
          </Label>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('refresh')}
          onPress={refresh}
          style={{ padding: 14, backgroundColor: C.mint, borderRadius: 16 }}
        >
          <RefreshCw color={C.teal} size={20} />
        </Pressable>
      </Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(['all', 'failures', 'followup'] as const).map((v) => (
          <Pressable
            key={v}
            accessibilityRole="button"
            accessibilityState={{ selected: v === filter }}
            onPress={() => {
              setFilter(v);
              setPages([]);
            }}
            style={{
              maxWidth: '100%',
              minHeight: 48,
              paddingHorizontal: 13,
              paddingVertical: 10,
              justifyContent: 'center',
              borderRadius: 16,
              backgroundColor: v === filter ? C.teal : C.white,
              borderWidth: 1,
              borderColor: v === filter ? C.teal : C.line,
            }}
          >
            <Label bold size={15} color={v === filter ? C.white : C.ink}>
              {t(v)}
            </Label>
          </Pressable>
        ))}
      </View>
      {error ? (
        <Notice text={t('onlineRequired')} />
      ) : !result ? (
        <ActivityIndicator color={C.teal} />
      ) : !result.alerts.length ? (
        <Card tint={C.soft}>
          <Label center>{t(filter === 'all' ? 'noAlerts' : 'noMatching')}</Label>
        </Card>
      ) : null}
      {result?.alerts.map((item) => (
        <HistoryCard key={item.id} item={item} open={() => choose(item.id)} />
      ))}
      {cursor && (
        <Button title={t('newer')} kind="outline" onPress={() => setPages((p) => p.slice(0, -1))} />
      )}
      {result?.next && (
        <Button title={t('older')} kind="soft" onPress={() => setPages((p) => [...p, result.next!])} />
      )}
      {active && <FollowUp key={active.id} item={active} close={() => choose(null)} reload={refresh} />}
    </>
  );
}
