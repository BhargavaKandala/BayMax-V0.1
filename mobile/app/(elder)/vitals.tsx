import { useCallback, useRef, useState } from 'react';
import { Platform, Share } from 'react-native';
import { router, useFocusEffect, Redirect } from 'expo-router';
import { useApp } from '@/state';
import { Button, Card, Chip, Field, Label, Notice, Page, Row, Sheet } from '@/ui';
import { api, RequestError } from '@/services/apiClient';
import {
  Kind,
  kinds,
  Reading,
  Picker,
  Readings,
  stamp,
  units,
  numberText,
  DoctorIdentity,
  Registration,
} from '@/Vitals';
import { Device, paired, readDevice } from '@/services/bluetooth';
import type { Sample } from '@/services/bleReading';
import { DoctorActivity } from '@/DoctorActivity';

type Grant = {
  id: string;
  vital_kinds: Kind[];
  phone: string;
  expires_at: string;
  include_doses: boolean;
  allow_pdf: boolean;
  doctor: DoctorIdentity;
};
type Data = { readings: Reading[]; shares: Grant[] };
const header = 'measured_at,kind,value,diastolic';
async function exportCSV(rows: Reading[]) {
  const message = [
    header,
    ...rows.map((r) => [r.measured_at, r.kind, r.value, r.diastolic].join(',')),
  ].join('\n');
  if (Platform.OS !== 'web') {
    await Share.share({ message });
    return;
  }
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([message], { type: 'text/csv' }));
  anchor.download = 'BayMax-vitals.csv';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
