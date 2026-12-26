import { useState } from 'react';
import { router } from 'expo-router';
import { Languages as Globe, Volume2, Users, LogOut } from 'lucide-react-native';
import { C } from './theme/tokens';
import { Page, Button, Card, Label, Row, Chip, Notice } from './ui';
import { useApp } from './state';
import { Invite, AlarmPrompt, profileFields } from './Circle';
import { ManageCircle } from './ManageCircle';
import { speak, volume } from './services/voiceGuide';
import { set } from './services/apiClient';
import { Languages } from '../app/(auth)/welcome';

export default function Settings() {
  const { t, user, logout, family, setup, xl, setXL, lang, setLang, demo } = useApp();
  const [section, show] = useState<'language' | 'voice' | 'circle' | 'signOut' | null>(null);
  const [level, update] = useState(volume());
  const [error, fail] = useState('');
  if (!user) return null;
  async function close() {
    if (user && section === 'language' && user.preferred_language !== lang) {
      try {
        await setup(profileFields(user));
      } catch {
        fail(t('onlineRequired'));
        return;
      }
    }
    show(null);
    fail('');
  }
  const back = () => {
    if (section === 'language') {
      setLang(user.preferred_language);
      fail('');
      show(null);
      return;
    }
    if (section) void close();
    else router.replace(family ? '/dashboard' : '/home');
  };
  return (
    <Page back={back} title={t(section || 'settings')}>
      {!section && (
        <>
          <Card>
            <Label size={24} heavy>
              {user.full_name}
            </Label>
            <Label color={C.muted}>{demo ? t('demoHint') : user.phone_number}</Label>
          </Card>
          <Button title={t('language')} icon={Globe} kind="outline" onPress={() => show('language')} />
          <Button
            title={t('voice') + ' / ' + t('fontSize')}
            icon={Volume2}
            kind="outline"
            onPress={() => show('voice')}
          />
          {!family && !demo && (
            <Button title={t('circle')} icon={Users} kind="outline" onPress={() => show('circle')} />
          )}
          <Button title={t('signOut')} icon={LogOut} kind="danger" onPress={() => show('signOut')} />
        </>
      )}
      {section === 'language' && (
        <>
          <Languages />
          <Button title={t('save')} onPress={close} />
        </>
      )}
      {section === 'voice' && (
        <>
          <Card>
            <Label bold>{t('voice')}</Label>
            <Row wrap>
              {[0, 0.5, 1].map((v) => (
                <Chip
                  key={v}
                  selected={level === v}
                  title={Math.round(v * 100) + '%'}
                  onPress={() => {
                    set('volume', String(v));
                    update(v);
                  }}
                />
              ))}
            </Row>
            <Button
              title={t('voiceTest')}
              icon={Volume2}
              kind="soft"
              disabled={!level}
              onPress={() => {
                fail('');
                speak(t('welcome'), lang).catch(() => fail(t('voiceUnavailable')));
              }}
            />
          </Card>
          <Card>
            <Label bold>{t('fontSize')}</Label>
            <Row wrap>
              <Chip title={t('large')} selected={!xl} onPress={() => setXL(false)} />
              <Chip title={t('xl')} selected={xl} onPress={() => setXL(true)} />
            </Row>
          </Card>
          <AlarmPrompt settings />
        </>
      )}
      {section === 'circle' && (
        <>
          <Invite rotate />
          <ManageCircle />
        </>
      )}
      {section === 'signOut' && (
        <>
          <Label>{t('logoutHint')}</Label>
          <Button title={t('signOut')} kind="danger" onPress={logout} />
          <Button title={t('cancel')} kind="outline" onPress={close} />
        </>
      )}
      <Notice text={error} />
    </Page>
  );
}
