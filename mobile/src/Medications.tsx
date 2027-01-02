import { useState } from 'react';
import { View, Pressable } from 'react-native';
import { ChevronRight, Plus, Pill, ArrowRight } from 'lucide-react-native';
import { useApp, useTick } from './state';
import { InteractionReview } from './Interactions';
import { ConsultationButton } from './Consultations';
import { screen } from './services/interactions';
import { listMedications, timeLabel, type Medication } from './db/repository';
import { Button, Label, Notice } from './ui';
import MedicineForm from './MedicineForm';
import { RenewalButton } from './Renewals';
import { PrescriptionHistory } from './PrescriptionHistory';
import { ScheduleHistory } from './ScheduleHistory';
import { C } from './theme/tokens';
export function Medications({ elderId, next }: { elderId: string; next?: () => void }) {
  const { t, user, demo } = useApp();
  useTick();
  const [editing, edit] = useState<Medication | 'new' | null>(null);
  const meds = listMedications(elderId);
  const [saved, show] = useState(false);
  if (editing)
    return (
      <MedicineForm
        elderId={elderId}
        initial={editing === 'new' ? undefined : editing}
        onDone={() => {
          edit(null);
          show(true);
        }}
        onCancel={() => edit(null)}
      />
    );
  return (
    <>
      {saved && <Notice good text={t('saved')} />}
      {meds.length > 1 && <InteractionReview key={elderId} result={screen(meds.map((m) => m.name))} />}
      {!next && !demo && user?.role === 'ELDER' && user.id === elderId && (
        <>
          <ConsultationButton key={'consult/' + elderId} />
          <PrescriptionHistory key={'rx/' + elderId} />
          <RenewalButton key={'renew/' + elderId} />
        </>
      )}
      {!meds.length && <Label color={C.muted}>{t('noMedicines')}</Label>}
      {meds.map((m) => (
        <Pressable
          accessibilityRole="button"
          key={m.id}
          onPress={() => edit(m)}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            padding: 18,
            backgroundColor: pressed ? C.mint : C.white,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: C.line,
          })}
        >
          <Pill size={28} color={C.teal} />
          <View style={{ flex: 1, gap: 5 }}>
            <Label bold>{m.name}</Label>
            {!!m.through_date && (
              <Label size={16} bold color={C.teal}>
                {t('courseEnd')} · {m.through_date.split('-').reverse().join('/')}
              </Label>
            )}
            <Label color={C.muted}>
              {m.dosage} · {t(m.food_instruction)}
            </Label>
            <Label color={C.teal}>{m.reminder_times.map(timeLabel).join(', ')}</Label>
          </View>
          <ChevronRight color={C.muted} />
        </Pressable>
      ))}
      <Button
        title={t('addMed')}
        kind={meds.length ? 'outline' : 'primary'}
        icon={Plus}
        onPress={() => edit('new')}
      />
      {!next && <ScheduleHistory elderId={elderId} />}
      {next && (
        <Button
          title={t(meds.length ? 'continue' : 'skip')}
          after={ArrowRight}
          kind={meds.length ? 'primary' : 'plain'}
          onPress={next}
        />
      )}
    </>
  );
}
