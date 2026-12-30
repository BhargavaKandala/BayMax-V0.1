import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Polyline, G } from 'react-native-svg';
import { useApp } from './state';
import { Card, Label, Button, Row, Chip, Field, Notice, Sheet } from './ui';
import { C } from './theme/tokens';
import { set, stored } from './services/apiClient';

export const kinds = ['BP', 'GLUCOSE', 'PULSE'] as const;
export type Kind = (typeof kinds)[number];
export type DoctorIdentity = {
  registry_paused?: boolean;
  id: string;
  full_name: string;
  council: string;
  registration: string;
  expires_at: string;
};
export function Registration({ doctor }: { doctor: DoctorIdentity }) {
  const { t } = useApp();
  return (
    <View style={{ gap: 5 }}>
      <Label bold color={C.teal}>
        {t(doctor.registry_paused ? 'registryHold' : 'verifiedDoctor')}
      </Label>
      <Label bold>{doctor.full_name}</Label>
      <Label size={16}>
        {doctor.council} · {doctor.registration}
      </Label>
      <Label size={16}>
        {t('validUntil')} · {stamp(doctor.expires_at)}
      </Label>
    </View>
  );
}
export const units = { BP: 'mmHg', GLUCOSE: 'mg/dL', PULSE: 'bpm' };
export type Reading = {
  id: string;
  kind: Kind;
  value: number;
  diastolic: number | null;
  measured_at: string;
};
export const numberText = (s: string) =>
  s.replace(/[०-९০-৯௦-௯౦-౯]/g, (c) => String((c.charCodeAt(0) & 15) - 6));
