import React, { useState, useCallback } from 'react';
import { View, Linking, Pressable } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import {
  Bell,
  Settings,
  Plus,
  HeartHandshake,
  Phone,
  RefreshCw,
  Pill,
  BellRing,
  UsersRound,
} from 'lucide-react-native';
import { Button, Label, Page, Row, Card, Sheet, Field, Notice, Progress, Chip } from '@/ui';
import { Badge } from '@/Doses';
import { useApp } from '@/state';
import { C } from '@/theme/tokens';
import { languages } from '@/i18n';
import { useLinks } from '@/family';
import { api, type Link, set } from '@/services/apiClient';
import { type Dose, type Food, timeLabel, clock } from '@/db/repository';
import { syncNow } from '@/db/syncEngine';
import { AlarmPrompt } from '@/Circle';
import { HelpCards } from '@/Help';
import { WeeklyReport } from '@/WeeklyReport';
import { MedicineSupply } from '@/Stock';
import { ScheduleHistory } from '@/ScheduleHistory';
import { SyncedInteractions } from '@/Interactions';
import { PharmacyButton } from '@/Pharmacies';

type Slot = {
  medication_id: string;
  med_name: string;
  dosage: string;
  food_instruction: Food;
  time: string;
  status: Dose['status'];
  taken_at: string | null;
  snoozed_until: string | null;
};
type Summary = { adherence_pct: number; doses: Slot[] };
function JoinForm({ onJoin }: { onJoin: (v: Link) => void }) {
  const { t, invite, setInvite } = useApp();
  const [code, edit] = useState(invite),
    [relation, update] = useState('');
  const [busy, wait] = useState(false),
    [error, fail] = useState('');
  async function join() {
    if (!/^\d{6}$/.test(code) || !relation.trim()) return fail(t('required'));
    wait(true);
    try {
      const link = await api<Link>('/care-links/join', {
        invite_code: code,
        relationship: relation.trim(),
      });
      setInvite('');
      set('invite', '');
      void syncNow();
      onJoin(link);
    } catch {
      fail(t('codeError'));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Label color={C.muted}>{t('joinHint')}</Label>
      <Field
        label={t('inviteCode')}
        keyboardType="number-pad"
        maxLength={6}
        value={code}
        onChangeText={(v) => edit(v.replace(/\D/g, ''))}
      />
      <Field label={t('relationship')} value={relation} onChangeText={update} maxLength={40} />
      <Notice text={error} />
      <Button title={t('join')} loading={busy} icon={HeartHandshake} onPress={join} />
    </>
  );
}
function Board({ link }: { link: Link }) {
  const { t } = useApp();
  const elder = link.elder_profile;
  const [info, update] = useState<Summary | null>(null),
    [error, fail] = useState(false);
  const [message, show] = useState(''),
    [busy, wait] = useState(false),
    [version, refresh] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const read = () =>
        api<Summary>('/elders/' + elder.id + '/today')
          .then((r) => {
            if (active) {
              update(r);
              fail(false);
            }
          })
          .catch(() => {
            if (active) fail(true);
          });
      void read();
      const timer = setInterval(read, 12000);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [elder.id, version]),
  );
  const slot =
    info?.doses.find((d) => d.status === 'MISSED') || info?.doses.find((d) => d.status === 'PENDING');
  async function nudge() {
    if (!slot) return;
    wait(true);
    try {
      const result = await api<{ status: string }>('/elders/' + elder.id + '/nudge', {
        medication_id: slot.medication_id,
        scheduled_time: slot.time,
      });
      show(t(result.status === 'NUDGE_SENT' ? 'nudgeSent' : 'nudgeQueued'));
    } catch {
      show(t('error'));
    } finally {
      wait(false);
      refresh((v) => v + 1);
    }
  }
  return (
    <>
      <Card tint={C.navy}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Label heavy size={26} color="white">
              {elder.full_name}
            </Label>
            <Label color={C.mint}>
              {languages.find((l) => l.code === elder.preferred_language)?.name} · {elder.phone_number}
            </Label>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('refresh')}
            style={{ minHeight: 48, width: 48, alignItems: 'center', justifyContent: 'center' }}
            onPress={() => refresh((v) => v + 1)}
          >
            <RefreshCw size={24} color="white" />
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Label color="white">{t('adherence')}</Label>
          <Label color="white" heavy size={24}>
            {info && info.doses.length ? info.adherence_pct + '%' : '—'}
          </Label>
        </View>
        <Progress pct={info?.adherence_pct ?? 0} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <View style={{ flexGrow: 1 }}>
            <Button
              kind="soft"
              title={t('call')}
              icon={Phone}
              onPress={() => {
                Linking.openURL('tel:' + elder.phone_number).catch(() => show(elder.phone_number));
              }}
            />
          </View>
          <View style={{ flexGrow: 2 }}>
            <Button
              kind="outline"
              title={t('nudge')}
              icon={BellRing}
              onPress={nudge}
              disabled={!slot || error}
              loading={busy}
            />
          </View>
        </View>
      </Card>
      {error && <Notice text={t('onlineRequired')} />}
      <Notice good={message !== t('error')} text={message} />
      <WeeklyReport link={link} version={version} />
      <MedicineSupply elderId={elder.id} canEdit={link.can_edit_schedule} />
      {!link.can_edit_schedule && <SyncedInteractions elderId={elder.id} />}
      {!link.can_edit_schedule && <ScheduleHistory elderId={elder.id} />}
      <PharmacyButton />
      <Label heavy size={21}>
        {t('schedule')}
      </Label>
      {!info && !error && <Label>{t('loading')}</Label>}
      {info && !info.doses.length && <Label>{t('empty')}</Label>}
      {info?.doses.map((d) => (
        <Card key={d.medication_id + d.time}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <Label bold color={C.teal}>
              {timeLabel(d.time)}
            </Label>
            <Badge status={d.status} at={d.taken_at} />
          </View>
          <Label heavy size={20}>
            {d.med_name}
          </Label>
          <Label color={C.muted}>
            {d.dosage} · {t(d.food_instruction)}
          </Label>
          {d.snoozed_until && d.status === 'SNOOZED' && (
            <Label color={C.brown}>
              {t('snoozedUntil', { time: timeLabel(clock(d.snoozed_until)) })}
            </Label>
          )}
        </Card>
      ))}
      {link.can_edit_schedule && (
        <Button
          title={t('manage')}
          icon={Pill}
          kind="outline"
          onPress={() => router.push({ pathname: '/schedule-editor', params: { id: elder.id } })}
        />
      )}
    </>
  );
}
export default function Dashboard() {
  const { t, invite } = useApp();
  const { links, error, reload } = useLinks();
  const [selected, choose] = useState(''),
    [adding, open] = useState(!!invite);
  const active = links?.find((l) => l.link_id === selected) || links?.[0];
  function joined(link: Link) {
    choose(link.link_id);
    open(false);
    reload();
  }
  return (
    <Page
      title={t('dashboard')}
      top={
        <Row>
          <Pressable
            accessibilityLabel={t('alerts')}
            accessibilityRole="button"
            style={{ padding: 12 }}
            onPress={() => router.push('/alerts')}
          >
            <Bell color={C.teal} />
          </Pressable>
          <Pressable
            accessibilityLabel={t('settings')}
            accessibilityRole="button"
            style={{ padding: 12 }}
            onPress={() => router.push('/preferences')}
          >
            <Settings color={C.teal} />
          </Pressable>
        </Row>
      }
    >
      {error && (
        <>
          <Notice text={t('onlineRequired')} />
          <Button title={t('retry')} onPress={reload} />
        </>
      )}
      <HelpCards />
      {!links && !error && <Label>{t('loading')}</Label>}
      {links && !links.length && (
        <Card>
          <UsersRound size={42} color={C.teal} />
          <Label size={21} heavy>
            {t('addElder')}
          </Label>
          <JoinForm onJoin={joined} />
        </Card>
      )}
      {links && active && (
        <>
          {links.length > 1 && (
            <Row wrap>
              {links.map((l) => (
                <Chip
                  title={l.elder_profile.full_name}
                  selected={l.link_id === active.link_id}
                  key={l.link_id}
                  onPress={() => choose(l.link_id)}
                />
              ))}
            </Row>
          )}
          <Board key={active.link_id} link={active} />
          {links.length < 5 && (
            <Button kind="plain" title={t('addElder')} icon={Plus} onPress={() => open(true)} />
          )}
          {adding && (
            <Sheet title={t('addElder')} onClose={() => open(false)}>
              <JoinForm onJoin={joined} />
            </Sheet>
          )}
          <AlarmPrompt />
        </>
      )}
    </Page>
  );
}
