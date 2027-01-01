import { useCallback, useState } from 'react';
import { AppState, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { IndianRupee, PackagePlus, Pill } from 'lucide-react-native';
import { useApp } from './state';
import { api, RequestError } from './services/apiClient';
import { Button, Card, Field, Label, Notice, Row, Sheet } from './ui';
import { C } from './theme/tokens';
import { stamp } from './Vitals';
import { PharmacyFinder } from './Pharmacies';
import { numberText } from './services/pharmacies';
import { activePlan, RefillPlan, statusKeys, type Plan } from './RefillPlan';
import { Prices } from './Prices';
import type { Quote } from './services/prices';

const levels = {
  SHORT: 'stockShort',
  REFILL: 'stockRefill',
  LOW: 'stockLow',
  RECOUNT: 'stockRecount',
  OK: 'stockOk',
} as const;

type Stock = {
  remaining: number;
  per_dose: number;
  alert_days: number;
  days: number | null;
  level: keyof typeof levels;
  revision: string;
  refills: { at: string; added: number; total: number }[];
  plans: Plan[];
  quotes: Quote[];
};
export type Medicine = {
  id: string;
  name: string;
  dosage: string;
  schedule_at: string;
  stock: Stock | null;
};
type Action = 'COUNT' | 'REFILL' | 'STOP';

function Form({
  med,
  action,
  save,
  cancel,
}: {
  med: Medicine;
  action: Action;
  save: (changes: Record<string, number>) => Promise<void>;
  cancel: () => void;
}) {
  const { t } = useApp();
  const [count, input] = useState('');
  const [units, setUnits] = useState(
    med.stock && med.stock.level !== 'RECOUNT' ? String(med.stock.per_dose) : '',
  );
  const [days, setDays] = useState(String(med.stock?.alert_days ?? 7));
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  const refill = action === 'REFILL',
    stop = action === 'STOP';
  const valid =
    stop ||
    (/^\d{1,4}$/.test(count) &&
      (refill
        ? +count > 0 && +count + (med.stock?.remaining ?? 0) <= 9999
        : /^\d{1,2}$/.test(units) && +units > 0 && /^\d{1,2}$/.test(days) && +days >= 3 && +days <= 30));
  async function submit() {
    if (!valid || busy) return;
    wait(true);
    try {
      if (stop) await save({});
      else if (refill) await save({ added: +count });
      else await save({ remaining: +count, per_dose: +units, alert_days: +days });
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Label heavy size={23}>
        {med.name}
      </Label>
      <Label color={C.muted}>{med.dosage}</Label>
      {stop ? (
        <Label>{t('stockDelete')}</Label>
      ) : (
        <>
          {!refill && <Label size={17}>{t('stockWhole')}</Label>}
          <Field
            label={t(refill ? 'stockAdded' : 'stockCount')}
            keyboardType="number-pad"
            value={count}
            onChangeText={(v) => input(numberText(v))}
          />
          {refill ? (
            valid && (
              <Label bold color={C.teal}>
                {t('stockTotal', { n: (med.stock?.remaining ?? 0) + Number(count) })}
              </Label>
            )
          ) : (
            <>
              <Field
                label={t('stockUnits')}
                keyboardType="number-pad"
                value={units}
                onChangeText={(v) => setUnits(numberText(v))}
              />
              <Field
                label={t('stockDays')}
                keyboardType="number-pad"
                value={days}
                onChangeText={(v) => setDays(numberText(v))}
              />
            </>
          )}
          {!!count && !valid && (refill || !!units) && <Notice text={t('required')} />}
        </>
      )}
      {error && <Notice text={t('error')} />}
      <Button
        title={t(stop ? 'stockStop' : 'save')}
        kind={stop ? 'danger' : 'primary'}
        onPress={submit}
        disabled={!valid}
        loading={busy}
      />
      <Button title={t('cancel')} kind="plain" disabled={busy} onPress={cancel} />
    </>
  );
}

export function MedicineSupply({ elderId, canEdit }: { elderId: string; canEdit: boolean }) {
  const { t } = useApp();
  const path = '/elders/' + elderId + '/stock';
  const [items, list] = useState<Medicine[] | null>(null);
  const [error, fail] = useState(false);
  const [conflict, warn] = useState(false);
  const [visible, show] = useState(false);
  const [finder, locate] = useState(false);
  const [form, edit] = useState<{ med: Medicine; action: Action } | null>(null);
  const [panel, open] = useState<{ id: string; page: 'prices' | 'plan' } | null>(null);
  const selected = items?.find((m) => m.id === panel?.id && m.stock && m.stock.level !== 'RECOUNT');
  const Details = panel?.page === 'prices' ? Prices : RefillPlan;
  const [version, refresh] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let live = true,
        running = false;
      async function load() {
        if (!live || running || AppState.currentState !== 'active') return;
        running = true;
        try {
          const data = await api<{ items: Medicine[] }>(path);
          if (live) {
            list(data.items);
            open((view) =>
              view && data.items.some((m) => m.id === view.id && m.stock && m.stock.level !== 'RECOUNT')
                ? view
                : null,
            );
            fail(false);
          }
        } catch (e) {
          if (live) {
            list(null);
            open(null);
            fail(true);
            if (e instanceof RequestError && [401, 403, 404].includes(e.status)) {
              edit(null);
            }
          }
        } finally {
          running = false;
        }
      }
      void load();
      const timer = setInterval(load, 12000);
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') void load();
      });
      return () => {
        live = false;
        clearInterval(timer);
        subscription.remove();
      };
    }, [path, version, visible]),
  );

  const alerts = items?.filter((m) => m.stock && m.stock.level !== 'OK') ?? [];
  function close() {
    show(false);
    edit(null);
    open(null);
    warn(false);
  }
  async function save(med: Medicine, changes: Record<string, string | number>) {
    try {
      const saved = await api<Medicine>(path + '/' + med.id, {
        revision: med.stock?.revision ?? null,
        schedule_at: med.schedule_at,
        ...changes,
      });
      list((old) => old?.map((m) => (m.id === saved.id ? saved : m)) ?? null);
      if (changes.action === 'PLAN' && changes.quote_id) open({ id: saved.id, page: 'plan' });
      warn(false);
    } catch (e) {
      if (!(e instanceof RequestError) || ![403, 404, 409].includes(e.status)) throw e;
      list(null);
      open(null);
      warn(true);
    }
    edit(null);
    refresh((n) => n + 1);
  }
  return (
    <>
      {!!alerts.length && (
        <Card tint={C.pale}>
          {alerts.map((m) => (
            <View key={m.id} accessibilityLiveRegion="polite">
              <Label bold color={C.brown}>
                {t(levels[m.stock!.level])}
              </Label>
              <Label>
                {m.name}
                {m.stock!.level !== 'RECOUNT' && ' · ' + t('stockTotal', { n: m.stock!.remaining })}
              </Label>
            </View>
          ))}
        </Card>
      )}
      <Button icon={Pill} title={t('stockTitle')} kind="outline" onPress={() => show(true)} />
      {finder && <PharmacyFinder close={() => locate(false)} />}
      {selected && (
        <Details
          key={selected.stock!.revision}
          med={selected}
          canEdit={canEdit}
          save={(changes) => save(selected, changes)}
          close={() => open(null)}
        />
      )}
      {visible && !finder && !selected && (
        <Sheet key={form?.med.id ?? 'list'} title={t('stockTitle')} onClose={close}>
          {form && canEdit ? (
            <Form
              {...form}
              save={(changes) => save(form.med, { action: form.action, ...changes })}
              cancel={() => edit(null)}
            />
          ) : (
            <>
              {conflict && <Notice text={t('stockChanged')} />}
              {!!alerts.length && (
                <Button title={t('pharmTitle')} kind="outline" onPress={() => locate(true)} />
              )}
              {error ? (
                <>
                  <Notice text={t('onlineRequired')} />
                  <Button title={t('retry')} onPress={() => refresh((n) => n + 1)} />
                </>
              ) : !items ? (
                <Label>{t('loading')}</Label>
              ) : !items.length ? (
                <Label>{t('noMedicines')}</Label>
              ) : (
                <>
                  <Label size={17} color={C.muted}>
                    {t('stockHint')}
                  </Label>
                  {items.map((m) => {
                    const s = m.stock;
                    const recount = s?.level === 'RECOUNT';
                    const active = activePlan(s?.plans);
                    const tint = s && s.level !== 'OK' ? C.pale : C.soft;
                    const color = s && s.level !== 'OK' ? C.brown : C.teal;
                    return (
                      <Card key={m.id} tint={s ? tint : C.white}>
                        <View style={{ gap: 4 }}>
                          <Label heavy size={23}>
                            {m.name}
                          </Label>
                          <Label color={C.muted}>{m.dosage}</Label>
                        </View>
                        {s ? (
                          <>
                            <Label bold color={color}>
                              {t(levels[s.level])}
                            </Label>
                            {!recount && (
                              <>
                                <View style={{ gap: 5 }}>
                                  <Label heavy size={26}>
                                    {t('stockTotal', { n: s.remaining })}
                                  </Label>
                                  <Label>{t('stockEstimate', { n: s.days! })}</Label>
                                  <Label size={16} color={C.muted}>
                                    {t('stockSettings', { units: s.per_dose, days: s.alert_days })}
                                  </Label>
                                </View>
                                {active && (
                                  <Label bold color={C.teal}>
                                    {t(statusKeys[active.status])} ·{' '}
                                    {t('planPills', { n: active.quantity })}
                                  </Label>
                                )}
                                {(canEdit || !!s.plans?.length) && (
                                  <Button
                                    kind={active ? 'primary' : 'outline'}
                                    title={t(s.plans?.length ? 'planTitle' : 'planNew')}
                                    onPress={() => open({ id: m.id, page: 'plan' })}
                                  />
                                )}
                                {(canEdit || !!s.quotes?.length) && (
                                  <Button
                                    kind="outline"
                                    icon={IndianRupee}
                                    title={t('priceTitle')}
                                    onPress={() => open({ id: m.id, page: 'prices' })}
                                  />
                                )}
                                {canEdit && !active && (
                                  <Button
                                    icon={PackagePlus}
                                    title={t('stockAdd')}
                                    onPress={() => edit({ med: m, action: 'REFILL' })}
                                  />
                                )}
                              </>
                            )}
                            {canEdit && !active && (
                              <Button
                                kind="outline"
                                title={t('stockAdjust')}
                                onPress={() => edit({ med: m, action: 'COUNT' })}
                              />
                            )}
                            {!!s.refills.length && (
                              <View style={{ gap: 8 }}>
                                <Label bold>{t('stockHistory')}</Label>
                                {s.refills.map((r) => (
                                  <Row key={r.at} wrap>
                                    <Label color={C.teal} bold>
                                      +{r.added}
                                    </Label>
                                    <Label size={16}>{stamp(r.at)}</Label>
                                  </Row>
                                ))}
                              </View>
                            )}
                            {canEdit && !active && (
                              <Button
                                kind="plain"
                                title={t('stockStop')}
                                onPress={() => edit({ med: m, action: 'STOP' })}
                              />
                            )}
                          </>
                        ) : canEdit ? (
                          <Button
                            title={t('stockStart')}
                            onPress={() => edit({ med: m, action: 'COUNT' })}
                          />
                        ) : (
                          <Label>{t('stockOff')}</Label>
                        )}
                      </Card>
                    );
                  })}
                </>
              )}
              <Button kind="plain" title={t('done')} onPress={close} />
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
