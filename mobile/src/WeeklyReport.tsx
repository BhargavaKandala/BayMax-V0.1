import { useCallback, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { ChartColumn, ChevronRight, TrendingDown, TrendingUp } from 'lucide-react-native';
import { api, type Link } from './services/apiClient';
import { useApp } from './state';
import { C } from './theme/tokens';
import { Chip, Label, Progress, Row, Sheet } from './ui';

type Count = { recorded: number; due: number };
type Week = Count & {
  start: string;
  through: string;
  covered_from: string | null;
  adherence_pct: number | null;
  previous_pct: number | null;
  days: (Count & { date: string })[];
  medicines: (Count & { name: string })[];
  sos: number;
  dose_alerts: number;
  push_issues: number;
  unanswered: number;
};
type Reports = { current: Week; last: Week };
const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const shortDate = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

function Breakdown({ week }: { week: Week }) {
  const { t } = useApp();
  const { adherence_pct: pct, previous_pct: previous } = week;
  const Trend = pct !== null && previous !== null && pct < previous ? TrendingDown : TrendingUp;
  if (!week.covered_from) return <Label>{t('weekBeforeLink')}</Label>;
  return (
    <>
      <View style={{ backgroundColor: C.navy, padding: 18, borderRadius: 18, gap: 8 }}>
        <Label color={C.mint} bold size={15}>
          {shortDate(week.covered_from)} – {shortDate(week.through)} · IST
        </Label>
        {pct !== null && (
          <Label color="white" size={36} heavy>
            {pct}%
          </Label>
        )}
        <Label color="white" bold>
          {week.due ? t('weekRecorded', { count: week.recorded, total: week.due }) : t('weekEmpty')}
        </Label>
        {pct !== null && previous !== null && (
          <Row>
            {pct !== previous && <Trend color={C.mint} size={20} />}
            <Label size={14} color={C.mint}>
              {t('weekCompare', { pct: previous })}
            </Label>
          </Row>
        )}
      </View>
      <Label color={C.muted} size={14}>
        {t('weekNote')}
      </Label>
      {week.due > 0 && (
        <>
          <Label heavy size={18}>
            {t('weekDaily')}
          </Label>
          <View style={{ gap: 10 }}>
            {week.days.map((day, i) => (
              <Row key={day.date}>
                <View style={{ width: '26%' }}>
                  <Label size={14} bold>
                    {t(weekdays[i])} {day.date.slice(8)}
                  </Label>
                </View>
                <View style={{ flex: 1 }}>
                  {day.due ? (
                    <Progress pct={Math.round((day.recorded * 100) / day.due)} />
                  ) : (
                    <View style={{ height: 1, backgroundColor: C.line }} />
                  )}
                </View>
                <Label size={14} bold color={C.teal}>
                  {day.due ? day.recorded + '/' + day.due : '—'}
                </Label>
              </Row>
            ))}
          </View>
          <Label heavy size={18}>
            {t('medicines')}
          </Label>
          {week.medicines.map((med, i) => (
            <Row key={i}>
              <View style={{ flex: 1 }}>
                <Label>{med.name}</Label>
              </View>
              <Label bold color={C.teal}>
                {med.recorded}/{med.due}
              </Label>
            </Row>
          ))}
        </>
      )}
      <Label heavy size={18}>
        {t('alerts')}
      </Label>
      <View style={{ gap: 12, backgroundColor: C.soft, borderRadius: 18, padding: 16 }}>
        {[
          [t('missedAlerts'), week.dose_alerts],
          ['SOS', week.sos],
          [t('failures'), week.push_issues],
          [t('followup'), week.unanswered],
        ].map(([title, count]) => (
          <Row key={title}>
            <View style={{ flex: 1 }}>
              <Label>{title}</Label>
            </View>
            <Label bold>{count}</Label>
          </Row>
        ))}
      </View>
    </>
  );
}

export function WeeklyReport({ link, version }: { link: Link; version: number }) {
  const { t } = useApp();
  const [reports, setReports] = useState<Reports | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, select] = useState<keyof Reports | null>(null);
  const [retry, refresh] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      let loading = false;
      async function load() {
        if (loading || !active || AppState.currentState !== 'active') return;
        loading = true;
        try {
          const result = await api<Reports>('/care-links/' + link.link_id + '/weekly');
          if (active) {
            setReports(result);
            setFailed(false);
          }
        } catch {
          if (active) {
            setReports(null);
            select(null);
            setFailed(true);
          }
        } finally {
          loading = false;
        }
      }
      void load();
      const interval = setInterval(load, 60000);
      const listener = AppState.addEventListener('change', (state) => {
        if (state === 'active') void load();
      });
      return () => {
        active = false;
        clearInterval(interval);
        listener.remove();
      };
    }, [link.link_id, version, retry]),
  );

  const latest = reports?.last.covered_from ? 'last' : 'current';
  const summary = reports?.[latest];
  return (
    <>
      <Pressable
        accessibilityRole="button"
        disabled={!reports && !failed}
        onPress={() => (failed ? refresh((n) => n + 1) : select(latest))}
        style={({ pressed }) => ({
          padding: 16,
          borderRadius: 18,
          backgroundColor: C.soft,
          borderColor: C.line,
          borderWidth: 1,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Row>
          <ChartColumn size={25} color={C.teal} />
          <View style={{ flex: 1, gap: 4 }}>
            <Label color={C.teal} bold>
              {t('weeklyReport')}
            </Label>
            <Label size={14} color={C.muted}>
              {summary
                ? t(latest === 'last' ? 'weekLast' : 'weekCurrent') +
                  ' · ' +
                  (summary.due ? summary.adherence_pct + '%' : t('weekEmpty')) +
                  ' · SOS ' +
                  summary.sos
                : t(failed ? 'retry' : 'loading')}
            </Label>
          </View>
          <ChevronRight size={21} color={C.teal} />
        </Row>
      </Pressable>
      {reports && selected && (
        <Sheet title={link.elder_profile.full_name} onClose={() => select(null)}>
          <Row wrap>
            <Chip
              title={t('weekCurrent')}
              selected={selected === 'current'}
              onPress={() => select('current')}
            />
            <Chip title={t('weekLast')} selected={selected === 'last'} onPress={() => select('last')} />
          </Row>
          <Breakdown week={reports[selected]} />
        </Sheet>
      )}
    </>
  );
}
