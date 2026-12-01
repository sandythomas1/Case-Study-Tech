import { useEffect, useState } from 'react';
import { DeviceConnectivity } from '../../../preparation/connectivity';
import { SessionScreen } from '../../../session/SessionScreen';
import { clearStartRequest, readStartRequest } from '../../../session/startRequest';

export default function Session() {
  // The scenario comes only from the start the preparation screen handed over in app memory, never
  // from this screen's URL (R7). It is read once and then spent, so a reload or a deep link finds
  // none and can't pick a conversation up again (R5).
  const [request] = useState(readStartRequest);
  useEffect(() => clearStartRequest(), []);
  return (
    <DeviceConnectivity>
      <SessionScreen request={request} />
    </DeviceConnectivity>
  );
}
