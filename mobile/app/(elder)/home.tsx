import { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Settings, CalendarDays, CheckCircle2, Plus, Sun } from 'lucide-react-native';
import { Page, Label, Button, Progress, Row, Notice, Card } from '@/ui';
import { Appointments } from '@/Appointments';
import { C } from '@/theme/tokens';
import { useApp, useTick } from '@/state';
import { dosesForDay, today, listMedications, timeLabel } from '@/db/repository';
import { DoseDetail } from '@/Doses';
import { AlarmPrompt } from '@/Circle';
import { HelpButton } from '@/Help';
import { MedicineSupply } from '@/Stock';
import { PharmacyButton } from '@/Pharmacies';
export default function Home() {
  const { user, t, inbox, demo } = useApp();
  useTick();
  const [focus, select] = useState('');
  useEffect(() => {
    if (!focus) return;
    const timer = setTimeout(() => select(''), 30000);
    return () => clearTimeout(timer);
  }, [focus]);
  if (!user) return null;
  const doses = dosesForDay(user.id);
  const first =
    doses.find((d) => d.status !== 'TAKEN' && d.status !== 'SNOOZED') ||
    doses.find((d) => d.status === 'SNOOZED');
  const requested = doses.find(
    (d) =>
      d.medication.id === inbox.event?.medication_id && d.scheduled_time === inbox.event.scheduled_time,
  );
  const active = requested || doses.find((d) => d.medication.id + d.scheduled_time === focus) || first;
  const done = doses.filter((d) => d.status === 'TAKEN').length;
  const next = dosesForDay(user.id, today(1))[0];
  const noMeds = !listMedications(user.id).length;
  const settings = () => router.push('/settings');
  return (
    <Page
      title={demo ? t('demoName') : t('hello', { name: user.full_name.split(' ')[0] })}
      sub={demo ? t('demoHint') : undefined}
      top={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('settings')}
          onPress={settings}
          style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}
        >
          <Settings color={C.teal} size={30} />
        </Pressable>
      }
    >
      {!demo && <HelpButton />}
      {doses.length > 0 && (
        <View style={{ gap: 12 }}>
          <Row>
            <Sun color={C.brown} />
            <Label color={C.muted} bold>
              {t('progress', { taken: done, total: doses.length })}
            </Label>
          </Row>
          <Progress pct={Math.round((100 * done) / doses.length)} />
        </View>
      )}
      {active ? (
        <>
          {active.status === 'TAKEN' && <Notice good text={t('recorded')} />}
          <DoseDetail
            key={active.medication.id + active.scheduled_time}
            dose={active}
            onRecorded={() => select(active.medication.id + active.scheduled_time)}
          />
          {focus &&
            (active.status === 'TAKEN' || active.status === 'SNOOZED') &&
            first &&
            first !== active && <Button kind="soft" title={t('nextDose')} onPress={() => select('')} />}
        </>
      ) : (
        <Card tint={C.soft}>
          <CheckCircle2 color={C.green} size={42} />
          <Label bold>{t(doses.length ? 'allDone' : 'empty')}</Label>
          {next && (
            <Label>
              {t('tomorrow')} · {timeLabel(next.scheduled_time)} · {next.medication.name}
            </Label>
          )}
        </Card>
      )}
      {noMeds && (
        <Button title={t('addMed')} icon={Plus} onPress={() => router.push('/all-meds?manage=new')} />
      )}
      <Button
        title={t('schedule')}
        kind="outline"
        icon={CalendarDays}
        onPress={() => router.push('/all-meds')}
      />
      {!demo && !noMeds && <MedicineSupply elderId={user.id} canEdit />}
      <PharmacyButton />
      {!demo && <Appointments />}
      {!demo && <Button title={t('vitals')} kind="soft" onPress={() => router.push('/vitals')} />}
      {demo && <AlarmPrompt />}
    </Page>
  );
}
