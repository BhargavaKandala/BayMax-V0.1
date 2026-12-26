import { useEffect } from 'react';
import { useLocalSearchParams, router } from 'expo-router';
import { useApp, destination } from '@/state';
import { set } from '@/services/apiClient';
export default function Join() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { user, step, setMode, setInvite } = useApp();
  useEffect(() => {
    if (/^\d{6}$/.test(code) && user?.role !== 'ELDER') {
      set('invite', code);
      setInvite(code);
      setMode('caretaker');
    }
    router.replace(destination(user, step));
  }, [code]);
  return null;
}
