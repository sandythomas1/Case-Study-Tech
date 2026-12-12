import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { reportPreview, reportPreviewEnabled } from '../../../report/build';
import type { ScenarioNames } from '../../../report/contract';
import { clearReport, handedReport } from '../../../report/handoff';
import { readReport, type ReportReading } from '../../../report/readReport';
import { ReportScreen, type GradingFailed } from '../../../report/ReportScreen';

type Opened = { reading: ReportReading | GradingFailed | undefined; scenario?: ScenarioNames };

// The report for the attempt that just ended, from app memory only (REP-1). The session screen hands
// it over when a session ends graded (#68), and the reader judges it here: a deploy build refuses a
// synthetic one (contract §2). With nothing handed over, a deploy build shows "No feedback report is
// open." A development or preview build can then open a synthetic fixture by name for QA, such as
// /library/report?preview=scored-standard (src/report/preview.ts lists the names). A deploy build
// has no preview and ignores the parameter.
function open(previewName: string | undefined): Opened {
  const handed = handedReport();
  if (handed?.kind === 'report') {
    return { reading: readReport(handed.document, { allowSynthetic: reportPreviewEnabled }), scenario: handed.scenario };
  }
  if (handed?.kind === 'grading-failed') return { reading: { kind: 'grading-failed', crisis: handed.scenarioId === 'crisis_risk' } };
  const fixture = previewName && reportPreview ? reportPreview.open(previewName) : undefined;
  if (!fixture) return { reading: undefined };
  return { reading: readReport(fixture.document, { allowSynthetic: reportPreviewEnabled }), scenario: fixture.scenario };
}

export default function Report() {
  const { preview } = useLocalSearchParams<{ preview?: string }>();
  // Read once: the report stays in this screen's memory for as long as it is open.
  const [opened] = useState(() => open(typeof preview === 'string' ? preview : undefined));
  // Once on screen, the handed report is this screen's alone: it can't be opened again (REP-1).
  useEffect(() => clearReport(), []);
  return <ReportScreen reading={opened.reading} scenario={opened.scenario} />;
}
