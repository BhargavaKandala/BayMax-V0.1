import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  useFonts,
  Manrope_500Medium,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import { Provider, useApp } from '@/state';
import { C } from '@/theme/tokens';
function Routes() {
  const { user, step, expired } = useApp();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        contentStyle: { backgroundColor: C.bg },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="join" />
      <Stack.Protected guard={!user || expired || step === 3 || step === 4}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={user?.role === 'ELDER'}>
        <Stack.Screen name="(elder)" />
      </Stack.Protected>
      <Stack.Protected guard={user?.role === 'CARETAKER'}>
        <Stack.Screen name="(caretaker)" />
      </Stack.Protected>
    </Stack>
  );
}
export default function Root() {
  const [ready, error] = useFonts({ Manrope_500Medium, Manrope_700Bold, Manrope_800ExtraBold });
  if (!ready && !error) return null;
  return (
    <Provider>
      <StatusBar style="dark" />
      <Routes />
    </Provider>
  );
}
