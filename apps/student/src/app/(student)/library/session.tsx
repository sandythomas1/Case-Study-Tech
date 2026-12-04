import { useEffect, useState } from 'react';
import { DeviceConnectivity } from '../../../preparation/connectivity';
import { SessionScreen } from '../../../session/SessionScreen';
import { clearStartRequest, readStartRequest } from '../../../session/startRequest';
import { voicePort } from '../../../voice/runtime';

export default function Session() {
  // The scenario comes only from the start the preparation screen handed over in app memory, never
  // from this screen's URL (R7). It is read once and then spent, so a reload or a deep link finds
  // none and can't pick a conversation up again (R5). Voice goes through the build's voice adapter,
  // which is none until a live one exists (#43, S7).
  const [request] = useState(readStartRequest);
  useEffect(() => clearStartRequest(), []);
  return (
    <DeviceConnectivity>
      <SessionScreen request={request} voice={voicePort} />
    </DeviceConnectivity>
  );
}