export function stamp(iso: string, compact = false) {
  const local = new Date(Date.parse(iso) + 330 * 60000).toISOString();
  return (
    local.slice(8, 10) +
    '/' +
    local.slice(5, 7) +
    (compact ? '' : '/' + local.slice(0, 4)) +
    ' · ' +
    local.slice(11, 16) +
    (compact ? '' : ' IST')
  );
}
export function Picker({ kind, pick }: { kind: Kind; pick: (kind: Kind) => void }) {
  const { t } = useApp();
  return (
    <Row wrap>
      {kinds.map((k) => (
        <Chip key={k} selected={k === kind} title={t(k)} onPress={() => pick(k)} />
      ))}
    </Row>
  );
}
function Graph({ items }: { items: Reading[] }) {
  const { t } = useApp();
  const data = items.slice(0, 10).reverse();
  const bp = data[0].kind === 'BP';
  const all = data.flatMap((r) => (r.diastolic ? [r.value, r.diastolic] : [r.value]));
  const min = Math.min(...all),
    max = Math.max(...all);
  return (
    <View style={{ gap: 8 }}>
      <Label bold size={16}>
        {t('trend')}
      </Label>
      {bp && (
        <Row wrap>
          <Label size={15} color={C.teal}>
            {t('upper')}
          </Label>
          <Label size={15} color={C.red}>
            {t('lower')}
          </Label>
        </Row>
      )}
      <Svg width="100%" height={96} viewBox="0 0 300 96">
        {(['value', 'diastolic'] as const).map((key) => {
          if (key === 'diastolic' && !bp) return null;
          const color = key === 'value' ? C.teal : C.red;
          const points = data.map((r, i) => [
            8 + (284 * i) / (data.length - 1),
            max === min ? 48 : 86 - (76 * (r[key]! - min)) / (max - min),
          ]);
          return (
            <G key={key}>
              <Polyline
                points={points.map((p) => p.join(',')).join(' ')}
                stroke={color}
                strokeWidth={3}
                fill="none"
              />
              {points.map(([x, y], i) => (
                <Circle key={i} cx={x} cy={y} r={4} fill={color} />
              ))}
            </G>
          );
        })}
      </Svg>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
        }}
      >
        {[data[0], data[data.length - 1]].map((r) => (
          <View key={r.id}>
            <Label size={15} color={C.muted}>
              {stamp(r.measured_at, true)}
            </Label>
            <Label bold size={16}>
              {r.value}
              {r.diastolic ? '/' + r.diastolic : ''} {units[r.kind]}
            </Label>
          </View>
        ))}
      </View>
    </View>
  );
}
export function Readings({
  items,
  kind,
  remove,
}: {
  items: Reading[];
  kind: Kind;
  remove?: (id: string) => Promise<void>;
}) {
  const { t, user } = useApp();
  const key = 'range.' + user?.id + '.' + kind;
  const [limits, save] = useState<string[]>(() => (remove ? stored(key, []) : []));
  const [edit, change] = useState<string[] | null>(null);
  const [pending, confirm] = useState('');
  const [limit, more] = useState(10);
  const [invalid, fail] = useState(false);
  const rows = items.filter((r) => r.kind === kind);
  const names: (Kind | 'upper' | 'lower')[] = kind === 'BP' ? ['upper', 'lower'] : [kind];
  function apply() {
    if (!edit) return;
    if (
      names.some(
        (_, i) =>
          !/^\d{1,4}$/.test(edit[i * 2] || '') ||
          !/^\d{1,4}$/.test(edit[i * 2 + 1] || '') ||
          +edit[i * 2] <= 0 ||
          +edit[i * 2] >= +edit[i * 2 + 1],
      )
    )
      return fail(true);
    set(key, JSON.stringify(edit));
    save(edit);
    change(null);
  }
  return (
    <>
      {remove && (
        <Button
          kind="plain"
          title={t('myRange')}
          onPress={() => {
            fail(false);
            change([...limits]);
          }}
        />
      )}
      {edit && (
        <Sheet title={t('myRange')} onClose={() => change(null)}>
          <Label>{t('rangeHint')}</Label>
          {names.map((name, i) => (
            <View key={name} style={{ gap: 8 }}>
              <Label bold>
                {t(name)} · {units[kind]}
              </Label>
              <Row>
                {(['minimum', 'maximum'] as const).map((label, j) => (
                  <View key={label} style={{ flex: 1 }}>
                    <Field
                      label={t(label)}
                      keyboardType="number-pad"
                      maxLength={4}
                      value={edit[i * 2 + j] || ''}
                      onChangeText={(v) => {
                        const next = [...edit];
                        next[i * 2 + j] = numberText(v);
                        change(next);
                      }}
                    />
                  </View>
                ))}
              </Row>
            </View>
          ))}
          {invalid && <Notice text={t('required')} />}
          <Button title={t('save')} onPress={apply} />
          {limits.length > 0 && (
            <Button
              kind="plain"
              title={t('remove')}
              onPress={() => {
                set(key, '[]');
                save([]);
                change(null);
              }}
            />
          )}
        </Sheet>
      )}
      {remove && rows.length > 1 && <Graph items={rows} />}
      {!rows.length && <Label>{t('noReadings')}</Label>}
      {rows.slice(0, limit).map((r) => {
        const outside =
          limits.length > 0 &&
          [r.value, r.diastolic].some(
            (n, i) => n !== null && (n < +limits[i * 2] || n > +limits[i * 2 + 1]),
          );
        return (
          <Card key={r.id} tint={outside ? C.pale : C.white}>
            <Label heavy size={23}>
              {r.value}
              {r.diastolic ? '/' + r.diastolic : ''} {units[kind]}
            </Label>
            <Label size={16}>{stamp(r.measured_at)}</Label>
            {outside && (
              <Label bold color={C.brown}>
                {t('outsideRange')}
              </Label>
            )}
            {remove &&
              (pending !== r.id ? (
                <Button kind="plain" title={t('remove')} onPress={() => confirm(r.id)} />
              ) : (
                <>
                  <Button kind="danger" title={t('deleteReading')} onPress={() => void remove(r.id)} />
                  <Button kind="plain" title={t('cancel')} onPress={() => confirm('')} />
                </>
              ))}
          </Card>
        );
      })}
      {rows.length > limit && (
        <Button kind="outline" title={t('showMore')} onPress={() => more((n) => n + 10)} />
      )}
    </>
  );
}
