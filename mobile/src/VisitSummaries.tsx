import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { FileText } from 'lucide-react-native';
import { useApp } from './state';
import { api, RequestError } from './services/apiClient';
import type { Visit } from './services/appointments';
import { stamp } from './Vitals';
import { Button, Card, Field, Label, Notice, Sheet } from './ui';
import { C } from './theme/tokens';
import type { Key } from './i18n';

type Entry = Pick<Visit, 'id' | 'doctor' | 'patient' | 'starts_at'> & {
  summary: null | { discussion: string; follow_up: string; shared_at: string };
};

export function VisitSummaries({
  doctor,
  back,
  close,
  changed,
}: {
  doctor: boolean;
  back: () => void;
  close: () => void;
  changed: () => void;
}) {
  const { t } = useApp();
  const base = doctor ? '/doctor/appointments' : '/appointments';
  const [items, set] = useState<Entry[]>();
  const [selected, select] = useState('');
  const [text, write] = useState('');
  const [follow, plan] = useState('');
  const [confirm, review] = useState(false);
  const [error, fail] = useState<Key>();
  const [busy, wait] = useState(false);
  const [version, refresh] = useState(0);
  const item = items?.find((v) => v.id === selected);
  function reset() {
    select('');
    write('');
    plan('');
    review(false);
    fail(undefined);
  }
  useEffect(() => {
    let live = true;
    let request = 0;
    async function read() {
      if (AppState.currentState !== 'active') return;
      const id = ++request;
      try {
        const { items } = await api<{ items: Entry[] }>(base + '/summaries');
        if (!live || id !== request) return;
        set(items);
        fail((old) => (old === 'onlineRequired' ? undefined : old));
      } catch {
        if (live && id === request) {
          set(undefined);
          reset();
          fail('onlineRequired');
        }
      }
    }
    void read();
    const timer = setInterval(read, 15000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
      else {
        request++;
        reset();
        set(undefined);
      }
    });
    return () => {
      live = false;
      clearInterval(timer);
      listener.remove();
    };
  }, [version, base]);
  useEffect(() => {
    if (selected && items && (!item || (doctor && item.summary))) reset();
  }, [item, items, selected, doctor]);
  async function save() {
    if (busy || !item || !confirm) return;
    wait(true);
    fail(undefined);
    try {
      const url = base + '/' + item.id + '/summary';
      if (doctor) await api(url, { discussion: text.trim(), follow_up: follow.trim(), approve: true });
      else await api(url, undefined, 'DELETE');
      reset();
      set(undefined);
      refresh((v) => v + 1);
      changed();
    } catch (e) {
      if (e instanceof RequestError && [403, 404, 409].includes(e.status)) {
        reset();
        set(undefined);
        refresh((v) => v + 1);
        fail('visitChanged');
      } else fail('error');
    } finally {
      wait(false);
    }
  }
  function identity(v: Entry) {
    return (
      <>
        <Label heavy>{v.doctor?.full_name || v.patient}</Label>
        <Label color={C.teal} bold size={17}>
          {stamp(v.starts_at)}
        </Label>
        {v.doctor && (
          <Label size={16} color={C.muted}>
            {v.doctor.council} · {v.doctor.registration}
          </Label>
        )}
      </>
    );
  }
  function note(discussion: string, steps: string) {
    return (
      <>
        <Label size={16} bold color={C.teal}>
          {t('visitDiscussion')}
        </Label>
        <Label>{discussion}</Label>
        {!!steps && (
          <>
            <Label size={16} bold color={C.teal}>
              {t('visitSteps')}
            </Label>
            <Label>{steps}</Label>
          </>
        )}
      </>
    );
  }
  return (
    <Sheet
      key={item ? (confirm ? 'confirm' : 'edit') : 'list'}
      title={t('visitNotes')}
      onClose={() => {
        if (!busy) close();
      }}
    >
      {error && <Notice text={t(error)} />}
      {!item ? (
        <>
          <Label size={17} color={C.muted}>
            {t(doctor ? 'visitNoteDoctor' : 'visitNoteElder')}
          </Label>
          {!items && !error && <Label>{t('loading')}</Label>}
          {items?.length === 0 && <Label>{t('visitNoNotes')}</Label>}
          {items?.map((v) => (
            <Card key={v.id}>
              {identity(v)}
              {v.summary ? (
                <>
                  {note(v.summary.discussion, v.summary.follow_up)}
                  <Label size={16} color={C.muted}>
                    {t('visitShared')} · {stamp(v.summary.shared_at)}
                  </Label>
                  {!doctor && (
                    <Button
                      title={t('visitRemoveNote')}
                      kind="plain"
                      onPress={() => {
                        select(v.id);
                        review(true);
                      }}
                    />
                  )}
                </>
              ) : (
                <Button icon={FileText} title={t('visitWrite')} onPress={() => select(v.id)} />
              )}
            </Card>
          ))}
          <Button title={t('refresh')} kind="outline" onPress={() => refresh((v) => v + 1)} />
        </>
      ) : (
        <>
          <Card tint={C.soft}>
            {identity(item)}
            {doctor && confirm && note(text.trim(), follow.trim())}
          </Card>
          {confirm ? (
            <>
              <Label>{t(doctor ? 'visitPublishNoteHint' : 'visitEraseHint')}</Label>
              <Button
                title={t(doctor ? 'visitPublishNote' : 'visitErase')}
                kind={doctor ? 'primary' : 'danger'}
                onPress={save}
                loading={busy}
              />
            </>
          ) : (
            <>
              <Field
                multiline
                label={t('visitDiscussion')}
                value={text}
                onChangeText={write}
                maxLength={1600}
              />
              <Field
                multiline
                label={t('visitSteps')}
                value={follow}
                onChangeText={plan}
                maxLength={800}
              />
              <Button
                title={t('visitPreviewNote')}
                disabled={!text.trim()}
                onPress={() => review(true)}
              />
            </>
          )}
        </>
      )}
      <Button
        kind="plain"
        title={t('back')}
        disabled={busy}
        onPress={() => {
          if (!item) back();
          else if (doctor && confirm) review(false);
          else reset();
        }}
      />
    </Sheet>
  );
}
