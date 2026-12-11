import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { documentTitle } from '../../../access/copy';
import { libraryTitle } from '../../../library/copy';

export default function LibraryLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'none' }}>
      <Stack.Screen name="index" options={{ title: documentTitle(libraryTitle(Platform.OS)) }} />
      <Stack.Screen name="preparation" options={{ title: 'Preparation' }} />
      <Stack.Screen name="session" options={{ title: 'Session' }} />
      <Stack.Screen name="report" options={{ title: 'Report' }} />
    </Stack>
  );
}
