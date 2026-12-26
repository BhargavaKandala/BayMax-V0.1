import React, { useRef, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { Archive, Check, ChevronDown, Clock, Plus, Utensils, X } from 'lucide-react-native';
import { useApp } from '@/state';
import { C, sizes } from '@/theme/tokens';
import {
  archiveMedication,
  listMedications,
  saveMedication,
  timeLabel,
  type Food,
  type Medication,
} from '@/db/repository';
import { Button, Card, Chip, Field, Label, Notice, Row, Sheet } from '@/ui';
import medicines from '@/data/medicines.json';

type Props = {
  elderId: string;
  initial?: Medication;
  onDone: () => void;
  onCancel: () => void;
};

const foodOptions: Food[] = ['BEFORE_FOOD', 'AFTER_FOOD', 'WITH_FOOD', 'ANYTIME'];
const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const allDays = weekdays.map((_, index) => index);

// Accept digits from regional keyboards, including number pads without a colon.
function readTime(value: string) {
  const digits = value
    .trim()
    .replace(/[०-९০-৯௦-௯౦-౯]/g, (char) => String((char.charCodeAt(0) & 15) - 6));
  const parts = digits.match(/^([01]?\d|2[0-3]):?([0-5]\d)$/);
  return parts ? parts[1].padStart(2, '0') + ':' + parts[2] : '';
}

export default function MedicineForm(props: Props) {
  // Switching family members must never carry a previous edit into another profile.
  return <Editor key={props.elderId + '/' + (props.initial?.id ?? 'new')} {...props} />;
}

function Editor({ elderId, initial, onDone, onCancel }: Props) {
  const { t, family } = useApp();
  const size = family ? sizes.family : sizes.elder;
  const [name, setName] = useState(initial?.name ?? '');
  const [dosage, setDosage] = useState(initial?.dosage ?? '');
  const [food, setFood] = useState<Food | undefined>(initial?.food_instruction);
  const [daily, setDaily] = useState(initial?.frequency_type !== 'SPECIFIC_DAYS');
  const [days, setDays] = useState(daily ? ([] as number[]) : initial!.days_of_week);
  const [times, setTimes] = useState(initial?.reminder_times ?? ['']);
  const [sheet, setSheet] = useState<'food' | 'archive' | null>(null);
  const [suggesting, suggest] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<'error' | 'scheduleChanged' | null>(null);
  const committing = useRef(false);
  const [version] = useState(initial?.client_updated_at);

  const query = name.trim().toLowerCase();
  const matches =
    suggesting && query.length >= 2
      ? medicines
          .filter((item) => item.toLowerCase().startsWith(query) && item.toLowerCase() !== query)
          .slice(0, 3)
      : [];
  const clocks = times.map(readTime);
  const invalidTimes = clocks.includes('') || new Set(clocks).size !== clocks.length;
  const missing = [
    !name.trim() && t('medName'),
    !dosage.trim() && t('dosage'),
    !food && t('food'),
  ].filter(Boolean);
  const validation = missing.length
    ? t('required') + ' ' + missing.join(', ')
    : !daily && !days.length
      ? t('dayRequired')
      : invalidTimes
        ? t('invalidTime')
        : '';

  function open(which: 'food' | 'archive') {
    Keyboard.dismiss();
    suggest(false);
    setSheet(which);
  }

  function commit(archive: boolean) {
    if (committing.current) return;
    setSheet(null);
    setError(null);
    setSubmitted(!archive);
    if (!archive && validation) return;
    committing.current = true;
    try {
      if (initial) {
        const latest = listMedications(elderId).find((med) => med.id === initial.id);
        if (!latest || !version || Date.parse(latest.client_updated_at) !== Date.parse(version)) {
          setError('scheduleChanged');
          committing.current = false;
          return;
        }
      }
      if (archive && initial) {
        archiveMedication(initial.id);
      } else if (food) {
        saveMedication({
          id: initial?.id,
          elder_id: elderId,
          name: name.trim(),
          dosage: dosage.trim(),
          food_instruction: food,
          frequency_type: daily ? 'DAILY' : 'SPECIFIC_DAYS',
          days_of_week: daily ? allDays : days,
          reminder_times: clocks,
        });
      }
    } catch {
      committing.current = false;
      setError('error');
      return;
    }
    Keyboard.dismiss();
    onDone();
  }

  return (
    <View style={{ gap: 16 }}>
      <Card>
        <Label color={C.muted}>{t('medHint')}</Label>
        <Field
          label={t('medName')}
          value={name}
          maxLength={150}
          autoCorrect={false}
          onChangeText={(value) => {
            setName(value);
            suggest(true);
          }}
          onSubmitEditing={() => suggest(false)}
        />
        {matches.map((item) => (
          <Button
            key={item}
            kind="outline"
            title={item}
            onPress={() => {
              setName(item);
              suggest(false);
              Keyboard.dismiss();
            }}
          />
        ))}
        <Field
          label={t('dosage')}
          value={dosage}
          placeholder={t('doseHint')}
          maxLength={60}
          autoCorrect={false}
          onPressIn={() => suggest(false)}
          onChangeText={(value) => {
            setDosage(value);
            suggest(false);
          }}
        />
        <Label bold>{t('food')}</Label>
        <Button
          icon={Utensils}
          after={ChevronDown}
          kind={food ? 'soft' : 'outline'}
          title={food ? t(food) : t('chooseFood')}
          onPress={() => open('food')}
        />
      </Card>
      <Card>
        <Label bold>{t('frequency')}</Label>
        <Row wrap>
          <Chip title={t('daily')} selected={daily} onPress={() => setDaily(true)} />
          <Chip title={t('specificDays')} selected={!daily} onPress={() => setDaily(false)} />
        </Row>
        {!daily && (
          <Row wrap>
            {weekdays.map((day, i) => (
              <Chip
                key={day}
                title={t(day)}
                selected={days.includes(i)}
                onPress={() =>
                  setDays((selected) =>
                    selected.includes(i) ? selected.filter((d) => d !== i) : [...selected, i],
                  )
                }
              />
            ))}
          </Row>
        )}
      </Card>
      <Card>
        <Row>
          <Clock color={C.teal} />
          <Label bold>{t('times')}</Label>
        </Row>
        <Label color={C.muted}>{t('timeFormat')}</Label>
        {times.map((value, i) => (
          <Row key={i}>
            <View style={{ flex: 1 }}>
              <Field
                label={t('times') + ' ' + (i + 1)}
                placeholder="08:00"
                keyboardType="number-pad"
                value={value}
                onChangeText={(text) => setTimes((list) => list.map((v, j) => (i === j ? text : v)))}
                onEndEditing={() =>
                  setTimes((list) => list.map((v, j) => (i === j ? readTime(v) || v : v)))
                }
              />
              {!!clocks[i] && (
                <Label bold color={C.teal}>
                  {timeLabel(clocks[i])}
                </Label>
              )}
            </View>
            {times.length > 1 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={[t('remove'), t('times'), i + 1, value].join(' ')}
                onPress={() => setTimes((list) => list.filter((_, j) => j !== i))}
                style={{
                  width: size.target,
                  height: size.target,
                  borderRadius: 16,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: C.rose,
                }}
              >
                <X size={24} color={C.red} />
              </Pressable>
            )}
          </Row>
        ))}
        {times.length < 4 && (
          <Button
            title={t('addTime')}
            icon={Plus}
            kind="outline"
            onPress={() => setTimes((list) => [...list, ''])}
          />
        )}
      </Card>
      <Notice text={error ? t(error) : submitted ? validation : ''} />
      <Button title={t('saveMed')} icon={Check} onPress={() => commit(false)} />
      <Button title={t('cancel')} kind="plain" onPress={onCancel} />
      {initial && (
        <Button title={t('archive')} icon={Archive} kind="danger" onPress={() => open('archive')} />
      )}
      {sheet === 'food' && (
        <Sheet title={t('food')} onClose={() => setSheet(null)}>
          {foodOptions.map((option) => (
            <Button
              key={option}
              kind={food === option ? 'soft' : 'outline'}
              title={t(option)}
              icon={food === option ? Check : undefined}
              onPress={() => {
                setFood(option);
                setSheet(null);
              }}
            />
          ))}
        </Sheet>
      )}
      {sheet === 'archive' && initial && (
        <Sheet title={t('archive')} onClose={() => setSheet(null)}>
          <Label>{t('archiveConfirm', { name: initial.name })}</Label>
          <Button title={t('archive')} kind="danger" icon={Archive} onPress={() => commit(true)} />
          <Button title={t('cancel')} kind="outline" onPress={() => setSheet(null)} />
        </Sheet>
      )}
    </View>
  );
}
