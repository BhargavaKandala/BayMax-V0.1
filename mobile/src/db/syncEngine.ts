import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { refreshAlarms, registerDevice } from '../services/alarmScheduler';
import { syncNow } from './network';
import { get } from '../services/apiClient';
import { currentProfile, selectProfile, subscribe, today, type Profile } from './repository';

export { syncNow };

export function startSync(profile: Profile, onOnline?: (ok: boolean) => void): () => void {
  selectProfile(profile);
  let stopped = false;
  let day = today();
  let connected = true;
  const active = () => !stopped && currentProfile()?.id === profile.id;
  const refresh = () => {
    if (active()) void refreshAlarms();
  };
  const run = async () => {
    if (!active() || !connected || !get('token')) return;
    const ok = await syncNow();
    if (active()) {
      onOnline?.(ok);
      if (ok) void registerDevice();
    }
  };
  const foreground = () => {
    refresh();
    void run();
  };

  const unsubscribe = subscribe((change) => {
    if (!active() || change === 'profile') return;
    refresh();
    if (change !== 'sync') void run();
  });
  const stopListening = NetInfo.addEventListener((state) => {
    connected = state.isConnected !== false;
    if (connected) void run();
    else if (active()) onOnline?.(false);
  });
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') foreground();
  });
  // Foreground polling also recovers from dropped push messages. Android
  // delivery handlers replenish the rolling seven-day window while asleep.
  const timer = setInterval(() => {
    if (!active() || AppState.currentState !== 'active') return;
    if (day !== today()) {
      day = today();
      refresh();
    }
    void run();
  }, 30_000);
  foreground();

  return () => {
    stopped = true;
    unsubscribe();
    stopListening();
    appState.remove();
    clearInterval(timer);
    // Keep the current identity available to headless alarm handlers.
    // clearAlarms() explicitly deselects the identity when signing out.
  };
}
