import React, { useEffect, useState } from 'react';
import { View, Linking } from 'react-native';
import { router } from 'expo-router';
import { Phone, Bell } from 'lucide-react-native';
import { useApp } from '@/state';
import { Page, Card, Row, Button, Label, Chip, Notice, Field } from '@/ui';
import { C } from '@/theme/tokens';
import { type Link, api } from '@/services/apiClient';
import { useLinks } from '@/family';
import { HelpCards } from '@/Help';
import { timeLabel } from '@/db/repository';

type Alert = {
  id: string;
  phone_number: string;
  elder_name: string;
  med_name: string;
  scheduled_date: string;
  scheduled_time: string;
};
function Preferences({ link }: { link: Link }) {
  const { t } = useApp();
  const [notify, setNotify] = useState(link.notify_missed_dose);
  const [quiet, toggle] = useState(!!link.quiet_hours_start);
  const [start, from] = useState(link.quiet_hours_start || '22:00'),
    [end, to] = useState(link.quiet_hours_end || '06:00');
  const [message, show] = useState(''),
    [busy, wait] = useState(false);
  async function save() {
    if (quiet && (start === end || ![start, end].every((s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s))))
      return show(t('invalidTime'));
    wait(true);
    try {
      await api(
        '/care-links/' + link.link_id,
        {
          notify_missed_dose: notify,
          quiet_hours_start: quiet ? start : null,
          quiet_hours_end: quiet ? end : null,
        },
        'PATCH',
      );
      show(t('saved'));
    } catch {
      show(t('error'));
    } finally {
      wait(false);
    }
  }
  return (
    <Card>
      <Label bold size={20}>
        {link.elder_profile.full_name}
      </Label>
      <Row wrap>
        <Chip title={t('missedAlerts')} selected={notify} onPress={() => setNotify(!notify)} />
        <Chip title={t('quietHours')} selected={quiet} onPress={() => toggle(!quiet)} />
      </Row>
      {quiet && (
        <>
          <Label>{t('timeFormat')}</Label>
          <Row>
            <View style={{ flex: 1 }}>
              <Field value={start} onChangeText={from} label={t('start')} />
            </View>
            <View style={{ flex: 1 }}>
              <Field value={end} onChangeText={to} label={t('end')} />
            </View>
          </Row>
        </>
      )}
      <Button kind="soft" title={t('save')} onPress={save} loading={busy} />
      <Notice good={message === t('saved')} text={message} />
    </Card>
  );
}
export default function Alerts() {
  const { t } = useApp();
  const { links } = useLinks();
  const [alerts, setAlerts] = useState<Alert[] | null>(null),
    [error, fail] = useState(false);
  useEffect(() => {
    const refresh = () =>
      api<{ alerts: Alert[] }>('/alerts')
        .then((r) => {
          setAlerts(r.alerts);
          fail(false);
        })
        .catch(() => fail(true));
    void refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Page title={t('alerts')} back={() => router.replace('/dashboard')}>
      <HelpCards />
      {error && <Notice text={t('onlineRequired')} />}
      {alerts && !alerts.length && <Label>{t('noAlerts')}</Label>}
      {alerts?.map((a) => (
        <Card key={a.id}>
          <Label color={C.red} bold>
            {a.scheduled_date}
          </Label>
          <Label>
            {t('missedMessage', {
              name: a.elder_name,
              medicine: a.med_name,
              time: timeLabel(a.scheduled_time),
            })}
          </Label>
          <Button
            kind="outline"
            title={t('call') + ' ' + a.elder_name}
            icon={Phone}
            onPress={() => Linking.openURL('tel:' + a.phone_number).catch(() => fail(true))}
          />
        </Card>
      ))}
      {!!links?.length && (
        <Row>
          <Bell color={C.teal} />
          <Label size={21} heavy>
            {t('settings')}
          </Label>
        </Row>
      )}
      {links?.map((l) => (
        <Preferences key={l.link_id} link={l} />
      ))}
    </Page>
  );
}
