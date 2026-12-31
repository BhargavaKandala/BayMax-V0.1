import { useState } from 'react';
import { Linking, View } from 'react-native';
import { CheckCircle2, MapPin, Phone, Repeat2, Store } from 'lucide-react-native';
import { useApp } from './state';
import { Button, Card, Field, Label, Notice, Row, Sheet } from './ui';
import { C } from './theme/tokens';
import { stamp } from './Vitals';
import type { Medicine } from './Stock';
import { PharmacyFinder } from './Pharmacies';
import { destination, dial, lookup, numberText } from './services/pharmacies';

export const statusKeys = {
  PLANNED: 'planPlanned',
  PLACED: 'planPlaced',
  READY: 'planReady',
  RECEIVED: 'planReceived',
  CANCELLED: 'planCancelled',
} as const;
type Status = keyof typeof statusKeys;
export type Plan = {
  id: string;
  pharmacy_id: string;
  quantity: number;
  received?: number;
  status: Status;
  events: { at: string; role: 'ELDER' | 'CARETAKER'; status: Status }[];
};
export function activePlan(plans?: Plan[]) {
  const latest = plans?.[0];
  return latest && latest.status !== 'RECEIVED' && latest.status !== 'CANCELLED' ? latest : undefined;
}

function Timeline({ plan }: { plan: Plan }) {
  const { t } = useApp();
  return (
    <View style={{ gap: 10 }}>
      {plan.events.map((event) => (
        <Row key={event.status}>
          <CheckCircle2 size={22} color={C.teal} />
          <View style={{ flex: 1 }}>
            <Label bold size={17}>
              {t(statusKeys[event.status])}
            </Label>
            <Label size={15} color={C.muted}>
              {t(event.role === 'ELDER' ? 'planElder' : 'planCarer')} · {stamp(event.at)}
            </Label>
          </View>
        </Row>
      ))}
    </View>
  );
}

