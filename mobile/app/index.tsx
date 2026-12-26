import { Redirect } from 'expo-router';
import { useApp, destination } from '@/state';
export default function Index() {
  const { user, step } = useApp();
  return <Redirect href={destination(user, step)} />;
}
