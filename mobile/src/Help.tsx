import React, { useCallback, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Check, MapPin, Phone, Siren, X } from 'lucide-react-native';
import { useApp } from './state';
import { Button, Card, Label, Notice, Row, Sheet } from './ui';
import { C } from './theme/tokens';
import { api, RequestError } from './services/apiClient';

type Point = { latitude: number; longitude: number };
type Help = {
  id: string;
  expires_at: string;
  seen: boolean;
  shared: boolean;
  elder_name?: string;
  phone_number?: string;
  location?: Point;
};
type Result = { requests: Help[] };

function useHelp() {
  const { user } = useApp();
  const [items, set] = useState<Help[]>([]);
  const [offline, warn] = useState(false);
  const revision = useRef(0);
  const replace = (items: Help[]) => {
    revision.current++;
    set(items);
    warn(false);
  };
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      let pending = false;
      set([]);
      async function poll() {
        if (!alive || pending || AppState.currentState !== 'active') return;
        const start = revision.current;
        pending = true;
        try {
          const result = await api<Result>('/sos');
          if (alive && revision.current === start) replace(result.requests);
        } catch {
          if (alive && revision.current === start) {
            warn(true);
            set((previous) => previous.filter((item) => Date.parse(item.expires_at) > Date.now()));
          }
        } finally {
          pending = false;
        }
      }
      void poll();
      const timer = setInterval(poll, 5000);
      const listener = AppState.addEventListener('change', (next) => {
        if (next === 'active') void poll();
      });
      return () => {
        alive = false;
        clearInterval(timer);
        listener.remove();
      };
    }, [user?.id]),
  );
  return { items, replace, offline };
}

async function onePoint(): Promise<Point> {
  if (Platform.OS === 'web') {
    const pos = await new Promise<GeolocationPosition>((ok, fail) =>
      navigator.geolocation.getCurrentPosition(ok, fail, { timeout: 8000, maximumAge: 0 }),
    );
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  }
  const location = await import('expo-location');
  if (!(await location.requestForegroundPermissionsAsync()).granted) throw Error('permission');
  const result = await location.getCurrentPositionAsync({ accuracy: location.Accuracy.Balanced });
  return { latitude: result.coords.latitude, longitude: result.coords.longitude };
}

