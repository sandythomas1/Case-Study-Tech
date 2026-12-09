import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { reportPreview, reportPreviewEnabled } from '../../../report/build';
import type { ScenarioNames } from '../../../report/contract';
import { readReport, type ReportReading } from '../../../report/readReport';
import { ReportScreen } from '../../../report/ReportScreen';

type Opened = { reading: ReportReading | undefined; scenario?: ScenarioNames };

// The report for the attempt that just ended, from app memory only (REP-1). No producer hands one over
// yet (live grading is #35, deliverable 2), so a deploy build shows "No feedback report is open."
// A development or preview build can open a synthetic fixture by name for QA, such as
// /library/report?preview=scored-standard (src/report/preview.ts lists the names). A deploy build
// has no preview and ignores the parameter.
function open(previewName: string | undefined): Opened {
  const fixture = previewName && reportPreview ? reportPreview.open(previewName) : undefined;
  if (!fixture) return { reading: undefined };
  return { reading: readReport(fixture.document, { allowSynthetic: reportPreviewEnabled }), scenario: fixture.scenario };
}

export default function Report() {
  const { preview } = useLocalSearchParams<{ preview?: string }>();
  // Read once: the report stays in this screen's memory for as long as it is open.
  const [opened] = useState(() => open(typeof preview === 'string' ? preview : undefined));
  return <ReportScreen reading={opened.reading} scenario={opened.scenario} />;
}
