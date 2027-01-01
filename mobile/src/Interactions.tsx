import { useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { ExternalLink, ShieldAlert, TriangleAlert } from 'lucide-react-native';
import { useApp } from './state';
import { Button, Card, Label, Notice, Row, Sheet } from './ui';
import { C } from './theme/tokens';
import type { Key } from './i18n';
import { api } from './services/apiClient';
import {
  citation,
  syncedScreen,
  type Warning,
  type Screening,
  type SyncedCheck,
} from './services/interactions';

const levels = { contra: 'ddiContra', avoid: 'ddiAvoid', review: 'ddiReview' } as const;

function Pair({ item }: { item: Warning }) {
  const { t } = useApp();
  const [failed, fail] = useState(false);
  const source = citation(item);
  const review = item.level === 'review';
  const color = review ? C.brown : C.red;
  return (
    <Card tint={review ? C.pale : C.rose}>
      <Row>
        <TriangleAlert size={24} color={color} />
        <Label bold color={color} size={17}>
          {t(levels[item.level as keyof typeof levels])}
        </Label>
      </Row>
      <Label heavy size={21}>
        {item.drug} + {item.partner}
      </Label>
      <Label>{t(item.effect as Key, { drug: item.drug, partner: item.partner })}</Label>
      <Button
        kind="outline"
        title={'DailyMed §' + item.section + ' · v' + source.version}
        icon={ExternalLink}
        onPress={() => {
          fail(false);
          void Linking.openURL(source.url).catch(() => fail(true));
        }}
      />
      {failed && <Notice text={t('error')} />}
    </Card>
  );
}

export function Findings({ result }: { result: Screening }) {
  const { t } = useApp();
  return (
    <View style={{ gap: 12 }}>
      {result.warnings.map((item) => (
        <Pair key={item.drug + '/' + item.partner} item={item} />
      ))}
      <Label bold>{t(result.warnings.length ? 'ddiAction' : 'ddiNone')}</Label>
      {!!result.unmatched && (
        <Label color={C.brown} bold>
          {t('ddiUnknown', { n: result.unmatched })}
        </Label>
      )}
      <Label size={17} color={C.muted}>
        {t('ddiLimit')}
      </Label>
    </View>
  );
}

export function InteractionReview({ result }: { result: Screening }) {
  const { t } = useApp();
  const [open, show] = useState(false);
  const n = result.warnings.length;
  return (
    <>
      <Button
        title={n ? t('ddiCount', { n }) : t('ddiTitle')}
        kind={n ? 'danger' : 'outline'}
        icon={ShieldAlert}
        onPress={() => show(true)}
      />
      {open && (
        <Sheet title={t('ddiTitle')} onClose={() => show(false)}>
          <Findings result={result} />
          <Button title={t('done')} onPress={() => show(false)} />
        </Sheet>
      )}
    </>
  );
}

// A read-only caregiver must have an active care link when viewing the synced check.
function SyncedFindings({ elderId }: { elderId: string }) {
  const { t } = useApp();
  const [result, set] = useState<Screening | null>(null);
  const [failed, fail] = useState(false);
  useEffect(() => {
    let active = true;
    let request = 0;
    async function refresh() {
      const id = ++request;
      if (AppState.currentState !== 'active') {
        set(null);
        return;
      }
      try {
        const response = await api<SyncedCheck>('/elders/' + elderId + '/interactions');
        if (active && id === request) {
          set(syncedScreen(response));
          fail(false);
        }
      } catch {
        if (active && id === request) {
          set(null);
          fail(true);
        }
      }
    }
    void refresh();
    const timer = setInterval(refresh, 15000);
    const sub = AppState.addEventListener('change', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [elderId]);
  if (result) return <Findings result={result} />;
  return failed ? <Notice text={t('error')} /> : <Label>{t('loading')}</Label>;
}

export function SyncedInteractions({ elderId }: { elderId: string }) {
  const { t } = useApp();
  const [open, show] = useState(false);
  return (
    <>
      <Button title={t('ddiTitle')} kind="outline" icon={ShieldAlert} onPress={() => show(true)} />
      {open && (
        <Sheet title={t('ddiTitle')} onClose={() => show(false)}>
          <SyncedFindings key={elderId} elderId={elderId} />
          <Button title={t('done')} onPress={() => show(false)} />
        </Sheet>
      )}
    </>
  );
}
