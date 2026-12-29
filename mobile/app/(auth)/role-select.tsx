import { Pressable, View } from 'react-native';
import { UserRound, HandHeart, UsersRound, ChevronRight, Smartphone } from 'lucide-react-native';
import { router } from 'expo-router';
import { Page, Label, Button, goBack } from '@/ui';
import { testCode } from '@/services/apiClient';
import { useApp } from '@/state';
import { C } from '@/theme/tokens';
export default function Role() {
  const { t, setMode, tryOffline } = useApp();
  return (
    <Page art title={t('role')} back={() => goBack('/welcome')}>
      {(['elder', 'assisted', 'caretaker'] as const).map((key, i) => {
        const Icon = [UserRound, HandHeart, UsersRound][i];
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            onPress={() => {
              setMode(key);
              router.push('/phone-otp');
            }}
            style={({ pressed }) => ({
              padding: 18,
              minHeight: 94,
              backgroundColor: pressed ? C.mint : C.white,
              borderWidth: 1.5,
              borderColor: C.line,
              borderRadius: 18,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
            })}
          >
            <View
              style={{ padding: 12, borderRadius: 18, backgroundColor: [C.mint, C.pale, '#E6F0FF'][i] }}
            >
              <Icon color={i === 1 ? C.brown : C.teal} size={30} />
            </View>
            <View style={{ flex: 1, gap: 5 }}>
              <Label bold>{t(key)}</Label>
              {key === 'assisted' && (
                <Label color={C.muted} size={17}>
                  {t('assistedHint')}
                </Label>
              )}
            </View>
            <ChevronRight color={C.teal} />
          </Pressable>
        );
      })}
      <Button
        title={t('doctorView')}
        kind="outline"
        onPress={() => {
          setMode('doctor');
          router.push('/phone-otp');
        }}
      />
      {!!testCode && <Button title={t('tryDemo')} kind="soft" icon={Smartphone} onPress={tryOffline} />}
    </Page>
  );
}
