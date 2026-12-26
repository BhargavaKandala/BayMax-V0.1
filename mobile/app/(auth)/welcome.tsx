import React, { useState } from 'react';
import { Pressable, View, Text, useWindowDimensions } from 'react-native';
import { ArrowRight, Check, Volume2 } from 'lucide-react-native';
import { Redirect, router } from 'expo-router';
import { languages, tr, type Language } from '@/i18n';
import { Label, Page, Button, Row, Notice } from '@/ui';
import { C, fonts } from '@/theme/tokens';
import { useApp, destination } from '@/state';
import { speak } from '@/services/voiceGuide';

export function Languages() {
  const { t, lang, setLang, xl } = useApp();
  const { width } = useWindowDimensions();
  const [error, show] = useState(false);
  const compact = width < 540;
  function preview(l: Language) {
    setLang(l);
    show(false);
    speak(tr(l, 'welcome'), l).catch(() => show(true));
  }
  return (
    <View style={{ gap: 22 }}>
      <Row>
        <Volume2 size={24} color={C.teal} />
        <Label color={C.muted}>{t('preview')}</Label>
      </Row>
      <View style={{ gap: 16 }}>
        {[0, 2, 4].map((i) => (
          <View key={i} style={{ flexDirection: width < 350 || xl ? 'column' : 'row', gap: 16 }}>
            {languages.slice(i, i + 2).map((l) => {
              const active = lang === l.code;
              return (
                <Pressable
                  key={l.code}
                  accessibilityLabel={l.name}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => preview(l.code)}
                  style={({ pressed }) => ({
                    flex: 1,
                    borderWidth: 2,
                    borderColor: active ? C.teal : '#D6E0E4',
                    backgroundColor: active ? '#E8F8F2' : pressed ? C.bg : C.white,
                    minHeight: compact ? 86 : 102,
                    paddingHorizontal: compact ? 12 : 20,
                    paddingVertical: 12,
                    borderRadius: 18,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 3,
                  })}
                >
                  <View style={{ gap: 2, flexShrink: 1 }}>
                    <Text
                      style={{
                        color: active ? C.teal : C.ink,
                        fontFamily: fonts.heavy,
                        fontSize: compact ? 22 : 25,
                        fontWeight: l.code === 'en-IN' ? undefined : '700',
                      }}
                    >
                      {l.name}
                    </Text>
                    {l.code !== 'en-IN' && (
                      <Label size={16} color={C.muted}>
                        {l.english}
                      </Label>
                    )}
                  </View>
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      borderWidth: active ? 0 : 1.5,
                      borderColor: '#8B9FA6',
                      backgroundColor: active ? C.teal : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {active && <Check color="white" strokeWidth={3.5} size={16} />}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {error && <Notice text={t('voiceUnavailable')} />}
    </View>
  );
}
export default function Welcome() {
  const { t, user, step, invite } = useApp();
  if (user) return <Redirect href={destination(user, step)} />;
  return (
    <Page art title={t('chooseLanguage')}>
      <Languages />
      <View style={{ marginTop: 8 }}>
        <Button
          title={t('continue')}
          after={ArrowRight}
          onPress={() => router.push(invite ? '/phone-otp' : '/role-select')}
        />
      </View>
    </Page>
  );
}
