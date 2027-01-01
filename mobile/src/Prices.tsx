import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronRight, Plus, Store } from 'lucide-react-native';
import { useApp } from './state';
import { Button, Card, Chip, Field, Label, Notice, Row, Sheet } from './ui';
import { C } from './theme/tokens';
import { stamp } from './Vitals';
import type { Medicine } from './Stock';
import { activePlan } from './RefillPlan';
import { PharmacyFinder } from './Pharmacies';
import { lookup, numberText } from './services/pharmacies';
import { readPaise, rupees, unitPrice, sameProduct, type Quote } from './services/prices';

function Summary({ q, detail = false }: { q: Quote; detail?: boolean }) {
  const { t } = useApp();
  const shop = lookup(q.pharmacy_id);
  return (
    <View style={{ gap: 5, flexShrink: 1 }}>
      {q.lowest && (
        <Label bold size={16} color={C.teal}>
          {t('priceLow')}
        </Label>
      )}
      {!q.today && (
        <Label bold size={16} color={C.brown}>
          {t('priceOld')}
        </Label>
      )}
      {!!q.generic_name && <Label bold>{q.generic_name}</Label>}
      <Label bold size={18}>
        {shop ? shop.name || t('pharmStore') : t('planMissing')}
      </Label>
      {(detail || !shop?.name) && !!shop?.area && <Label size={16}>{shop.area}</Label>}
      <Label heavy size={22} color={q.today ? C.teal : C.muted}>
        {unitPrice(q)} {t('priceEach')}
      </Label>
      <Label size={16} color={C.muted}>
        {rupees(q.paise)} · {t('pricePack', { n: q.quantity })}
      </Label>
      {(detail || !q.today) && (
        <Label size={16}>
          {t(q.role === 'ELDER' ? 'planElder' : 'planCarer')} · {stamp(q.checked_at)}
        </Label>
      )}
    </View>
  );
}

