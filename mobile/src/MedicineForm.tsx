import React, { useRef, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { Archive, Check, ChevronDown, Clock, Plus, Utensils, X } from 'lucide-react-native';
import { useApp } from '@/state';
import { C, sizes } from '@/theme/tokens';
import {
  archiveMedication,
  dosesForDay,
  listMedications,
  saveMedication,
  timeLabel,
  type Food,
  type Medication,
} from '@/db/repository';
import { Button, Card, Chip, Field, Label, Notice, Row, Sheet } from '@/ui';
import medicines from '@/data/medicines.json';
import { nextReminder, overlaps, suggestions, weekdays } from './services/schedule';
import { ScheduleSummary } from './ScheduleHistory';
import { checkDraft, ingredient, interactionNames } from './services/interactions';
import { Findings } from './Interactions';
import { ConsultationSheet } from './Consultations';
import { api, RequestError } from './services/apiClient';
import { Prescription } from './Prescription';
import {
  alreadyScheduled,
  courseDosage,
  courseEnd,
  reviewedVersions,
  type CourseSource,
} from './services/prescription';
import { mergeReply, pendingBatch, today } from './db/repository';
import type { Key } from './i18n';
import { stamp } from './Vitals';

type Props = {
  elderId: string;
  initial?: Medication;
  source?: CourseSource;
  onDone: () => void;
  onCancel: () => void;
};

const foodOptions: Food[] = ['BEFORE_FOOD', 'AFTER_FOOD', 'WITH_FOOD', 'ANYTIME'];
const allDays = weekdays.map((_, index) => index);
const medicineNames = [...new Set([...medicines, ...interactionNames])].sort();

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

function Editor({ elderId, initial, source, onDone, onCancel }: Props) {
  const { t, family, user, demo, step } = useApp();
  const size = family ? sizes.family : sizes.elder;
  const [name, setName] = useState(source?.line.name ?? initial?.name ?? '');
  const [dosage, setDosage] = useState(source ? courseDosage(source.line) : (initial?.dosage ?? ''));
  const [duration, setDuration] = useState('');
  const [start] = useState(today);
  const [importing, sending] = useState(false);
  const through_date = source ? courseEnd(duration) : initial?.through_date;
  const locked = !!source || !!initial?.through_date;
  const [versions, snapshot] = useState<Record<string, string>>({});
  const [food, setFood] = useState<Food | undefined>(initial?.food_instruction);
  const [daily, setDaily] = useState(source ? undefined : initial?.frequency_type !== 'SPECIFIC_DAYS');
  const [days, setDays] = useState<number[]>(daily ? [] : (initial?.days_of_week ?? []));
  const [times, setTimes] = useState(initial?.reminder_times ?? ['']);
  const [sheet, setSheet] = useState<'food' | 'archive' | 'review' | 'consult' | null>(null);
  const [suggesting, suggest] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<Key | null>(null);
  const committing = useRef(false);
  const [version] = useState(initial?.client_updated_at);

  const [acknowledged, acknowledge] = useState('');
  const matches = suggesting ? suggestions(medicineNames, name) : [];
  const clocks = times.map(readTime);
  const invalidTimes = clocks.includes('') || new Set(clocks).size !== clocks.length;
  const missing = [
    !name.trim() && t('medName'),
    !dosage.trim() && t('dosage'),
    !food && t('food'),
    daily === undefined && t('frequency'),
    source && !through_date && t('courseDays'),
  ].filter(Boolean);
  const validation = missing.length
    ? t('required') + ' ' + missing.join(', ')
    : !daily && !days.length
      ? t('dayRequired')
      : invalidTimes
        ? t('invalidTime')
        : '';

  const draft = {
    id: initial?.id,
    elder_id: elderId,
    name: name.trim(),
    dosage: dosage.trim(),
    food_instruction: food!,
    frequency_type: daily ? ('DAILY' as const) : ('SPECIFIC_DAYS' as const),
    days_of_week: daily ? allDays : [...days].sort(),
    reminder_times: clocks,
    through_date,
  };
  const review = sheet === 'review' && !validation;
  const active = listMedications(elderId);
  const findings = checkDraft(draft, active);
  const signature = JSON.stringify(findings);
  const needsReview = findings.warnings.length > 0 && acknowledged !== signature;
  const collisions = review ? overlaps(draft, active) : [];
  const next = review
    ? nextReminder(
        draft,
        Date.now(),
        (day, time) =>
          !!initial &&
          dosesForDay(elderId, day).some(
            (d) => d.medication.id === initial.id && d.scheduled_time === time && d.status === 'TAKEN',
          ),
      )
    : null;
  function open(which: 'food' | 'archive' | 'review') {
    Keyboard.dismiss();
    suggest(false);
    if (which === 'review' && source) snapshot(reviewedVersions(listMedications(elderId)));
    setSheet(which);
  }

  async function commit(archive: boolean) {
    if (committing.current) return;
    setSheet(null);
    setError(null);
    setSubmitted(!archive);
    if (!archive && validation) return;
    if (!archive) {
      // A family sync may have introduced a different pair since the sheet opened.
      const latest = listMedications(elderId);
      const check = checkDraft(draft, latest);
      if (
        source &&
        (!user ||
          user.role !== 'ELDER' ||
          user.id !== elderId ||
          demo ||
          pendingBatch(elderId).medications.length ||
          alreadyScheduled(source.line, latest) ||
          start !== today())
      ) {
        setError('scheduleChanged');
        return;
      }
      if (
        (check.warnings.length && (!review || acknowledged !== JSON.stringify(check))) ||
        (!review && (source || initial || overlaps(draft, latest).length)) ||
        (source && JSON.stringify(versions) !== JSON.stringify(reviewedVersions(latest)))
      ) {
        acknowledge('');
        open('review');
        return;
      }
    }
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
      if (source) {
        if (!review || archive || !through_date || !next || Date.parse(next) <= Date.now()) {
          setError('courseTimes');
          committing.current = false;
          return;
        }
        sending(true);
        const med = await api<Medication>('/appointments/' + source.visit + '/prescription-reminder', {
          approve: true,
          line: source.index,
          starts_on: start,
          through_date,
          days_of_week: draft.days_of_week,
          food_instruction: food,
          reminder_times: clocks,
          reviewed: versions,
        });
        mergeReply(
          elderId,
          { medications: [], dose_logs: [] },
          {
            synced_medication_ids: [],
            synced_dose_log_ids: [],
            server_updates: { medications: [med], dose_logs: [] },
          },
        );
      } else if (archive && initial) {
        archiveMedication(initial.id);
      } else if (food) {
        saveMedication(draft);
      }
    } catch (e) {
      sending(false);
      committing.current = false;
      setError(
        e instanceof RequestError && [403, 404, 409].includes(e.status)
          ? 'scheduleChanged'
          : e instanceof RequestError && e.status === 422
            ? 'courseTimes'
            : 'error',
      );
      return;
    }
    Keyboard.dismiss();
    onDone();
  }

  if (importing) return <Label>{t('loading')}</Label>;
  return (
    <View style={{ gap: 16 }}>
      {source && <Prescription rows={[source.line]} />}
      {locked && (
        <Label bold color={C.teal}>
          {t('courseWarning')}
        </Label>
      )}
      <Card>
        {!locked && <Label color={C.muted}>{t('medHint')}</Label>}
        {locked ? (
          <Label bold>{name}</Label>
        ) : (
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
        )}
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
        {!!name.trim() && !ingredient(name) && (
          <Label bold color={C.brown} size={17}>
            {t('ddiMissing')}
          </Label>
        )}
        {locked ? (
          <Label>{dosage}</Label>
        ) : (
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
        )}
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
        {source && (
          <Field
            label={t('courseDays')}
            keyboardType="number-pad"
            maxLength={2}
            value={duration}
            onChangeText={setDuration}
          />
        )}
        {through_date && (
          <Label bold color={C.teal}>
            {t('courseEnd')} · {through_date.split('-').reverse().join('/')}
          </Label>
        )}
        <Label bold>{t('frequency')}</Label>
        <Row wrap>
          <Chip title={t('daily')} selected={!!daily} onPress={() => setDaily(true)} />
          <Chip title={t('specificDays')} selected={daily === false} onPress={() => setDaily(false)} />
        </Row>
        {daily === false && (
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
      {!!name.trim() && !!findings.warnings.length && (
        <Notice text={t('ddiCount', { n: findings.warnings.length })} />
      )}
      {!!ingredient(name) && !!findings.unmatched && (
        <Label size={17} bold color={C.brown}>
          {t('ddiUnknown', { n: findings.unmatched })}
        </Label>
      )}
      <Label size={17} color={C.muted}>
        {t('ddiLimit')}
      </Label>
      <Notice text={error ? t(error) : submitted ? validation : ''} />
      <Button
        title={t(source ? 'scheduleReview' : 'saveMed')}
        icon={Check}
        onPress={() => commit(false)}
      />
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
      {sheet === 'consult' && <ConsultationSheet draft={draft} close={() => setSheet('review')} />}
      {review && (
        <Sheet
          key={needsReview ? 'warning' : 'schedule'}
          title={t(needsReview ? 'ddiTitle' : 'scheduleReview')}
          onClose={() => setSheet(null)}
        >
          {needsReview ? (
            <>
              <Findings result={findings} />
              {!step && !demo && user?.role === 'ELDER' && user.id === elderId && (
                <Button title={t('consultAsk')} kind="outline" onPress={() => setSheet('consult')} />
              )}
              <Button title={t('ddiRead')} onPress={() => acknowledge(signature)} />
            </>
          ) : (
            <>
              {initial && (
                <>
                  <Label bold>{t('scheduleBefore')}</Label>
                  <ScheduleSummary med={initial} />
                </>
              )}
              <Card tint={C.soft}>
                <Label bold>{t('scheduleAfter')}</Label>
                <ScheduleSummary med={draft} />
                {next && (
                  <Label bold color={C.teal}>
                    {t('scheduleNext', { at: stamp(next) })}
                  </Label>
                )}
              </Card>
              {!!collisions.length && (
                <Card tint={C.pale}>
                  <Label bold color={C.brown}>
                    {t('scheduleOverlap')}
                  </Label>
                  {collisions.map((c) => (
                    <View key={c.id}>
                      <Label bold>{c.name}</Label>
                      <Label size={16}>
                        {c.days.length === 7 ? t('daily') : c.days.map((d) => t(weekdays[d])).join(', ')}
                      </Label>
                      <Label size={17}>{c.times.map(timeLabel).join(' · ')}</Label>
                    </View>
                  ))}
                </Card>
              )}
              {initial && (draft.name !== initial.name || draft.dosage !== initial.dosage) && (
                <Notice text={t('scheduleReset')} />
              )}
              {source && (
                <>
                  <Notice text={t('rxPilot')} />
                  <Label bold>{t('courseConsent')}</Label>
                  {(!next || Date.parse(next) <= Date.now()) && <Notice text={t('courseTimes')} />}
                </>
              )}
              <Button
                title={t(source ? 'courseApprove' : 'scheduleConfirm')}
                disabled={!!source && (!next || Date.parse(next) <= Date.now())}
                onPress={() => commit(false)}
              />
            </>
          )}
          <Button title={t('back')} kind="outline" onPress={() => setSheet(null)} />
        </Sheet>
      )}
      {sheet === 'archive' && initial && (
        <Sheet title={t('archive')} onClose={() => setSheet(null)}>
          <Label>{t('archiveConfirm', { name: initial.name })}</Label>
          <ScheduleSummary med={initial} />
          <Label size={17}>{t('scheduleArchiveHint')}</Label>
          <Button title={t('archive')} kind="danger" icon={Archive} onPress={() => commit(true)} />
          <Button title={t('cancel')} kind="outline" onPress={() => setSheet(null)} />
        </Sheet>
      )}
    </View>
  );
}
