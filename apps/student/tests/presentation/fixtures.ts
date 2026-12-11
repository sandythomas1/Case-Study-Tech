// Report contract v1 fixtures (report/fixtures/v1/) for the presentation tests. The app loads them
// only through the report screen's fixture preview (src/report/preview.ts), which a development or
// EXPO_PUBLIC_REPORT_PREVIEW=1 build includes and a deploy build leaves out (tests/report/report-export.test.ts).
import type { PrimaryOverall, ReportCategory, ReportOverall, ReportScale } from '../../src/components/report/types';
import failedGrading from '../../../../report/fixtures/v1/failed-grading.json';
import insufficientEvidence from '../../../../report/fixtures/v1/insufficient-evidence.json';
import narrativeOnly from '../../../../report/fixtures/v1/narrative-only.json';
import pending from '../../../../report/fixtures/v1/pending.json';
import safetyNotDemonstrated from '../../../../report/fixtures/v1/safety-not-demonstrated.json';
import scoredStandard from '../../../../report/fixtures/v1/scored-standard.json';

export type FixtureReport = {
  state: string;
  scale?: ReportScale;
  categories?: ReportCategory[];
  overall?: ReportOverall;
  failure?: { reason: string; conversation_available: boolean };
  actions?: string[];
};

// JSON imports widen string unions to string, so the fixtures are re-typed here. report/README.md
// owns their validity against the contract.
const typed = (fixture: unknown) => fixture as FixtureReport;

export const fixtures = {
  scoredStandard: typed(scoredStandard),
  insufficientEvidence: typed(insufficientEvidence),
  failedGrading: typed(failedGrading),
  pending: typed(pending),
  narrativeOnly: typed(narrativeOnly),
  safetyNotDemonstrated: typed(safetyNotDemonstrated),
};

// A fixture's overall, narrowed to the primary role the score hero accepts. Throws for any other
// role, the same check the report screen must make before it uses the scored hero.
export function primaryOverall(report: FixtureReport): PrimaryOverall {
  const { overall } = report;
  if (overall?.role !== 'primary') throw new Error(`expected a primary overall, got ${overall?.role ?? 'none'}`);
  return { ...overall, role: 'primary' };
}
