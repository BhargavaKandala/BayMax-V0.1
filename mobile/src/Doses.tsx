import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  BellRing,
  Check,
  CircleCheck,
  Clock3,
  Pill,
  AlarmClock,
  AlertCircle,
  Utensils,
} from 'lucide-react-native';
import { Button, Label, Card, Row, Sheet, Notice } from './ui';
import { useApp } from './state';
import { type Dose, logDose, timeLabel, clock } from './db/repository';
import { timestamp } from './db/domain';
import { C } from './theme/tokens';

export function Badge({ status, at }: { status: Dose['status']; at?: string | null }) {
  const { t, family } = useApp();
  const [bg, fg] = {
    TAKEN: [C.mint, C.green],
    MISSED: [C.rose, C.red],
    SNOOZED: [C.pale, C.brown],
    PENDING: ['#EAF0F5', C.navy],
  }[status];
  const Icon = { TAKEN: CircleCheck, MISSED: AlertCircle, SNOOZED: AlarmClock, PENDING: Clock3 }[status];
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 18,
        backgroundColor: bg,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
      }}
    >
      <Icon color={fg} size={18} />
      <Label size={family ? 15 : 18} color={fg} bold>
        {status === 'TAKEN' && at ? t('takenAt', { time: timeLabel(clock(at)) }) : t(status)}
      </Label>
    </View>
  );
}
export function DoseDetail({ dose, onRecorded }: { dose: Dose; onRecorded?: () => void }) {
  const { t } = useApp();
  const [message, show] = useState('');
  const med = dose.medication;
  const taken = dose.status === 'TAKEN';
  const snoozed = dose.status === 'SNOOZED';
  const due = timestamp(dose.scheduled_date, dose.scheduled_time) <= Date.now();
  const time = timeLabel(dose.scheduled_time);
  function record(action: 'TAKEN' | 'SNOOZED') {
    const result = logDose(dose, action);
    if (result === 'ok') onRecorded?.();
    else
      show(
        result === 'duplicate'
          ? t('alreadyTaken', { name: med.name, time: timeLabel(clock(dose.taken_at || undefined)) })
          : t(result === 'limit' ? 'snoozeLimit' : 'scheduleChanged'),
      );
  }
  return (
    <Card tint={taken ? '#EDF2F5' : C.white}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <Row>
          <Clock3 color={C.teal} size={28} />
          <Label color={C.teal} heavy size={28}>
            {time}
          </Label>
        </Row>
        {dose.status === 'PENDING' ? (
          <Label color={C.muted} bold>
            {t(due ? 'dueNow' : 'nextDose')}
          </Label>
        ) : (
          <Badge status={dose.status} at={dose.taken_at} />
        )}
      </View>
      <View style={{ height: 1, backgroundColor: C.line }} />
      <Row>
        <View style={{ padding: 14, borderRadius: 20, backgroundColor: C.mint }}>
          <Pill size={34} color={C.teal} />
        </View>
        <View style={{ flex: 1, gap: 5 }}>
          <Label size={27} heavy>
            {med.name}
          </Label>
          <Label color={C.muted}>{med.dosage}</Label>
        </View>
      </Row>
      <Row>
        <Utensils color={C.muted} size={24} />
        <Label>{t(med.food_instruction)}</Label>
      </Row>
      {taken ? (
        <Button
          kind="outline"
          title={t('takenAt', { time: timeLabel(clock(dose.taken_at!)) })}
          icon={CircleCheck}
          onPress={() => record('TAKEN')}
        />
      ) : (
        <>
          {snoozed && (
            <Label color={C.brown}>
              {t('snoozedUntil', { time: timeLabel(clock(dose.snoozed_until!)) })}
            </Label>
          )}
          <Button title={t('taken')} kind="take" onPress={() => record('TAKEN')} icon={Check} />
          <Button
            title={t(dose.snooze_count >= 3 ? 'snoozeLimit' : 'snooze')}
            kind="snooze"
            icon={AlarmClock}
            disabled={!due || snoozed || dose.snooze_count >= 3}
            onPress={() => record('SNOOZED')}
          />
        </>
      )}
      {message && (
        <Sheet title={t('reminder')} onClose={() => show('')}>
          <Label>{message}</Label>
          <Button title={t('ok')} onPress={() => show('')} />
        </Sheet>
      )}
    </Card>
  );
}
export function Timeline({ doses }: { doses: Dose[] }) {
  const { t } = useApp();
  const [current, pick] = useState<string | null>(null);
  const key = (d: Dose) => d.medication.id + d.scheduled_time;
  const selected = doses.find((d) => key(d) === current);
  if (!doses.length) return <Label color={C.muted}>{t('empty')}</Label>;
  return (
    <>
      {doses.map((d) => (
        <Pressable
          accessibilityRole="button"
          key={key(d)}
          onPress={() => pick(key(d))}
          style={({ pressed }) => ({
            backgroundColor: pressed ? C.mint : d.status === 'TAKEN' ? '#EFF3F5' : C.white,
            borderWidth: 1,
            borderColor: C.line,
            borderRadius: 18,
            padding: 18,
            gap: 10,
          })}
        >
          <Row>
            <Clock3 color={C.muted} size={24} />
            <Label bold>{timeLabel(d.scheduled_time)}</Label>
          </Row>
          <Label heavy size={23}>
            {d.medication.name}
          </Label>
          <Label color={C.muted}>
            {d.medication.dosage} · {t(d.medication.food_instruction)}
          </Label>
          <Badge status={d.status} at={d.taken_at} />
        </Pressable>
      ))}
      {selected && (
        <Sheet title={t('reminder')} onClose={() => pick(null)}>
          {selected.status === 'TAKEN' ? (
            <>
              <Label>
                {t('alreadyTaken', {
                  name: selected.medication.name,
                  time: timeLabel(clock(selected.taken_at!)),
                })}
              </Label>
              <Button title={t('ok')} onPress={() => pick(null)} />
            </>
          ) : (
            <DoseDetail dose={selected} onRecorded={() => pick(null)} />
          )}
        </Sheet>
      )}
    </>
  );
}
