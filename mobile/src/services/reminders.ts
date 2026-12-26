import {
  clock,
  currentProfile,
  dosesForDay,
  subscribe,
  timeLabel,
  type Dose,
  type Profile,
} from '../db/repository';
import { tr, type Language } from '../i18n';
import { speak, speakRecorded } from './voiceGuide';

export function reminderText(profile: Profile, dose: Dose, when: number) {
  const lang = profile.preferred_language as Language;
  const med = dose.medication;
  return tr(lang, 'voiceReminder', {
    name: profile.full_name,
    time: timeLabel(clock(new Date(when).toISOString())),
    medicine: med.name,
    dosage: med.dosage,
    food: tr(lang, med.food_instruction),
  });
}

export function lookupDose(owner: string, day: string, id: string, time: string) {
  return dosesForDay(owner, day).find(
    (dose) => dose.medication.id === id && dose.scheduled_time === time,
  );
}

// Multiple prescriptions can share the same minute. Serialise speech so the
// next item doesn't interrupt the previous one, and re-check before speaking.
let speaking = Promise.resolve();
export function announceReminder(profile: Profile, dose: Dose, text: string) {
  speaking = speaking
    .then(async () => {
      if (currentProfile()?.id !== profile.id) return;
      const current = lookupDose(
        profile.id,
        dose.scheduled_date,
        dose.medication.id,
        dose.scheduled_time,
      );
      if (
        !current ||
        current.status === 'TAKEN' ||
        current.status === 'SNOOZED' ||
        current.medication.client_updated_at !== dose.medication.client_updated_at
      )
        return;
      await speak(text, profile.preferred_language as Language);
    })
    .catch(() => {
      /* Retain visual reminders if the voice is unavailable. */
    });
  return speaking;
}

let confirmation = Promise.resolve();
let installed = false;
export function installConfirmationListener() {
  if (installed) return;
  installed = true;
  subscribe((event) => {
    if (event !== 'recorded') return;
    const profile = currentProfile();
    if (profile) {
      confirmation = speakRecorded(profile.preferred_language as Language).catch(() => {
        /* Recording succeeded even if speech is unavailable. */
      });
    }
  });
}
export function waitForConfirmation() {
  return confirmation;
}