export function HelpButton() {
  const { user, t } = useApp();
  const { items, replace, offline } = useHelp();
  const [open, show] = useState(false);
  const [busy, wait] = useState(false);
  const [holding, hold] = useState(false);
  const [locating, locate] = useState(false);
  const [point, select] = useState<(Point & { at: number }) | null>(null);
  const [error, fail] = useState('');
  const request = items[0];
  const contact = user?.emergency_contact;
  const version = useRef(0);
  function reset() {
    version.current++;
    select(null);
    locate(false);
    fail('');
  }
  async function share() {
    reset();
    if (point || locating) return;
    const id = version.current;
    locate(true);
    const timer = setTimeout(() => {
      if (id === version.current) {
        reset();
        fail(t('sosNoLocation'));
      }
    }, 12000);
    try {
      const value = await onePoint();
      if (id === version.current) select({ ...value, at: Date.now() });
    } catch {
      if (id === version.current) fail(t('sosNoLocation'));
    } finally {
      clearTimeout(timer);
      if (id === version.current) locate(false);
    }
  }
  async function send(withPoint: boolean) {
    if (busy || request) return;
    show(true);
    const here = withPoint ? point : null;
    reset();
    if (here && Date.now() - here.at > 60000) return fail(t('sosNoLocation'));
    wait(true);
    try {
      const body = here ? { location: { latitude: here.latitude, longitude: here.longitude } } : {};
      const result = await api<Result>('/sos', body);
      replace(result.requests);
    } catch (e) {
      fail(t(e instanceof RequestError && e.status === 409 ? 'sosNobody' : 'sosFailed'));
    } finally {
      wait(false);
    }
  }
  async function close() {
    if (!request) return;
    wait(true);
    try {
      await api('/sos/' + request.id, undefined, 'DELETE');
      replace([]);
      reset();
      show(false);
    } catch {
      fail(t('sosFailed'));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('sosTitle')}
        accessibilityHint={t('sosHold')}
        delayLongPress={3000}
        disabled={busy}
        onPressIn={() => hold(true)}
        onPressOut={() => hold(false)}
        onPress={() => {
          reset();
          show(true);
        }}
        onLongPress={() => (request ? show(true) : void send(false))}
        style={{
          backgroundColor: holding || request ? C.red : C.rose,
          borderColor: C.red,
          minHeight: 66,
          padding: 12,
          borderRadius: 18,
          borderWidth: 2,
          justifyContent: 'center',
        }}
      >
        <Row>
          <Siren color={holding || request ? C.white : C.red} size={28} />
          <View style={{ flex: 1 }}>
            <Label bold color={holding || request ? C.white : C.red}>
              {request ? t(request.seen ? 'sosSeen' : 'sosWaiting') : t('sosHold')}
            </Label>
          </View>
        </Row>
      </Pressable>
      {open && (
        <Sheet
          title={t('sosTitle')}
          onClose={() => {
            reset();
            show(false);
          }}
        >
          <Label>{t('sosHint')}</Label>
          {contact && /^\+91[6-9]\d{9}$/.test(contact) && (
            <Button
              title={t('call') + ' ' + contact}
              icon={Phone}
              onPress={() => void Linking.openURL('tel:' + contact).catch(() => fail(t('error')))}
            />
          )}
          {request ? (
            <>
              <Notice
                good={request.seen && !offline}
                text={t(request.seen ? 'sosSeen' : 'sosWaiting')}
              />
              {request.shared && <Label>{t('sosShared')}</Label>}
              {offline && <Notice text={t('onlineRequired')} />}
              <Button title={t('sosClose')} kind="outline" icon={X} onPress={close} loading={busy} />
            </>
          ) : (
            <>
              <Button
                title={t(point || locating ? 'sosRemove' : 'sosLocation')}
                icon={MapPin}
                kind={point ? 'soft' : 'outline'}
                disabled={busy}
                onPress={share}
              />
              <Button
                title={t(point ? 'sosSendPoint' : 'sosSend')}
                icon={Siren}
                kind="danger"
                loading={busy}
                onPress={() => void send(true)}
              />
            </>
          )}
          {!!error && <Notice text={error} />}
        </Sheet>
      )}
    </>
  );
}

export function HelpCards() {
  const { t } = useApp();
  const { items, replace, offline } = useHelp();
  const [failed, fail] = useState(false);
  async function seen(item: Help) {
    try {
      await api('/sos/' + item.id + '/seen', {});
      replace((await api<Result>('/sos')).requests);
      fail(false);
    } catch {
      fail(true);
    }
  }
  return (
    <>
      {items.map((item) => (
        <Card key={item.id} tint={C.rose}>
          <Label bold color={C.red}>
            {t('sosTitle')} · {item.elder_name}
          </Label>
          <Label>{t('sosNotice')}</Label>
          {item.phone_number && (
            <Button
              icon={Phone}
              title={t('call') + ' ' + item.phone_number}
              onPress={() => void Linking.openURL('tel:' + item.phone_number).catch(() => fail(true))}
            />
          )}
          {item.location && (
            <Button
              kind="outline"
              icon={MapPin}
              title={t('sosMap')}
              onPress={() =>
                void Linking.openURL(
                  'https://www.google.com/maps/search/?api=1&query=' +
                    item.location!.latitude +
                    ',' +
                    item.location!.longitude,
                ).catch(() => fail(true))
              }
            />
          )}
          {item.seen ? (
            <Label bold>{t('sosSeen')}</Label>
          ) : (
            <Button kind="soft" icon={Check} title={t('sosConfirm')} onPress={() => void seen(item)} />
          )}
          {(failed || offline) && <Notice text={t('onlineRequired')} />}
        </Card>
      ))}
    </>
  );
}
