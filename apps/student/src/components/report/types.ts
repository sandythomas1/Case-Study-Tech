// The parts of report contract v1 (report/report-contract.v1.md, section 4) that the report
// presentation draws. The screen that fetches a report (#38) passes these fields through as they
// arrive; the components never compute, round or reweight a score.

export type ReportScaleLevel = { level: number; label: string };

export type ReportScale = { min: number; max: number; levels: readonly ReportScaleLevel[] };

export type ReportEvidence = { turn: number; speaker: 'student' | 'client'; quote: string };

export type AbstentionReason = 'no_opportunity' | 'too_few_cited_turns' | 'uncertain_recognition' | 'unresolved_conflict';

type CategoryCommon = { id: string; name: string; weight_percent: number };

export type RatedCategory = CategoryCommon & {
  outcome: 'rated';
  level: number;
  label: string;
  evidence: readonly ReportEvidence[];
};

export type AbstainedCategory = CategoryCommon & { outcome: 'abstained'; reason: AbstentionReason };

export type ReportCategory = RatedCategory | AbstainedCategory;

// `display` is the value already rounded by the grader, for example "3.6". It is the only form the
// app shows; `value` only sets the length of the score ring.
export type ReportOverall = { value: number; display: string; role: 'primary' | 'secondary' };

// An overall that may lead the report. In safety_not_demonstrated the overall is `secondary` and
// the safety result leads (SCO-5), so the score hero only accepts a primary overall.
export type PrimaryOverall = ReportOverall & { role: 'primary' };
