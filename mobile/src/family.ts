import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { api, type Link } from './services/apiClient';
import { useApp } from './state';
export function useLinks() {
  const { user } = useApp();
  const [links, update] = useState<Link[] | null>(null);
  const [error, fail] = useState(false);
  const [version, refresh] = useState(0);
  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let active = true;
      const load = () =>
        api<{ links: Link[] }>('/care-links')
          .then((r) => {
            if (active) {
              update(r.links);
              fail(false);
            }
          })
          .catch(() => {
            if (active) fail(true);
          });
      void load();
      const timer = setInterval(load, 30000);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [user?.id, version]),
  );
  return { links, error, reload: () => refresh((v) => v + 1) };
}
