import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Eye, FileDown, FileX, Pill, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-react-native';
import { api } from './services/apiClient';
import { useApp } from './state';
import { C } from './theme/tokens';
import { Button, Card, Label, Notice, Page } from './ui';
import { Kind, stamp } from './Vitals';

const events = {
  APPROVED: ['shareStarted', ShieldCheck, C.teal, C.mint],
  APPROVED_PDF: ['shareStarted', ShieldCheck, C.teal, C.mint],
  VIEW: ['firstAccess', Eye, C.navy, C.bg],
  PDF: ['pdfIssued', FileDown, C.teal, C.mint],
  PDF_OFF: ['pdfStopped', FileX, C.brown, C.pale],
  DOSES_OFF: ['dosesStopped', Pill, C.brown, C.pale],
  REVOKED: ['sharingEnded', ShieldOff, C.red, C.rose],
  REPLACED: ['shareReplaced', RefreshCw, C.navy, C.bg],
} as const;
type Entry = {
  id: string;
  event: keyof typeof events;
  at: string;
  days: number | null;
  full_name: string;
  registration: string;
  council: string;
  include_doses: boolean;
  vital_kinds: Kind[];
  expires_at: string;
};
type Result = { items: Entry[]; more: boolean };

function ActivityCard({ item }: { item: Entry }) {
  const { t } = useApp();
  const [title, Icon, color, backgroundColor] = events[item.event];
  const approval = item.event === 'APPROVED' || item.event === 'APPROVED_PDF';
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ padding: 10, borderRadius: 14, backgroundColor }}>
          <Icon size={24} color={color} />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Label bold color={color}>
            {t(title)}
          </Label>
          <Label size={16} color={C.muted}>
            {stamp(item.at)}
          </Label>
        </View>
      </View>
      <View style={{ gap: 4 }}>
        <Label bold>{item.full_name}</Label>
        <Label size={16} color={C.muted}>
          {item.council} · {item.registration}
        </Label>
      </View>
      {(approval || item.event === 'PDF' || item.event === 'VIEW') && (
        <>
          {item.vital_kinds && <Label>{item.vital_kinds.map((k) => t(k)).join(' · ')}</Label>}
          <Label size={18}>
            {item.days ? t('daysWindow', { n: item.days }) + ' · ' : ''}
            {t(item.include_doses ? 'withDoses' : 'vitalsOnly')}
            {approval && ' · ' + t(item.event === 'APPROVED_PDF' ? 'pdfAllowed' : 'viewOnly')}
          </Label>
          {approval && item.expires_at && (
            <Label size={16} color={C.muted}>
              {t('expires')} · {stamp(item.expires_at)}
            </Label>
          )}
        </>
      )}
    </Card>
  );
}

export function DoctorActivity({ back }: { back: () => void }) {
  const { t } = useApp();
  const [result, show] = useState<Result | null>(null);
  const [busy, wait] = useState(true);
  const [error, fail] = useState(false);
  const [page, request] = useState<{ before?: string }>({});
  useFocusEffect(
    useCallback(() => {
      let live = true;
      wait(true);
      fail(false);
      if (!page.before) show(null);
      const query = page.before ? '?before=' + encodeURIComponent(page.before) : '';
      api<Result>('/doctor/activity' + query)
        .then((res) => {
          if (live)
            show((old) => {
              if (!page.before || !old) return res;
              const end = old.items.findIndex((entry) => entry.id === page.before);
              return { items: [...old.items.slice(0, end + 1), ...res.items], more: res.more };
            });
        })
        .catch(() => {
          if (live) {
            fail(true);
            show(null);
          }
        })
        .finally(() => {
          if (live) wait(false);
        });
      return () => {
        live = false;
      };
    }, [page]),
  );
  return (
    <Page title={t('doctorHistory')} sub={t('historyWindow')} back={back}>
      <Label size={18} color={C.muted}>
        {t('activityHint')}
      </Label>
      <Button
        kind="outline"
        title={t(error ? 'retry' : 'refresh')}
        disabled={busy}
        onPress={() => request({})}
      />
      {error && <Notice text={t('onlineRequired')} />}
      {result?.items.length === 0 && <Label>{t('noActivity')}</Label>}
      {result?.items.map((item) => (
        <ActivityCard key={item.id} item={item} />
      ))}
      {busy ? (
        <Label>{t('loading')}</Label>
      ) : (
        result?.more && (
          <Button
            title={t('showMore')}
            onPress={() => request({ before: result.items[result.items.length - 1].id })}
          />
        )
      )}
    </Page>
  );
}
