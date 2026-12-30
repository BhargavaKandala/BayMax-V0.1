import React, { type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  type TextInputProps,
  View,
  Platform,
  useWindowDimensions,
  KeyboardAvoidingView,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Check,
  HeartPulse,
  BellRing,
  Phone,
  X,
  WifiOff,
  CircleCheck,
  type LucideIcon,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { useApp } from './state';
import { C, fonts, sizes } from './theme/tokens';
import { timeLabel } from './db/repository';

function CareNotice() {
  const {
    t,
    inbox: { event, dismiss },
  } = useApp();
  if (!event) return null;
  const urgent = event.type === 'MISSED_DOSE';
  const phone = event.phone_number;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ padding: 16, backgroundColor: urgent ? C.rose : C.mint, gap: 16, borderRadius: 20 }}
    >
      <Row>
        <BellRing color={urgent ? C.red : C.teal} />
        <Label bold color={urgent ? C.red : C.teal}>
          {t(urgent ? 'missedMessage' : 'familyReminder', {
            name: event.elder_name || '',
            medicine: event.med_name,
            time: timeLabel(event.scheduled_time),
          })}
        </Label>
      </Row>
      {urgent && phone && /^\+91[6-9]\d{9}$/.test(phone) && (
        <Button
          icon={Phone}
          title={t('call') + ' ' + phone}
          onPress={() => void Linking.openURL('tel:' + phone).catch(() => {})}
        />
      )}
      <Button kind="outline" title={t('ok')} onPress={dismiss} />
    </View>
  );
}

export function Label({
  children,
  size,
  bold = false,
  color = C.ink,
  center = false,
  heavy = false,
}: {
  children: ReactNode;
  size?: number;
  bold?: boolean;
  color?: string;
  center?: boolean;
  heavy?: boolean;
}) {
  const { family, xl, lang } = useApp();
  const n = (size ?? (family ? 16 : 20)) * (xl ? 1.15 : 1);
  return (
    <Text
      style={{
        fontFamily: heavy ? fonts.heavy : bold ? fonts.bold : fonts.regular,
        fontSize: n,
        lineHeight: Math.round(n * (lang === 'en-IN' ? 1.35 : 1.53)),
        textAlign: center ? 'center' : 'left',
        color,
        flexShrink: 1,
      }}
    >
      {children}
    </Text>
  );
}
export function Row({ children, wrap = false }: { children: ReactNode; wrap?: boolean }) {
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: 16, flexWrap: wrap ? 'wrap' : 'nowrap' }}
    >
      {children}
    </View>
  );
}
export function Card({ children, tint = C.white }: { children: ReactNode; tint?: string }) {
  return (
    <View
      style={{
        padding: 20,
        gap: 16,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: '#D9E3E8',
        backgroundColor: tint,
      }}
    >
      {children}
    </View>
  );
}
export function Brand() {
  return (
    <View className="flex-row items-center" style={{ gap: 11 }}>
      <View
        style={{
          width: 44,
          height: 44,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: C.teal,
          borderRadius: 14,
        }}
      >
        <HeartPulse color="white" strokeWidth={2.6} size={30} />
      </View>
      <Text style={{ fontSize: 25, letterSpacing: -1.1, fontFamily: fonts.heavy, color: C.navy }}>
        Bay<Text style={{ color: C.teal }}>Max</Text>
      </Text>
    </View>
  );
}

