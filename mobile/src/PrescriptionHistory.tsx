import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { History, BellPlus } from 'lucide-react-native';
import { useApp } from './state';
import { api } from './services/apiClient';
import { listMedications } from './db/repository';
import { syncNow } from './db/network';
import type { Visit } from './services/appointments';
import {
  type CourseSource,
  type MedicineLine,
  alreadyScheduled,
  courseDosage,
} from './services/prescription';
import { stamp } from './Vitals';
import { Prescription } from './Prescription';
import MedicineForm from './MedicineForm';
import { Button, Card, Field, Label, Notice, Sheet } from './ui';
import { C } from './theme/tokens';

type Record = Pick<Visit, 'id' | 'starts_at'> & {
  doctor: NonNullable<Visit['doctor']>;
  prescription: MedicineLine[];
  imported: number[];
  can_import: boolean;
};

export function PrescriptionHistory() {
  const { t, user, demo } = useApp();
  const [open, show] = useState(false);
  if (demo || user?.role !== 'ELDER') return null;
  return (
    <>
      <Button title={t('courseHistory')} icon={History} kind="outline" onPress={() => show(true)} />
      {open && <HistorySheet key={user.id} owner={user.id} close={() => show(false)} />}
    </>
  );
}

function HistorySheet({ owner, close }: { owner: string; close: () => void }) {
  const { t } = useApp();
  const [entries, set] = useState<Record[]>();
  const [selected, choose] = useState<CourseSource>();
  const [search, filter] = useState('');
  const [saved, success] = useState(false);
  const [error, fail] = useState(false);
  const [version, refresh] = useState(0);
  useEffect(() => {
    let live = true,
      request = 0;
    async function read() {
      if (AppState.currentState !== 'active') return;
      const id = ++request;
      try {
        const { items } = await api<{ items: Record[] }>('/appointments/prescriptions');
        if (!live || request !== id) return;
        set(items);
        fail(false);
      } catch {
        if (live && request === id) {
          choose(undefined);
          set(undefined);
          fail(true);
        }
      }
    }
    void syncNow();
    void read();
    const timer = setInterval(read, 15000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read();
      else {
        request++;
        set(undefined);
        choose(undefined);
        filter('');
      }
    });
    return () => {
      live = false;
      clearInterval(timer);
      listener.remove();
    };
  }, [version]);
  const entry = entries?.find((e) => e.id === selected?.visit);
  const editing = selected && entry && entry.can_import && !entry.imported.includes(selected.index);
  const active = listMedications(owner);
  const term = search.trim().toLowerCase();
  const matches = entries?.filter((e) =>
    [e.doctor.full_name, ...e.prescription.map((l) => l.name)].some((name) =>
      name.toLowerCase().includes(term),
    ),
  );
  function identity(e: Record) {
    return (
      <>
        <Label bold color={C.teal} size={17}>
          {stamp(e.starts_at)}
        </Label>
        <Label heavy>{e.doctor.full_name}</Label>
        <Label size={16} color={C.muted}>
          {e.doctor.council} · {e.doctor.registration}
        </Label>
      </>
    );
  }
  return (
    <Sheet
      key={editing ? 'edit' : 'list'}
      title={t(editing ? 'courseAdd' : 'courseHistory')}
      onClose={close}
    >
      {editing && selected && entry ? (
        <>
          {identity(entry)}
          <MedicineForm
            elderId={owner}
            source={selected}
            onCancel={() => choose(undefined)}
            onDone={() => {
              choose(undefined);
              set(undefined);
              success(true);
              refresh((n) => n + 1);
            }}
          />
        </>
      ) : (
        <>
          {error && <Notice text={t('onlineRequired')} />}
          {saved && <Notice good text={t('saved')} />}
          {!entries && !error && <Label>{t('loading')}</Label>}
          {!!entries?.length && (
            <Field label={t('courseSearch')} value={search} onChangeText={filter} autoCorrect={false} />
          )}
          {matches?.length === 0 && <Label>{t('courseEmpty')}</Label>}
          {matches?.map((e) => (
            <Card key={e.id}>
              {identity(e)}
              <Prescription
                rows={e.prescription}
                action={(i) => {
                  const line = e.prescription[i];
                  const reason = e.imported.includes(i)
                    ? 'courseAdded'
                    : !e.can_import
                      ? 'rxUnavailable'
                      : courseDosage(line).length > 60
                        ? 'courseLong'
                        : alreadyScheduled(line, active)
                          ? 'courseDuplicate'
                          : null;
                  return reason ? (
                    <Label size={17} bold color={reason === 'courseAdded' ? C.teal : C.brown}>
                      {t(reason)}
                    </Label>
                  ) : (
                    <Button
                      title={t('courseAdd')}
                      icon={BellPlus}
                      onPress={() => {
                        success(false);
                        choose({ visit: e.id, index: i, line });
                      }}
                    />
                  );
                }}
              />
            </Card>
          ))}
          <Button title={t('refresh')} kind="outline" onPress={() => refresh((n) => n + 1)} />
          <Button title={t('done')} onPress={close} />
        </>
      )}
    </Sheet>
  );
}
