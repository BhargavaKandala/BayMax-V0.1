import { useState, useEffect } from 'react';
import { useLocalSearchParams, router } from 'expo-router';
import { useLinks } from '@/family';
import { useApp } from '@/state';
import { Page, Notice, Button, Label } from '@/ui';
import { syncNow } from '@/db/syncEngine';
import { Medications } from '@/Medications';
export default function Editor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { links, error, reload } = useLinks();
  const { t } = useApp();
  const [loaded, ready] = useState(false);
  useEffect(() => {
    syncNow().finally(() => ready(true));
  }, [id]);
  const link = links?.find((l) => l.elder_profile.id === id);
  return (
    <Page
      title={t('manage')}
      sub={link?.elder_profile.full_name}
      back={() => router.replace('/dashboard')}
    >
      {error || (links && !link?.can_edit_schedule) ? (
        <>
          <Notice text={t('error')} />
          <Button title={t('retry')} onPress={reload} />
        </>
      ) : loaded && link ? (
        <Medications elderId={id} />
      ) : (
        <Label>{t('loading')}</Label>
      )}
    </Page>
  );
}