type Kind = 'primary' | 'outline' | 'soft' | 'plain' | 'danger' | 'take' | 'snooze';
const colors: Record<Kind, string[]> = {
  primary: [C.teal, C.white],
  outline: [C.white, C.teal],
  soft: [C.mint, C.teal],
  plain: ['transparent', C.teal],
  danger: [C.rose, C.red],
  take: [C.green, C.white],
  snooze: ['#FFCF65', C.ink],
};
export function Button({
  title,
  onPress,
  kind = 'primary',
  icon: Icon,
  disabled = false,
  loading = false,
  after: After,
}: {
  title: string;
  onPress: () => void;
  kind?: Kind;
  icon?: LucideIcon;
  disabled?: boolean;
  loading?: boolean;
  after?: LucideIcon;
}) {
  const { family } = useApp();
  const s = family ? sizes.family : sizes.elder;
  const [bg, fg] = colors[kind];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      accessibilityLabel={title}
      style={({ pressed }) => ({
        minHeight: s.target,
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 16,
        gap: 12,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: disabled ? '#E7EDF0' : bg,
        borderWidth: kind === 'outline' ? 1.5 : 0,
        borderColor: '#9AB3B3',
        opacity: pressed ? 0.72 : 1,
      })}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : Icon ? (
        <Icon size={s.button + 3} color={disabled ? C.muted : fg} />
      ) : null}
      <Label
        center
        bold
        size={kind === 'plain' || kind === 'outline' ? s.body : s.button}
        color={disabled ? C.muted : fg}
      >
        {title}
      </Label>
      {After && <After size={25} color={fg} />}
    </Pressable>
  );
}
export function Chip({
  title,
  selected,
  onPress,
  role = 'checkbox',
}: {
  title: string;
  selected: boolean;
  onPress: () => void;
  role?: 'checkbox' | 'radio';
}) {
  const { family } = useApp();
  return (
    <Pressable
      accessibilityRole={role}
      aria-checked={selected}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: family ? 48 : 64,
        borderWidth: 1.5,
        borderColor: selected ? C.teal : C.line,
        borderRadius: 16,
        paddingVertical: 8,
        paddingHorizontal: 16,
        backgroundColor: selected ? C.mint : C.white,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        opacity: pressed ? 0.7 : 1,
        maxWidth: '100%',
      })}
    >
      {selected && <Check size={20} color={C.teal} />}
      <Label bold={selected} color={selected ? C.teal : C.ink}>
        {title}
      </Label>
    </Pressable>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const { family, xl } = useApp();
  const [focused, focus] = useState(false);
  return (
    <View style={{ gap: 8, flexShrink: 1 }}>
      <Label bold>{label}</Label>
      <TextInput
        placeholderTextColor={C.muted}
        onFocus={() => focus(true)}
        onBlur={() => focus(false)}
        accessibilityLabel={label}
        style={{
          minHeight: family ? 52 : 64,
          fontSize: (family ? 17 : 21) * (xl ? 1.15 : 1),
          paddingHorizontal: 16,
          paddingVertical: 10,
          backgroundColor: C.white,
          borderRadius: 14,
          borderWidth: 1.5,
          borderColor: focused ? C.teal : '#98ADB6',
          color: C.ink,
          fontFamily: fonts.regular,
        }}
        {...props}
      />
    </View>
  );
}
export function Notice({ text, good = false }: { text: string; good?: boolean }) {
  if (!text) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ backgroundColor: good ? C.soft : C.rose, padding: 16, borderRadius: 14 }}
    >
      <Label color={good ? C.teal : C.red}>{text}</Label>
    </View>
  );
}
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useApp();
  return (
    <Modal visible transparent onRequestClose={onClose} animationType="fade">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{
          flex: 1,
          backgroundColor: '#09233680',
          justifyContent: 'center',
          alignItems: 'center',
          padding: 18,
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: 500,
            maxHeight: '92%',
            backgroundColor: C.white,
            borderRadius: 26,
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 22, gap: 18 }}
          >
            <View className="flex-row items-center justify-between">
              <Label size={25} heavy>
                {title}
              </Label>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('cancel')}
                onPress={onClose}
                style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}
              >
                <X color={C.navy} />
              </Pressable>
            </View>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function Progress({ pct }: { pct: number }) {
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: pct }}
      style={{ height: 10, borderRadius: 8, backgroundColor: '#DFE9EB', overflow: 'hidden' }}
    >
      <View
        style={{
          height: '100%',
          backgroundColor: C.accent,
          borderRadius: 8,
          width: (pct + '%') as `${number}%`,
        }}
      />
    </View>
  );
}
export function Page({
  children,
  title,
  sub,
  back,
  step,
  art = false,
  top,
  footer,
  home = false,
}: {
  children: ReactNode;
  title?: string;
  sub?: string;
  back?: () => void;
  step?: number;
  art?: boolean;
  top?: ReactNode;
  footer?: ReactNode;
  home?: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const { t, user, online, family, xl, expired } = useApp();
  const split = art && width >= 900;
  const wide = width >= 740;
  const sideSize = Math.min(width * 0.465, 740);
  const space = wide ? 38 : 20;
  const heroSize = Math.min(sideSize - 28, Math.max(240, height - 325), 590);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: art ? C.white : C.bg }}>
      <View style={{ flex: 1, flexDirection: 'row', padding: split ? 24 : 0 }}>
        {split && (
          <View
            style={{
              width: sideSize,
              backgroundColor: '#dff6f1',
              borderRadius: 32,
              overflow: 'hidden',
              padding: 32,
            }}
          >
            <Brand />
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 }}>
              <Image
                source={require('../assets/family.png')}
                resizeMode="contain"
                style={{ width: heroSize, height: heroSize }}
              />
              <View style={{ maxWidth: 465 }}>
                <Label color={C.navy} center size={height < 700 ? 24 : 32} heavy>
                  {t('tagline')}
                </Label>
              </View>
            </View>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: split ? 'center' : 'flex-start',
              alignItems: 'center',
            }}
          >
            <View
              style={{
                width: '100%',
                maxWidth: family ? 790 : art ? 610 : 680,
                paddingHorizontal: space,
                paddingTop: wide ? 28 : 12,
                paddingBottom: 32,
                gap: family ? 16 : 22,
              }}
            >
              {(!split || back || top) && (
                <View
                  style={{
                    minHeight: 64,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  {back ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={back}
                      style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 9 }}
                    >
                      <ArrowLeft size={24} color={C.teal} />
                      <Label color={C.teal} bold>
                        {t('back')}
                      </Label>
                    </Pressable>
                  ) : !split ? (
                    <Brand />
                  ) : (
                    <View />
                  )}
                  {top}
                </View>
              )}
              {art && !split && !back && height >= 748 && !xl && width >= 360 && (
                <View
                  style={{
                    backgroundColor: '#DFF6F1',
                    flexDirection: 'row',
                    borderRadius: 22,
                    alignItems: 'center',
                    overflow: 'hidden',
                    paddingLeft: 18,
                  }}
                >
                  <View style={{ flex: 1, paddingVertical: 12 }}>
                    <Label size={20} heavy color={C.navy}>
                      {t('tagline')}
                    </Label>
                  </View>
                  <Image
                    source={require('../assets/family.png')}
                    resizeMode="cover"
                    style={{ width: '49%', height: Math.min(170, height - 665) }}
                  />
                </View>
              )}
              {expired && !art && (
                <Button
                  kind="outline"
                  title={t('noSession')}
                  onPress={() => router.push('/phone-otp')}
                />
              )}
              {user && !online && !expired && (
                <Row>
                  <WifiOff color={C.brown} />
                  <Label color={C.brown}>{t('offlineHint')}</Label>
                </Row>
              )}
              <CareNotice />
              {step && (
                <View style={{ gap: 10 }}>
                  <Label color={C.teal} bold>
                    {t('step', { step })}
                  </Label>
                  <Progress pct={step * 25} />
                </View>
              )}
              {title && (
                <View style={{ gap: 10 }}>
                  <Text
                    accessibilityRole="header"
                    style={{
                      color: C.navy,
                      fontFamily: fonts.heavy,
                      fontSize: split ? 36 : family ? 26 : 30,
                      letterSpacing: -0.85,
                    }}
                  >
                    {title}
                  </Text>
                  {sub && <Label color={C.muted}>{sub}</Label>}
                </View>
              )}
              {children}
            </View>
          </ScrollView>
          {footer}
        </View>
      </View>
    </SafeAreaView>
  );
}
export function goBack(path: string) {
  if (router.canGoBack()) router.back();
  else router.replace(path as never);
}
