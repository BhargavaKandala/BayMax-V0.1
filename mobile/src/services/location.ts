import { Platform } from 'react-native';

export type Point = { latitude: number; longitude: number };

export async function onePoint(): Promise<Point> {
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
