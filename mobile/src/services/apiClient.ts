import type { Language } from '../i18n';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export function get(key: string): string | null {
  if (Platform.OS === 'web')
    return typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('ms.' + key);
  return SecureStore.getItem('ms.' + key);
}
export function set(key: string, value: string) {
  if (Platform.OS === 'web') sessionStorage.setItem('ms.' + key, value);
  else SecureStore.setItem('ms.' + key, value);
}
export function stored<T>(key: string, fallback: T): T {
  const raw = get(key);
  return raw ? JSON.parse(raw) : fallback;
}
export type User = {
  id: string;
  phone_number: string;
  full_name: string;
  preferred_language: Language;
  role: 'ELDER' | 'CARETAKER';
  age?: number;
  gender?: string;
  health_conditions?: string[];
  emergency_contact?: string;
  invite_code?: string;
};
export type Link = {
  link_id: string;
  elder_profile: User;
  relationship: string;
  can_edit_schedule: boolean;
  notify_missed_dose: boolean;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
};
export const firebaseEnabled =
  Platform.OS === 'android' && process.env.EXPO_PUBLIC_FIREBASE_ENABLED === 'true';
export const testCode = firebaseEnabled ? '' : process.env.EXPO_PUBLIC_DEV_OTP;
// This identifier can never match a server-issued UUID.
export const DEMO_ID = 'demo-on-this-device';
const host = Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1';
const base = process.env.EXPO_PUBLIC_API_URL || 'http://' + host + ':8000/api/v1';
export function videoRoomUrl(ticket: string, lang: Language) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(ticket)) throw Error('Invalid handoff');
  const url = Platform.OS === 'web' ? new URL(base, window.location.origin).href : base;
  if (!/^https:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url))
    throw Error('Secure video origin required');
  return url.replace(/\/$/, '') + '/video/room#ticket=' + encodeURIComponent(ticket) + '&lang=' + lang;
}
export class RequestError extends Error {
  constructor(public status: number) {
    super('HTTP ' + status);
  }
}
let unauthorized: (() => void) | undefined;
export function onExpired(handler: () => void) {
  unauthorized = handler;
}
export async function request(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const token = get('token');
  try {
    const res = await fetch(base + path, {
      method,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      if (res.status === 401 && token && token === get('token') && !path.startsWith('/auth/'))
        unauthorized?.();
      throw new RequestError(res.status);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}
export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  return (await request(path, body, method)).json();
}
export type PhoneProof = { firebase_id_token: string } | { otp: string };
export async function sendOtp(phone: string, resend = false) {
  if (firebaseEnabled) {
    const { getAuth, signInWithPhoneNumber, signOut, onAuthStateChanged } =
      require('@react-native-firebase/auth') as typeof import('@react-native-firebase/auth');
    const auth = getAuth();
    if (auth.currentUser) await signOut(auth);
    // RN Firebase 23.8 passes the third argument to Android as forceResend.
    const begin = signInWithPhoneNumber as unknown as (
      client: typeof auth,
      number: string,
      force: boolean,
    ) => ReturnType<typeof signInWithPhoneNumber>;
    const verification = await begin(auth, phone, resend);
    return {
      watch(verified: (proof: PhoneProof) => void) {
        // Android can verify instantly or retrieve the code automatically.
        return onAuthStateChanged(auth, (user) => {
          if (user?.phoneNumber === phone) {
            void user
              .getIdToken()
              .then((token) => verified({ firebase_id_token: token }))
              .catch(() => {});
          }
        });
      },
      async confirm(code: string): Promise<PhoneProof> {
        const user =
          auth.currentUser?.phoneNumber === phone
            ? auth.currentUser
            : (await verification.confirm(code))?.user;
        if (!user || user.phoneNumber !== phone) throw new Error('verification-code');
        return { firebase_id_token: await user.getIdToken() };
      },
    };
  }
  if (!testCode) throw new Error('Firebase is not configured');
  return { watch: undefined, confirm: async (otp: string): Promise<PhoneProof> => ({ otp }) };
}
