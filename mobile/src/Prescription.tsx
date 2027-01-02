import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Field, Label, Notice } from './ui';
import { C } from './theme/tokens';
import { useApp } from './state';
import {
  fields,
  keys,
  emptyLine,
  complete,
  duplicate,
  type MedicineLine,
} from './services/prescription';

export function Prescription({
  rows,
  edit,
  remove,
  action,
}: {
  rows: MedicineLine[];
  action?: (index: number) => React.ReactNode;
  edit?: (i: number) => void;
  remove?: (i: number) => void;
}) {
  const { t } = useApp();
  if (!rows.length) return null;
  return (
    <View style={{ gap: 12 }}>
      <Label heavy color={C.teal}>
        {t('rxTitle')}
      </Label>
      <Notice text={t('rxPilot')} />
      {rows.map((line, i) => (
        <Card key={i} tint={C.soft}>
          <Label heavy>
            {i + 1}. {line.name} · {line.strength}
          </Label>
          {keys.slice(2).map((k) =>
            line[k] ? (
              <View key={k} style={{ gap: 2 }}>
                <Label size={15} bold color={C.teal}>
                  {t(fields[k][0])}
                </Label>
                <Label size={17}>{line[k]}</Label>
              </View>
            ) : null,
          )}
          {action?.(i)}
          {edit && <Button kind="outline" title={t('edit')} onPress={() => edit(i)} />}
          {remove && <Button kind="plain" title={t('remove')} onPress={() => remove(i)} />}
        </Card>
      ))}
    </View>
  );
}

export function EditLine({
  rows,
  index,
  save,
}: {
  rows: MedicineLine[];
  index: number;
  save: (v: MedicineLine) => void;
}) {
  const { t } = useApp();
  const [line, write] = useState(rows[index] ?? emptyLine);
  const conflict = duplicate(rows, line, index);
  return (
    <>
      <Notice text={t('rxPilot')} />
      {keys.map((k) => (
        <Field
          key={k}
          label={t(fields[k][0])}
          maxLength={fields[k][1]}
          value={line[k]}
          onChangeText={(s) => write((old) => ({ ...old, [k]: s }))}
          autoCorrect={false}
          multiline={k === 'instructions'}
        />
      ))}
      {conflict && <Notice text={t('rxDuplicate')} />}
      <Button
        title={t('save')}
        disabled={!complete(line) || conflict}
        onPress={() => {
          const row = { ...line };
          for (const k of keys) row[k] = row[k].trim();
          save(row);
        }}
      />
    </>
  );
}
