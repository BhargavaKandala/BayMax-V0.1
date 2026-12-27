import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Bell } from 'lucide-react-native';
import { useApp } from '@/state';
import { Page, Card, Row, Button, Label, Chip, Notice, Field } from '@/ui';
import { type Link, api } from '@/services/apiClient';
import { useLinks } from '@/family';
import { HelpCards } from '@/Help';
import { AlertHistory } from '@/AlertHistory';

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
  const [settings, toggle] = useState(false);
  return (
    <Page title={t('alerts')} back={() => router.replace('/dashboard')}>
      <HelpCards />
      {!!links?.length && (
        <Button
          kind="soft"
          icon={Bell}
          title={t(settings ? 'alertHistory' : 'settings')}
          onPress={() => toggle(!settings)}
        />
      )}
      {settings && links?.length ? (
        links.map((l) => <Preferences key={l.link_id} link={l} />)
      ) : (
        <AlertHistory />
      )}
    </Page>
  );
}
