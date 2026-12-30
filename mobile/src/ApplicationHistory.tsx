import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { History } from 'lucide-react-native';
import { useApp } from './state';
import { C } from './theme/tokens';
import { Button, Label, Notice, Sheet } from './ui';
import { api } from './services/apiClient';
import { stamp } from './Vitals';
import { type Correction, correctionLabels } from './DoctorApplication';

const labels = {
  PENDING: 'reviewPending',
  CORRECTION: 'correctionNeeded',
  REPLACED: 'applicationReplaced',
  WITHDRAWN: 'applicationWithdrawn',
  EXPIRED: 'applicationExpired',
  VERIFIED: 'verifiedDoctor',
  ON_HOLD: 'registryHold',
  REJECTED: 'applicationRejected',
  REVOKED: 'applicationRevoked',
} as const;
type Item = {
  status: keyof typeof labels;
  submitted_at: string;
  council: string;
  registration: string;
  registry: 'DOCTRACE' | 'EXPORT' | null;
  correction_field: Correction | null;
};

function Entries() {
  const { t } = useApp();
  const [items, show] = useState<Item[] | null>(null);
  const [error, fail] = useState(false);
  useEffect(() => {
    let live = true;
    api<{ items: Item[] }>('/doctor/credential/history')
      .then((data) => {
        if (live) show(data.items);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, []);
  if (error) return <Notice text={t('error')} />;
  if (!items) return <Label>{t('loading')}</Label>;
  return (
    <>
      <Label size={16} color={C.muted}>
        {t('recentApplications')}
      </Label>
      {items.map((item, index) => (
        <View key={index} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 14, gap: 6 }}>
          <Label
            bold
            color={item.status === 'CORRECTION' ? C.brown : item.status === 'VERIFIED' ? C.teal : C.navy}
          >
            {t(labels[item.status])}
          </Label>
          <Label size={16}>
            {item.council} · {item.registration}
          </Label>
          {item.correction_field && (
            <Label size={16} color={C.brown}>
              {t('fieldFlagged')} · {t(correctionLabels[item.correction_field])}
            </Label>
          )}
          <Label size={15} color={C.muted}>
            {item.registry === 'DOCTRACE'
              ? 'DocTrace'
              : t(item.registry === 'EXPORT' ? 'exportCheck' : 'manualReview')}
          </Label>
          <Label size={15} color={C.muted}>
            {stamp(item.submitted_at)}
          </Label>
        </View>
      ))}
    </>
  );
}

export function ApplicationHistory() {
  const { t } = useApp();
  const [visible, open] = useState(false);
  return (
    <>
      <Button title={t('applicationHistory')} kind="outline" icon={History} onPress={() => open(true)} />
      {visible && (
        <Sheet title={t('applicationHistory')} onClose={() => open(false)}>
          <Entries />
        </Sheet>
      )}
    </>
  );
}
