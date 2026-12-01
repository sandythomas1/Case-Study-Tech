import { PreviewLink, PreviewScreen } from '../../../components/PreviewScreen';
import { readStartRequest } from '../../../session/startRequest';

export default function Session() {
  // The scenario comes only from the start the preparation screen handed over in app memory, never
  // from this screen's URL. Without one (a deep link or a reload) the way back is the library.
  const start = readStartRequest();
  return (
    <PreviewScreen title="Session" actions={<>
      <PreviewLink href="/library/report">Preview Report</PreviewLink>
      {start ? (
        <PreviewLink href={{ pathname: '/library/preparation', params: { scenario: start.scenarioId } }} replace>
          Back to preparation
        </PreviewLink>
      ) : (
        <PreviewLink href="/library" replace>Back to library</PreviewLink>
      )}
    </>}>
      This is where you will practice counseling with a simulated client. Conversations are not available in this preview.
    </PreviewScreen>
  );
}
