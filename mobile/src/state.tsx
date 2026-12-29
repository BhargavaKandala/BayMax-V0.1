import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import {
  api,
  get,
  set,
  stored,
  onExpired,
  firebaseEnabled,
  testCode,
  DEMO_ID,
  type User,
} from './services/apiClient';
import { tr, type Key, type Language } from './i18n';
import { clearAlarms } from './services/alarmScheduler';
import { startSync } from './db/syncEngine';
import { selectProfile, subscribe } from './db/repository';
import { useInbox } from './services/inbox';

type Mode = 'elder' | 'assisted' | 'caretaker' | 'doctor';
type Translator = (key: Key, args?: Record<string, string | number>) => string;
function useSession() {
  const [lang, language] = useState<Language>(() => (get('lang') as Language) || 'en-IN');
  const [xl, large] = useState(() => get('xl') === '1');
  const [user, changeUser] = useState<User | null>(() => {
    const saved = stored<User | null>('user', null);
    return saved?.id === DEMO_ID && !testCode ? null : saved;
  });
  const demo = user?.id === DEMO_ID;
  const [expired, setExpired] = useState(() => Boolean(user && !demo && !get('token')));
  const [mode, choose] = useState<Mode>(() => (get('mode') as Mode) || 'elder');
  const [online, setOnline] = useState(true);
  const [rev, bump] = useState(0);
  const [step, move] = useState(() => Number(get('step') || 0));
  const [draft, setDraft] = useState<Partial<User>>({});
  const [invite, setInvite] = useState(() => get('invite') || '');
  const inbox = useInbox(user, !demo && !expired && !step && online);
  const t: Translator = useMemo(() => (key, args) => tr(lang, key, args), [lang]);
  function setStep(n: number) {
    set('step', String(n));
    move(n);
  }
  function setMode(m: Mode) {
    set('mode', m);
    choose(m);
  }
  function setLang(l: Language) {
    set('lang', l);
    language(l);
  }
  function setXL(flag: boolean) {
    set('xl', flag ? '1' : '0');
    large(flag);
  }
  function saveUser(u: User | null) {
    set('user', JSON.stringify(u));
    setExpired(Boolean(u && u.id !== DEMO_ID && !get('token')));
    changeUser(u);
    if (u) {
      selectProfile(u);
      setLang(u.preferred_language);
    }
  }
  function tryOffline() {
    if (!testCode || user) return;
    set('token', '');
    setStep(0);
    setMode('elder');
    saveUser({
      id: DEMO_ID,
      role: 'ELDER',
      preferred_language: lang,
      full_name: t('demoName'),
      phone_number: '',
    });
  }
  async function logout() {
    await clearAlarms().catch(() => {});
    if (firebaseEnabled) {
      const { getAuth, signOut } =
        require('@react-native-firebase/auth') as typeof import('@react-native-firebase/auth');
      await signOut(getAuth()).catch(() => {});
    }
    selectProfile(null);
    set('token', '');
    setStep(0);
    setDraft({});
    saveUser(null);
    setMode('elder');
    set('invite', '');
    setInvite('');
    router.replace('/welcome');
  }
  async function setup(fields: Partial<User>) {
    if (demo && user) {
      const local = { ...user, preferred_language: lang, full_name: t('demoName') };
      saveUser(local);
      return local;
    }
    const { user: result } = await api<{ user: User }>('/profiles/setup', {
      ...fields,
      preferred_language: fields.preferred_language || lang,
    });
    saveUser(result);
    return result;
  }
  useEffect(() => {
    onExpired(() => {
      set('token', '');
      // An expired API session must not disable local alarms or offline logging.
      if (stored<User | null>('user', null)?.role === 'ELDER') {
        setExpired(true);
        return;
      }
      void clearAlarms().catch(() => {});
      saveUser(null);
      setStep(0);
      setDraft({});
      router.replace('/phone-otp');
    });
    return subscribe(() => bump((v) => v + 1));
  }, []);
  useEffect(() => {
    if (!user) return;
    return startSync(user, setOnline);
  }, [user?.id, user?.preferred_language, expired]);
  return {
    t,
    demo,
    tryOffline,
    lang,
    setLang,
    mode,
    setMode,
    xl,
    setXL,
    step,
    setStep,
    draft,
    setDraft,
    user,
    saveUser,
    setup,
    logout,
    online: demo || online,
    expired,
    rev,
    inbox,
    invite,
    setInvite,
    family: user?.role === 'CARETAKER' || mode === 'doctor',
  };
}
const Session = createContext<ReturnType<typeof useSession> | null>(null);
export function Provider({ children }: React.PropsWithChildren) {
  const value = useSession();
  return <Session.Provider value={value}>{children}</Session.Provider>;
}
export function useApp() {
  return useContext(Session)!;
}
export function useTick() {
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => refresh((x) => x + 1), 10000);
    return () => clearInterval(timer);
  }, []);
}
export function destination(user: User | null, step: number) {
  if (user?.role === 'CARETAKER') return '/dashboard';
  if (user)
    return step === 3
      ? '/onboarding/step3-medications'
      : step === 4
        ? '/onboarding/step4-care-circle'
        : '/home';
  if (!get('token')) return '/welcome';
  return get('mode') === 'doctor' ? '/doctor' : '/onboarding/step1-profile';
}
