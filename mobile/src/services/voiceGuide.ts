import * as Speech from 'expo-speech';
import { createAudioPlayer } from 'expo-audio';
import { Asset } from 'expo-asset';
import { Platform } from 'react-native';
import { get } from './apiClient';
import { tr, type Language } from '../i18n';

export const volume = () => Number(get('volume') ?? '1');
const chime = require('../../assets/chime.wav');
// Keep the preview sound in memory when the browser subsequently goes offline.
const cachedSound =
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? fetch(Asset.fromModule(chime).uri)
        .then((r) => r.blob())
        .then((blob) => URL.createObjectURL(blob))
        .catch(() => null)
    : null;
let serial = 0;
export async function speak(text: string, lang: Language): Promise<void> {
  const ticket = ++serial;
  const level = volume();
  if (!level) return;
  await Speech.stop();
  let voice: string | undefined;
  if (Platform.OS === 'web') {
    const voices = globalThis.speechSynthesis?.getVoices().filter((v) => v.localService) ?? [];
    const match =
      voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.startsWith(lang.slice(0, 2)));
    if (!match) throw Error('No local voice');
    voice = match.voiceURI;
  } else {
    const voices = await Speech.getAvailableVoicesAsync();
    const match =
      voices.find((v) => v.language === lang) ??
      voices.find((v) => v.language.startsWith(lang.slice(0, 2)));
    if (!match) throw Error('No local voice');
    voice = match.identifier;
  }
  if (ticket !== serial) return;
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, 25000);
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    Speech.speak(text, {
      language: lang,
      voice,
      rate: 0.87,
      volume: level,
      onDone: finish,
      onStopped: finish,
      onError: () => {
        clearTimeout(timer);
        reject(Error('Voice unavailable'));
      },
    });
  });
}
export async function speakRecorded(lang: Language) {
  if (!volume()) return;
  try {
    if (Platform.OS === 'web') {
      const url = await cachedSound;
      if (url) {
        const player = new Audio(url);
        player.volume = volume();
        await player.play();
      }
    } else {
      const player = createAudioPlayer(chime);
      player.volume = volume();
      player.play();
      setTimeout(() => player.remove(), 2000);
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
  } catch {}
  await speak(tr(lang, 'recorded'), lang).catch(() => {});
}