function parseCSV(text: string) {
  if (text.length >= 8000) throw new Error();
  const lines = text.trim().split(/\r?\n/);
  if (lines[0] === header) lines.shift();
  return lines.map((line) => {
    const [measured_at, kind, value, diastolic, ...extra] = line.split(',').map((s) => s.trim());
    if (
      extra.length ||
      !/^\d{4}-\d\d-\d\dT/.test(measured_at) ||
      !/^\d+$/.test(value) ||
      (diastolic && !/^\d+$/.test(diastolic))
    )
      throw new Error();
    return { kind, value: Number(value), diastolic: diastolic ? Number(diastolic) : null, measured_at };
  });
}
export default function Vitals() {
  const { t, demo } = useApp();
  const [kind, pick] = useState<Kind>('BP');
  const [data, show] = useState<Data | null>(null);
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const [version, refresh] = useState(0);
  const [panel, open] = useState<
    'manual' | 'csv' | 'pair' | 'scope' | 'approve' | 'export' | 'ble' | null
  >(null);
  const [selected, choose] = useState<Kind[]>([]);
  const [days, setDays] = useState<1 | 3 | 7>(1);
  const duration = (n: number) => (n === 1 ? t('oneDay') : t('daysWindow', { n }));
  const [doctor, identify] = useState<DoctorIdentity | null>(null);
  const [devices, list] = useState<Device[] | null>(null);
  const [sample, preview] = useState<Sample | null>(null);
  const operation = useRef<AbortController | null>(null);
  useFocusEffect(useCallback(() => () => operation.current?.abort(), []));
  const [a, setA] = useState(''),
    [b, setB] = useState(''),
    [doses, include] = useState(false);
  const [sharing, toggle] = useState(false);
  const [history, showHistory] = useState(false);
  const [pdf, allowPdf] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (demo) return;
      let live = true;
      api<Data>('/vitals')
        .then((res) => {
          if (live) {
            show(res);
            fail('');
          }
        })
        .catch(() => {
          if (live) {
            show(null);
            fail(t('onlineRequired'));
          }
        });
      return () => {
        live = false;
      };
    }, [version, t, demo]),
  );
  if (demo) return <Redirect href="/home" />;
  if (history)
    return (
      <DoctorActivity
        back={() => {
          showHistory(false);
          refresh((n) => n + 1);
        }}
      />
    );
  function reset() {
    operation.current?.abort();
    identify(null);
    list(null);
    preview(null);
    open(null);
    setA('');
    setB('');
    include(false);
    allowPdf(false);
    choose([]);
    setDays(1);
    fail('');
  }
  async function connect(device?: Device) {
    reset();
    open('ble');
    const ctl = new AbortController();
    operation.current = ctl;
    try {
      if (Platform.OS === 'android' && !device) {
        const found = await paired();
        if (!ctl.signal.aborted) list(found);
      } else {
        const reading = await readDevice(kind, ctl.signal, device);
        if (!ctl.signal.aborted) preview(reading);
      }
    } catch {
      if (!ctl.signal.aborted) fail(t('bleError'));
    }
  }
  async function checkDoctor() {
    if (!/^[6-9]\d{9}$/.test(a) || !/^\d{8}$/.test(b)) return fail(t('required'));
    wait(true);
    fail('');
    try {
      identify(await api<DoctorIdentity>('/doctor/preview', { phone: '+91' + a, code: b }));
      open('scope');
    } catch {
      fail(t('codeError'));
    } finally {
      wait(false);
    }
  }
  async function submit(path: string, body?: unknown, method = 'POST') {
    if (busy) return;
    wait(true);
    fail('');
    try {
      await api(path, body, method);
      reset();
      refresh((n) => n + 1);
    } catch (e) {
      fail(
        t(
          e instanceof RequestError && e.status === 409
            ? 'duplicateVital'
            : e instanceof RequestError && e.status === 422
              ? 'required'
              : panel === 'approve'
                ? 'codeError'
                : 'error',
        ),
      );
    } finally {
      wait(false);
    }
  }
  function save() {
    if (panel === 'csv') {
      try {
        void submit('/vitals', parseCSV(a));
      } catch {
        fail(t('required'));
      }
      return;
    }
    if (
      !/^\d{1,4}$/.test(a) ||
      +a < 1 ||
      (kind === 'BP' && (!/^\d{1,4}$/.test(b) || +b < 1 || +a <= +b))
    )
      return fail(t('required'));
    void submit('/vitals', [{ kind, value: +a, diastolic: kind === 'BP' ? +b : null }]);
  }
  const close = () => {
    if (!busy) reset();
  };
  return (
    <Page title={t('vitals')} sub={t('historyWindow')} back={() => router.replace('/home')}>
      <Row wrap>
        <Chip title={t('readings')} selected={!sharing} onPress={() => toggle(false)} />
        <Chip title={t('doctorShare')} selected={sharing} onPress={() => toggle(true)} />
      </Row>
      {!panel && <Notice text={error} />}
      {!data ? (
        error ? (
          <Button title={t('retry')} onPress={() => refresh((n) => n + 1)} />
        ) : (
          <Label>{t('loading')}</Label>
        )
      ) : sharing ? (
        <>
          <Label>{t('consentHint')}</Label>
          <Button
            title={t('doctorHistory')}
            kind="outline"
            onPress={() => showHistory(true)}
            disabled={busy}
          />
          <Button
            title={t('pair')}
            onPress={() => {
              reset();
              open('pair');
            }}
          />
          {data.shares.map((s) => (
            <Card key={s.id}>
              <Registration doctor={s.doctor} />
              <Label bold>{s.phone}</Label>
              <Label>{(s.vital_kinds ?? kinds).map((k) => t(k)).join(' · ')}</Label>
              <Label>{t(s.include_doses ? 'withDoses' : 'vitalsOnly')}</Label>
              <Label>{t(s.allow_pdf ? 'pdfAllowed' : 'viewOnly')}</Label>
              <Label>
                {t('expires')} · {stamp(s.expires_at)}
              </Label>
              {s.include_doses && (
                <Button
                  title={t('stopDoses')}
                  kind="outline"
                  disabled={busy}
                  onPress={() => void submit('/doctor/consent/' + s.id + '/doses', undefined, 'DELETE')}
                />
              )}
              {s.allow_pdf && (
                <>
                  <Label size={16}>{t('pdfWarning')}</Label>
                  <Button
                    title={t('stopPdf')}
                    kind="outline"
                    disabled={busy}
                    onPress={() => void submit('/doctor/consent/' + s.id + '/pdf', undefined, 'DELETE')}
                  />
                </>
              )}
              <Button
                title={t('removeAccess')}
                kind="danger"
                loading={busy}
                onPress={() => void submit('/doctor/consent/' + s.id, undefined, 'DELETE')}
              />
            </Card>
          ))}
          {!data.shares.length && <Label>{t('noShares')}</Label>}
        </>
      ) : (
        <>
          <Picker kind={kind} pick={pick} />
          <Button
            title={t('addVital')}
            onPress={() => {
              reset();
              open('manual');
            }}
          />
          <Row wrap>
            <Chip title={t('bluetooth')} selected={false} onPress={() => void connect()} />
            <Chip
              title={t('importCSV')}
              selected={false}
              onPress={() => {
                reset();
                open('csv');
              }}
            />
            {!!data.readings.length && (
              <Chip
                title={t('exportCSV')}
                selected={false}
                onPress={() => {
                  reset();
                  open('export');
                }}
              />
            )}
          </Row>
          <Readings
            key={kind}
            items={data.readings}
            kind={kind}
            remove={(id) => submit('/vitals/' + id, undefined, 'DELETE')}
          />
        </>
      )}
      {panel && (
        <Sheet
          key={panel}
          title={
            panel === 'ble'
              ? t('bluetooth')
              : panel === 'manual'
                ? t(kind)
                : t(panel === 'csv' ? 'importCSV' : panel === 'export' ? 'exportCSV' : 'doctorShare')
          }
          onClose={close}
        >
          {panel === 'ble' &&
            (sample ? (
              <>
                <Label bold>{t(kind)}</Label>
                <Label heavy size={28}>
                  {sample.value}
                  {sample.diastolic ? '/' + sample.diastolic : ''} {units[kind]}
                </Label>
                <Label>{stamp(sample.measured_at)}</Label>
                <Label>{t('checkMeter')}</Label>
              </>
            ) : devices ? (
              <>
                <Label>{t('blePair')}</Label>
                {devices.map((d) => (
                  <Button key={d.id} title={d.name} kind="outline" onPress={() => void connect(d)} />
                ))}
              </>
            ) : (
              !error && <Label>{t('bleWaiting')}</Label>
            ))}
          {panel === 'manual' && (
            <>
              <Field
                label={t(kind === 'BP' ? 'upper' : kind) + ' · ' + units[kind]}
                keyboardType="number-pad"
                maxLength={4}
                value={a}
                onChangeText={(v) => setA(numberText(v))}
              />
              {kind === 'BP' && (
                <Field
                  label={t('lower') + ' · mmHg'}
                  keyboardType="number-pad"
                  maxLength={4}
                  value={b}
                  onChangeText={(v) => setB(numberText(v))}
                />
              )}
            </>
          )}
          {panel === 'csv' && (
            <>
              <Label size={16}>{t('csvHint')}</Label>
              <Label size={15}>BP · mmHg / GLUCOSE · mg/dL / PULSE · bpm</Label>
              <Field
                multiline
                label={header}
                placeholder={new Date().toISOString() + ',BP,120,80'}
                maxLength={8000}
                value={a}
                onChangeText={setA}
              />
            </>
          )}
          {panel === 'pair' && (
            <>
              <Field
                label={t('phone') + '  (+91)'}
                value={a}
                maxLength={10}
                keyboardType="number-pad"
                onChangeText={(v) => setA(numberText(v))}
              />
              <Field
                label={t('pairCode')}
                value={b}
                maxLength={8}
                keyboardType="number-pad"
                onChangeText={(v) => setB(numberText(v))}
              />
            </>
          )}
          {panel === 'scope' && (
            <>
              <Label bold>
                {doctor?.full_name} · +91{a}
              </Label>
              <Label bold>{t('chooseVitals')}</Label>
              <Row wrap>
                {kinds.map((k) => (
                  <Chip
                    key={k}
                    title={t(k)}
                    selected={selected.includes(k)}
                    onPress={() =>
                      choose((prev) => (prev.includes(k) ? prev.filter((v) => v !== k) : [...prev, k]))
                    }
                  />
                ))}
              </Row>
              <Label bold>{t('accessLength')}</Label>
              <Row wrap>
                {([1, 3, 7] as const).map((n) => (
                  <Chip
                    key={n}
                    role="radio"
                    title={duration(n)}
                    selected={days === n}
                    onPress={() => setDays(n)}
                  />
                ))}
              </Row>
              <Chip title={t('includeDoses')} selected={doses} onPress={() => include(!doses)} />
              <Chip title={t('allowPdf')} selected={pdf} onPress={() => allowPdf(!pdf)} />
              <Label size={15}>{t('pdfWarning')}</Label>
            </>
          )}
          {panel === 'approve' && (
            <>
              {doctor && <Registration doctor={doctor} />}
              <Label bold>+91{a}</Label>
              <Label bold>{selected.map((k) => t(k)).join(' · ')}</Label>
              <Label>{t('accessFor', { duration: duration(days) })}</Label>
              <Label>{t(doses ? 'withDoses' : 'vitalsOnly')}</Label>
              <Label bold>{t(pdf ? 'pdfAllowed' : 'viewOnly')}</Label>
              {pdf && <Label>{t('pdfWarning')}</Label>}
              <Label>{t('consentHint')}</Label>
              <Button kind="outline" title={t('edit')} disabled={busy} onPress={() => open('scope')} />
            </>
          )}
          {panel === 'export' && <Label>{t('exportHint')}</Label>}
          <Notice text={error} />
          {panel === 'ble' ? (
            sample ? (
              <Button
                title={t('save')}
                loading={busy}
                onPress={() => void submit('/vitals', [sample])}
              />
            ) : error || devices?.length === 0 ? (
              <Button title={t('retry')} onPress={() => void connect()} />
            ) : null
          ) : panel === 'pair' ? (
            <Button title={t('continue')} onPress={checkDoctor} loading={busy} />
          ) : panel === 'scope' ? (
            <Button
              title={t('reviewShare')}
              disabled={!selected.length}
              onPress={() => open('approve')}
            />
          ) : panel === 'approve' ? (
            <Button
              loading={busy}
              title={t('approveShare')}
              onPress={() =>
                void submit('/doctor/consent', {
                  phone: '+91' + a,
                  code: b,
                  approve: true,
                  credential_id: doctor?.id,
                  vital_kinds: selected,
                  access_days: days,
                  include_doses: doses,
                  allow_pdf: pdf,
                })
              }
            />
          ) : panel === 'export' ? (
            <Button
              title={t('exportCSV')}
              onPress={() =>
                void exportCSV(data!.readings)
                  .then(reset)
                  .catch(() => fail(t('error')))
              }
            />
          ) : (
            <Button loading={busy} title={t('save')} onPress={save} />
          )}
          <Button kind="plain" title={t('cancel')} disabled={busy} onPress={close} />
        </Sheet>
      )}
    </Page>
  );
}
