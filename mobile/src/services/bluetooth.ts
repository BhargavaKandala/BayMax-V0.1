import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import type { Kind } from '../Vitals';
import { decode } from './bleReading';

export type Device = { id: string; name: string };
const bridge = NativeModules.VitalBluetooth;
export async function paired(): Promise<Device[]> {
  if (
    Number(Platform.Version) >= 31 &&
    (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT)) !== 'granted'
  )
    throw Error();
  return bridge.paired();
}

export async function readDevice(kind: Kind, signal: AbortSignal, device?: Device) {
  if (device) {
    const cancel = () => bridge.cancel();
    signal.addEventListener('abort', cancel);
    try {
      const bytes = await bridge.read(device.id, kind);
      return decode(kind, new DataView(Uint8Array.from(bytes).buffer));
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }
  const [service, measurement] = {
    BP: [0x1810, 0x2a35],
    GLUCOSE: [0x1808, 0x2a18],
    PULSE: [0x180d, 0x2a37],
  }[kind];
  const bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth;
  if (!bluetooth) throw Error();
  const meter = await bluetooth.requestDevice({ filters: [{ services: [service] }] });
  if (signal.aborted) throw Error();
  const gatt = meter.gatt;
  let stop: () => void;
  const packet = new Promise<DataView>((resolve, reject) => {
    stop = () => reject(Error());
    void (async () => {
      const server = await gatt.connect();
      if (signal.aborted || done) {
        gatt.disconnect();
        return;
      }
      const svc = await server.getPrimaryService(service);
      const value = await svc.getCharacteristic(measurement);
      let last: DataView | undefined;
      let requested = false;
      value.addEventListener('characteristicvaluechanged', () => {
        if (!value.value) return reject(Error());
        if (kind !== 'GLUCOSE') return resolve(value.value);
        if (!requested) return;
        if (last) return reject(Error());
        last = value.value;
      });
      await value.startNotifications();
      if (kind !== 'GLUCOSE') return;
      const context = await svc.getCharacteristic(0x2a34).catch((err) => {
        if (err.name !== 'NotFoundError') throw err;
      });
      if (context) await context.startNotifications();
      const control = await svc.getCharacteristic(0x2a52);
      control.addEventListener('characteristicvaluechanged', () => {
        const result = control.value;
        if (last && result?.byteLength === 4 && result.getUint32(0) === 0x06000101) resolve(last);
        else reject(Error());
      });
      await control.startNotifications();
      if (done || signal.aborted) return;
      requested = true;
      await control.writeValueWithResponse(Uint8Array.of(1, 6));
    })().catch(reject);
  });
  let done = false;
  const timeout = setTimeout(stop!, 60000);
  signal.addEventListener('abort', stop!);
  meter.addEventListener('gattserverdisconnected', stop!);
  try {
    return decode(kind, await packet);
  } finally {
    done = true;
    clearTimeout(timeout);
    signal.removeEventListener('abort', stop!);
    meter.removeEventListener('gattserverdisconnected', stop!);
    gatt.disconnect();
  }
}

// Web Bluetooth is optional in browsers and absent from TypeScript's standard DOM types.
interface Characteristic extends EventTarget {
  value?: DataView;
  startNotifications(): Promise<unknown>;
  writeValueWithResponse(bytes: Uint8Array): Promise<void>;
}
interface Bluetooth {
  requestDevice(options: { filters: { services: number[] }[] }): Promise<
    EventTarget & {
      gatt: {
        connect(): Promise<{
          getPrimaryService(
            id: number,
          ): Promise<{ getCharacteristic(id: number): Promise<Characteristic> }>;
        }>;
        disconnect(): void;
      };
    }
  >;
}
