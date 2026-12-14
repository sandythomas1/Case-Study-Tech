import { useCallback, useEffect, useRef, useState } from 'react';
import type { NarrativeReport, ScenarioNames } from './contract';
import { reportCopy as copy } from './copy';
import { reportDocumentHtml } from './exportDocument';
import { exportReport, releaseExport } from './exportReport';

export type ReportExport = {
  // An export is running; both Export buttons show as busy and ignore presses.
  exporting: boolean;
  // Builds the PDF from the report on screen and hands it to the device. Resolves false when it
  // failed, so the pressed button can say so; never rejects.
  run(): Promise<boolean>;
};

// Export for the report on screen (#42). The page is built at the moment of export from the report
// held in memory, so it is the report the student is looking at. Nothing is kept afterwards, and
// whatever the platform still holds is released when the screen closes.
export function useReportExport(report: NarrativeReport | undefined, scenario: ScenarioNames | undefined): ReportExport {
  const [exporting, setExporting] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);

  // Opening a report clears any export a killed app left behind; closing it releases this one's.
  useEffect(() => {
    mounted.current = true;
    releaseExport(copy.exportFileName);
    return () => {
      mounted.current = false;
      releaseExport(copy.exportFileName);
    };
  }, []);

  const run = useCallback(async () => {
    if (!report || running.current) return true;
    running.current = true;
    setExporting(true);
    try {
      await exportReport({ html: reportDocumentHtml(report, scenario), title: copy.exportFileName });
      return true;
    } catch {
      // The reason stays on the device: it can carry a file path, and a log must never hold report
      // content (DAT-7). The student sees the failure notice and can try again.
      return false;
    } finally {
      running.current = false;
      if (mounted.current) setExporting(false);
    }
  }, [report, scenario]);

  return { exporting, run };
}
