import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, Share, Text, View } from 'react-native';
import { Share2, RefreshCw, BellRing } from 'lucide-react-native';
import { api, type User, get, set } from './services/apiClient';
import { hasAlarmPermission, requestAlarmPermission } from './services/alarmScheduler';
import { Button, Label, Card, Notice } from './ui';
import { useApp } from './state';
import { C, fonts } from './theme/tokens';

export function AlarmPrompt({ settings = false }: { settings?: boolean }) {
  const { t, user, family } = useApp();
  const key = 'reminders.' + user?.id;
  const [state, update] = useState(get(key));
  useEffect(() => {
    if (!user || (state !== 'yes' && state !== 'denied')) return;
    // Permission dialogs and Android's exact-alarm panel can return before
    // the user changes the setting. Read the real setting again on resume.
    let active = true;
    let check = 0;
    async function recheck() {
      const attempt = ++check;
      try {
        const next = (await hasAlarmPermission(family)) ? 'yes' : 'denied';
        if (active && attempt === check && next !== state) {
          set(key, next);
          update(next);
        }
      } catch {
        // Keep the previous choice until the OS can report permissions.
      }
    }
    void recheck();
    const listener = AppState.addEventListener('change', (value) => {
      if (value === 'active') void recheck();
    });
    return () => {
      active = false;
      listener.remove();
    };
  }, [key, family, state]);
  function mark(s: string) {
    set(key, s);
    update(s);
  }
  if (state && !settings) return state === 'denied' ? <Notice text={t('alarmOff')} /> : null;
  return (
    <Card tint={C.soft}>
      <Label bold>{t(family ? 'missedAlerts' : 'allowAlarms')}</Label>
      {!family && <Label>{t('alarmHint')}</Label>}
      {settings && state === 'denied' && <Notice text={t('alarmOff')} />}
      <Button
        icon={BellRing}
        title={t(state === 'yes' ? 'done' : 'allow')}
        kind="outline"
        onPress={async () => mark((await requestAlarmPermission()) ? 'yes' : 'denied')}
      />
      {!settings && <Button title={t('later')} kind="plain" onPress={() => mark('later')} />}
    </Card>
  );
}
export function Invite({ rotate = false }: { rotate?: boolean }) {
  const { t, user, saveUser } = useApp();
  const [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const code = user?.invite_code || '';
  async function share() {
    const message = t('inviteMessage', { code }) + ' medsociete://join?code=' + code;
    try {
      if (Platform.OS === 'web' && navigator.share) await navigator.share({ text: message });
      else if (Platform.OS === 'web' && navigator.clipboard) {
        await navigator.clipboard.writeText(message);
        fail(t('copied'));
      } else if (user?.emergency_contact)
        await Linking.openURL('sms:' + user.emergency_contact + '?body=' + encodeURIComponent(message));
      else await Share.share({ message });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') fail(t('error'));
    }
  }
  async function renew() {
    wait(true);
    fail('');
    try {
      saveUser((await api<{ user: User }>('/profiles/rotate-invite', {})).user);
    } catch {
      fail(t('error'));
    } finally {
      wait(false);
    }
  }
  return (
    <Card>
      <Label color={C.teal} bold center>
        {t('inviteCode')}
      </Label>
      <Text
        selectable
        style={{
          textAlign: 'center',
          fontFamily: fonts.heavy,
          fontSize: 40,
          color: C.ink,
          letterSpacing: 6,
        }}
      >
        {code}
      </Text>
      <Label>{t('inviteHint')}</Label>
      <Button kind="soft" title={t('share')} icon={Share2} onPress={share} />
      {rotate && (
        <Button kind="plain" title={t('rotate')} loading={busy} icon={RefreshCw} onPress={renew} />
      )}
      <Notice text={error} good={error === t('copied')} />
    </Card>
  );
}
export function profileFields(u: User) {
  const { role, full_name, age, gender, health_conditions, emergency_contact } = u;
  return { role, full_name, age, gender, health_conditions, emergency_contact };
}
