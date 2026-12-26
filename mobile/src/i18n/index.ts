import en from './en-IN.json';
import hi from './hi-IN.json';
import te from './te-IN.json';
import ta from './ta-IN.json';
import bn from './bn-IN.json';
import mr from './mr-IN.json';

export type Key = keyof typeof en;

export const languages = [
  { code: 'en-IN', name: 'English', english: 'English' },
  { code: 'hi-IN', name: 'हिन्दी', english: 'Hindi' },
  { code: 'te-IN', name: 'తెలుగు', english: 'Telugu' },
  { code: 'ta-IN', name: 'தமிழ்', english: 'Tamil' },
  { code: 'bn-IN', name: 'বাংলা', english: 'Bengali' },
  { code: 'mr-IN', name: 'मराठी', english: 'Marathi' },
] as const;

export type Language = (typeof languages)[number]['code'];

const messages: Record<Language, Record<Key, string>> = {
  'en-IN': en,
  'hi-IN': hi,
  'te-IN': te,
  'ta-IN': ta,
  'bn-IN': bn,
  'mr-IN': mr,
};

export function tr(lang: Language, key: Key, args: Record<string, string | number> = {}): string {
  const message = messages[lang]?.[key] ?? en[key];
  return message.replace(/\{(\w+)\}/g, (placeholder, field: string) =>
    Object.prototype.hasOwnProperty.call(args, field) ? String(args[field]) : placeholder,
  );
}