export function RefillPlan({
  med,
  canEdit,
  save,
  close,
}: {
  med: Medicine;
  canEdit: boolean;
  save: (changes: Record<string, string | number>) => Promise<void>;
  close: () => void;
}) {
  const { t } = useApp();
  const { remaining, plans = [] } = med.stock!;
  const active = activePlan(plans);
  const history = active ? plans.slice(1) : plans;
  const [mode, show] = useState<'main' | 'new' | 'receive' | 'cancel'>(plans.length ? 'main' : 'new');
  const [shopId, select] = useState('');
  const [finding, find] = useState(false);
  const [amount, enter] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  const shop = active || shopId ? lookup(active?.pharmacy_id ?? shopId) : undefined;
  const receiving = mode === 'receive';
  const valid =
    /^\d{1,4}$/.test(amount) && +amount > 0 && (receiving ? remaining + +amount <= 9999 : !!shop);
  const back = () => {
    if (busy) return;
    if (mode === 'main' || !plans.length) return close();
    enter('');
    select('');
    fail(false);
    show('main');
  };
  async function submit(changes: Record<string, string | number>) {
    if (busy || !canEdit) return;
    wait(true);
    fail(false);
    try {
      await save(changes);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  const advance = (action: 'PLACED' | 'READY' | 'CANCEL' | 'RECEIVE') => {
    if (!active) return;
    void submit({ action, plan_id: active.id, ...(action === 'RECEIVE' ? { added: +amount } : {}) });
  };
  const open = (url: string) => void Linking.openURL(url).catch(() => fail(true));
  if (finding)
    return (
      <PharmacyFinder
        close={() => find(false)}
        choose={(id) => {
          select(id);
          find(false);
        }}
      />
    );
  return (
    <Sheet key={mode} title={t('planTitle')} onClose={back}>
      <View style={{ gap: 4 }}>
        <Label heavy size={23}>
          {med.name}
        </Label>
        <Label size={17} color={C.muted}>
          {med.dosage} · {t('stockTotal', { n: remaining })}
        </Label>
      </View>
      {mode !== 'cancel' && (
        <Label size={17} color={C.muted}>
          {t('planHint')}
        </Label>
      )}
      {error && <Notice text={t('error')} />}
      {(active || shop) && (
        <Card tint={C.soft}>
          {active && (
            <Label heavy color={C.teal}>
              {t(statusKeys[active.status])} · {t('planPills', { n: active.quantity })}
            </Label>
          )}
          <View style={{ gap: 4 }}>
            <Label bold>{shop ? shop.name || t('pharmStore') : t('planMissing')}</Label>
            {!!shop?.area && (
              <Label size={16} color={C.muted}>
                {shop.area}
              </Label>
            )}
          </View>
          {active && mode === 'main' && <Timeline plan={active} />}
        </Card>
      )}
      {canEdit && (mode === 'new' || receiving) && (
        <>
          {!receiving && (
            <Button
              title={t(shop ? 'planChange' : 'pharmTitle')}
              kind="outline"
              icon={Store}
              onPress={() => find(true)}
              disabled={busy}
            />
          )}
          <Field
            label={t(receiving ? 'planActual' : 'planAmount')}
            keyboardType="number-pad"
            value={amount}
            onChangeText={(v) => enter(numberText(v))}
          />
          {!!amount && !valid && (receiving || !!shop) && <Notice text={t('required')} />}
          {receiving && valid && (
            <Label bold color={C.teal}>
              {t('planTotal', { n: remaining + Number(amount) })}
            </Label>
          )}
          <Button
            title={t(receiving ? 'planConfirm' : 'planSave')}
            disabled={!valid}
            loading={busy}
            onPress={() =>
              receiving
                ? advance('RECEIVE')
                : void submit({ action: 'PLAN', pharmacy_id: shopId, quantity: +amount })
            }
          />
        </>
      )}
      {canEdit && mode === 'cancel' && (
        <>
          <Notice text={t('planCancelHint')} />
          <Button
            title={t('planCancel')}
            kind="danger"
            loading={busy}
            onPress={() => advance('CANCEL')}
          />
        </>
      )}
      {mode === 'main' && (
        <>
          {canEdit && active && (
            <>
              {active.status === 'PLANNED' ? (
                <Button title={t('planPlace')} onPress={() => advance('PLACED')} disabled={busy} />
              ) : (
                <>
                  {active.status === 'PLACED' && (
                    <Button
                      title={t('planMarkReady')}
                      kind="outline"
                      onPress={() => advance('READY')}
                      disabled={busy}
                    />
                  )}
                  <Button title={t('planReceive')} onPress={() => show('receive')} disabled={busy} />
                </>
              )}
            </>
          )}
          {active && shop && (
            <>
              <Label size={16} color={C.muted}>
                {t('pharmVerify')}
              </Label>
              {shop.phone ? (
                <>
                  <Label bold>{shop.phone}</Label>
                  <Button
                    kind="outline"
                    icon={Phone}
                    title={t('openDialer')}
                    onPress={() => open(dial(shop.phone))}
                  />
                </>
              ) : (
                <Label size={16} color={C.muted}>
                  {t('pharmNoPhone')}
                </Label>
              )}
              <Button
                title={t('pharmMap')}
                icon={MapPin}
                kind="outline"
                onPress={() => open(destination(shop))}
              />
            </>
          )}
          {canEdit &&
            (active ? (
              <Button
                kind="plain"
                title={t('planCancel')}
                disabled={busy}
                onPress={() => show('cancel')}
              />
            ) : (
              <Button title={t('planNew')} disabled={busy} onPress={() => show('new')} />
            ))}
          {!!history.length && <Label bold>{t('planHistory')}</Label>}
          {history.map((p, i) => {
            const previous = lookup(p.pharmacy_id);
            return (
              <Card key={p.id} tint={C.soft}>
                <Label heavy color={C.teal}>
                  {t(statusKeys[p.status])} {p.received ? '· +' + p.received : ''}
                </Label>
                <View style={{ gap: 4 }}>
                  <Label bold>{previous ? previous.name || t('pharmStore') : t('planMissing')}</Label>
                  {!!previous?.area && <Label size={16}>{previous.area}</Label>}
                  <Label size={17}>{t('planPills', { n: p.quantity })}</Label>
                </View>
                {i === 0 ? (
                  <Timeline plan={p} />
                ) : (
                  <Label size={16}>{stamp(p.events[p.events.length - 1].at)}</Label>
                )}
                {!active && canEdit && previous && (
                  <Button
                    icon={Repeat2}
                    kind="outline"
                    title={t('planAgain')}
                    disabled={busy}
                    onPress={() =>
                      void submit({ action: 'PLAN', pharmacy_id: p.pharmacy_id, quantity: p.quantity })
                    }
                  />
                )}
              </Card>
            );
          })}
        </>
      )}
      <Button title={t(mode === 'main' ? 'done' : 'back')} kind="plain" disabled={busy} onPress={back} />
    </Sheet>
  );
}
