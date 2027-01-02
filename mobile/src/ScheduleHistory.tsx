import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { History } from 'lucide-react-native';
import { useApp } from './state';
import { Button, Card, Label, Notice, Sheet } from './ui';
import { C } from './theme/tokens';
import { api } from './services/apiClient';
import { timeLabel, type MedInput } from './db/domain';
import { weekdays } from './services/schedule';
import { stamp } from './Vitals';

type Event = {
  id: string;
  at: string;
  role: 'ELDER' | 'CARETAKER';
  action: 'CREATE' | 'UPDATE' | 'ARCHIVE';
  schedule: MedInput;
  previous: MedInput | null;
};
type Page = { items: Event[]; next: string | null };
const actions = {
  CREATE: 'scheduleAdded',
  UPDATE: 'scheduleEdited',
  ARCHIVE: 'scheduleArchived',
} as const;

export function ScheduleSummary({ med }: { med: MedInput }) {
  const { t } = useApp();
  return (
    <View style={{ gap: 4 }}>
      <Label bold>{med.name}</Label>
      {!!med.through_date && (
        <Label color={C.teal} bold>
          {t('courseEnd')} · {med.through_date.split('-').reverse().join('/')}
        </Label>
      )}
      <Label size={17}>
        {med.dosage} · {t(med.food_instruction)}
      </Label>
      <Label size={16} color={C.muted}>
        {med.frequency_type === 'DAILY'
          ? t('daily')
          : med.days_of_week.map((d) => t(weekdays[d])).join(', ')}
      </Label>
      <Label bold color={C.teal}>
        {[...med.reminder_times].sort().map(timeLabel).join(' · ')}
      </Label>
    </View>
  );
}

function Log({ elderId, close }: { elderId: string; close: () => void }) {
  const { t } = useApp();
  const [pages, go] = useState<string[]>([]);
  const [version, reload] = useState(0);
  const [result, set] = useState<Page | null>(null);
  const [error, fail] = useState(false);
  const cursor = pages[pages.length - 1];
  useEffect(() => {
    let live = true,
      running = false;
    async function refresh() {
      if (!live || running || AppState.currentState !== 'active') return;
      running = true;
      try {
        const data = await api<Page>(
          '/elders/' +
            elderId +
            '/schedule-history' +
            (cursor ? '?before=' + encodeURIComponent(cursor) : ''),
        );
        if (live) {
          set(data);
          fail(false);
        }
      } catch {
        if (live) {
          set(null);
          fail(true);
        }
      } finally {
        running = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 15000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh();
    });
    return () => {
      live = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [elderId, cursor, version]);
  function navigate(stack: string[]) {
    set(null);
    fail(false);
    go(stack);
    reload((v) => v + 1);
  }
  return (
    <Sheet key={cursor || 'latest'} title={t('scheduleHistory')} onClose={close}>
      <Label size={17} color={C.muted}>
        {t('scheduleHint')}
      </Label>
      {pages.length > 0 && (
        <Button title={t('scheduleNewer')} kind="outline" onPress={() => navigate(pages.slice(0, -1))} />
      )}
      {error ? (
        <>
          <Notice text={t('onlineRequired')} />
          <Button title={t('retry')} onPress={() => navigate([])} />
        </>
      ) : !result ? (
        <Label>{t('loading')}</Label>
      ) : (
        <>
          {!result.items.length && <Label>{t('scheduleNone')}</Label>}
          {result.items.map((e) => (
            <Card key={e.id} tint={e.action === 'ARCHIVE' ? C.pale : C.soft}>
              <View style={{ gap: 4 }}>
                <Label heavy color={e.action === 'ARCHIVE' ? C.brown : C.teal}>
                  {t(actions[e.action])}
                </Label>
                <Label size={16}>
                  {t(e.role === 'ELDER' ? 'planElder' : 'planCarer')} · {stamp(e.at)}
                </Label>
              </View>
              {e.action === 'UPDATE' && e.previous && (
                <>
                  <Label bold size={17} color={C.muted}>
                    {t('scheduleBefore')}
                  </Label>
                  <ScheduleSummary med={e.previous} />
                  <View style={{ height: 1, backgroundColor: C.line }} />
                  <Label bold size={17} color={C.muted}>
                    {t('scheduleAfter')}
                  </Label>
                </>
              )}
              <ScheduleSummary med={e.schedule} />
            </Card>
          ))}
          {result.next && (
            <Button
              title={t('scheduleOlder')}
              kind="outline"
              onPress={() => navigate([...pages, result.next!])}
            />
          )}
          <Button title={t('refresh')} kind="outline" onPress={() => navigate([])} />
        </>
      )}
      <Button title={t('done')} kind="plain" onPress={close} />
    </Sheet>
  );
}

export function ScheduleHistory({ elderId }: { elderId: string }) {
  const { t, demo } = useApp();
  const [visible, show] = useState(false);
  if (demo) return null;
  return (
    <>
      <Button kind="outline" icon={History} title={t('scheduleHistory')} onPress={() => show(true)} />
      {visible && <Log key={elderId} elderId={elderId} close={() => show(false)} />}
    </>
  );
}