export function Prices({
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
  const { quotes = [], plans } = med.stock!;
  const [mode, show] = useState<'list' | 'form' | 'detail' | 'remove'>('list');
  const [id, pick] = useState('');
  const [finding, find] = useState(false);
  const [shopId, select] = useState('');
  const [generic, alternate] = useState(false);
  const [name, write] = useState('');
  const [count, enter] = useState('');
  const [amount, price] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  const current = quotes.find((q) => q.id === id);
  const prescribed = quotes.filter((q) => !q.generic_name);
  const alternatives = quotes.filter((q) => q.generic_name);
  const shop = shopId ? lookup(shopId) : undefined;
  const paise = readPaise(amount);
  const label = generic ? name.trim() : '';
  const replaces = quotes.some((q) => sameProduct(q, shopId, label));
  const full = quotes.length >= 12 && !replaces;
  const valid =
    !!shop && /^\d{1,4}$/.test(count) && +count > 0 && paise > 0 && (!generic || !!label) && !full;
  function start(q?: Quote) {
    select(q?.pharmacy_id ?? '');
    alternate(!!q?.generic_name);
    write(q?.generic_name ?? '');
    enter(q ? String(q.quantity) : '');
    price('');
    fail(false);
    show('form');
  }
  function back() {
    if (busy) return;
    fail(false);
    if (mode === 'list') return close();
    if ((mode === 'form' || mode === 'remove') && current) return show('detail');
    pick('');
    show('list');
  }
  async function submit(data: Record<string, string | number>) {
    if (busy || !canEdit) return;
    wait(true);
    fail(false);
    try {
      await save(data);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  function row(q: Quote) {
    return (
      <Pressable
        key={q.id}
        accessibilityRole="button"
        onPress={() => {
          pick(q.id);
          show('detail');
        }}
        style={({ pressed }) => ({
          padding: 15,
          borderRadius: 18,
          borderWidth: q.lowest ? 2 : 1,
          borderColor: q.lowest ? C.teal : C.line,
          backgroundColor: q.lowest ? C.soft : C.white,
          opacity: pressed ? 0.72 : 1,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        })}
      >
        <Summary q={q} />
        <ChevronRight color={C.teal} size={24} />
      </Pressable>
    );
  }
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
    <Sheet key={mode} title={t('priceTitle')} onClose={back}>
      <View style={{ gap: 4 }}>
        <Label heavy size={23}>
          {med.name}
        </Label>
        <Label size={17} color={C.muted}>
          {med.dosage}
        </Label>
      </View>
      {error && <Notice text={t('error')} />}
      {mode === 'list' && (
        <>
          <Label size={17} color={C.muted}>
            {t('priceHint')}
          </Label>
          {canEdit &&
            (quotes.length >= 12 ? (
              <Notice text={t('priceFull')} />
            ) : (
              <Button title={t('priceAdd')} icon={Plus} onPress={() => start()} />
            ))}
          <Label bold>{t('priceCount', { n: prescribed.filter((q) => q.today).length })}</Label>
          {prescribed.length === 0 && <Label size={17}>{t('priceEmpty')}</Label>}
          {prescribed.map(row)}
          {!!alternatives.length && (
            <>
              <Label heavy>{t('priceGeneric')}</Label>
              <Label size={17}>{t('priceCaution')}</Label>
              {alternatives.map(row)}
            </>
          )}
        </>
      )}
      {mode === 'form' && canEdit && (
        <>
          <Label size={17}>{t('priceShare')}</Label>
          {shop && (
            <View style={{ gap: 4 }}>
              <Label bold>{shop.name || t('pharmStore')}</Label>
              {!!shop.area && <Label size={16}>{shop.area}</Label>}
            </View>
          )}
          {!current && (
            <>
              <Button
                title={t(shop ? 'planChange' : 'pharmTitle')}
                kind="outline"
                icon={Store}
                onPress={() => find(true)}
              />
              <Row wrap>
                <Chip
                  role="radio"
                  title={t('priceSame')}
                  selected={!generic}
                  onPress={() => alternate(false)}
                />
                <Chip
                  role="radio"
                  title={t('priceGeneric')}
                  selected={generic}
                  onPress={() => alternate(true)}
                />
              </Row>
            </>
          )}
          {generic && (
            <>
              <Label size={16}>{t('priceCaution')}</Label>
              {current ? (
                <Label bold>{name}</Label>
              ) : (
                <Field label={t('priceName')} value={name} onChangeText={write} maxLength={80} />
              )}
            </>
          )}
          <Field
            label={t('priceUnits')}
            value={count}
            onChangeText={(v) => enter(numberText(v))}
            keyboardType="number-pad"
          />
          <Field
            label={t('priceAmount')}
            value={amount}
            onChangeText={(v) => price(numberText(v))}
            keyboardType="decimal-pad"
          />
          {full && <Notice text={t('priceFull')} />}
          {replaces && <Label size={16}>{t('priceReplace')}</Label>}
          {valid && (
            <Label heavy color={C.teal}>
              {unitPrice({ paise, quantity: +count })} {t('priceEach')}
            </Label>
          )}
          {!!amount && !paise && <Notice text={t('priceInvalid')} />}
          <Button
            title={t('priceSave')}
            disabled={!valid}
            loading={busy}
            onPress={() =>
              void submit({
                action: 'QUOTE',
                pharmacy_id: shopId,
                product: generic ? 'GENERIC' : 'PRESCRIBED',
                ...(generic ? { generic_name: label } : {}),
                quantity: +count,
                paise,
              })
            }
          />
        </>
      )}
      {current && mode !== 'form' && (
        <>
          <Card tint={C.soft}>
            <Summary q={current} detail />
          </Card>
          {mode === 'remove' ? (
            <>
              <Label>{t('priceDelete')}</Label>
              <Button
                title={t('remove')}
                kind="danger"
                loading={busy}
                onPress={() => void submit({ action: 'REMOVE_QUOTE', quote_id: current.id })}
              />
            </>
          ) : (
            <>
              {!!current.generic_name && <Label size={17}>{t('priceCaution')}</Label>}
              {canEdit && (
                <>
                  {!current.generic_name &&
                    current.today &&
                    !activePlan(plans) &&
                    lookup(current.pharmacy_id) && (
                      <>
                        <Label size={17}>{t('planHint')}</Label>
                        <Button
                          title={t('pricePlan')}
                          disabled={busy}
                          onPress={() =>
                            void submit({
                              action: 'PLAN',
                              pharmacy_id: current.pharmacy_id,
                              quantity: current.quantity,
                              quote_id: current.id,
                            })
                          }
                        />
                      </>
                    )}
                  {lookup(current.pharmacy_id) && (
                    <Button
                      title={t('priceUpdate')}
                      kind="outline"
                      disabled={busy}
                      onPress={() => start(current)}
                    />
                  )}
                  <Button
                    title={t('remove')}
                    kind="plain"
                    disabled={busy}
                    onPress={() => show('remove')}
                  />
                </>
              )}
            </>
          )}
        </>
      )}
      <Button title={t(mode === 'list' ? 'done' : 'back')} kind="plain" disabled={busy} onPress={back} />
    </Sheet>
  );
}
