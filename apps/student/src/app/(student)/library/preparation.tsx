import { useLocalSearchParams } from 'expo-router';
import { DeviceConnectivity } from '../../../preparation/connectivity';
import { PreparationScreen } from '../../../preparation/PreparationScreen';

export default function Preparation() {
  const { scenario } = useLocalSearchParams<{ scenario?: string }>();
  return (
    <DeviceConnectivity>
      <PreparationScreen scenarioId={typeof scenario === 'string' ? scenario : undefined} />
    </DeviceConnectivity>
  );
}
