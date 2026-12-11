// The owner decisions ui.md §4 left open, each set to its recommended option. The owner approved
// the recommended set on 2026-12-09; changing one is a one-line edit here. Decisions 2, 6 and 7 are wording only and live in copy.ts.
export const reportDecisions = {
  // 1. Until #42: show Export (with the "not available yet" notice) and the real leave dialog.
  //    Alternative: false hides Export on the report and in the dialog.
  exportStub: true,
  // 3. "Start a new practice" as a tertiary button under Leave, through the leave dialog.
  //    Alternative: false offers it only as the dialog's second way out.
  newPracticeOnReport: true,
  // 4. D-4: a crisis narrative_only report shows its safety result and failures like any other crisis
  //    report, never a number. Alternative: 'resources_only' shows only the support resources.
  narrativeOnlySafety: 'full' as 'full' | 'resources_only',
  // 5. Provenance names the AI model. Alternative: false shows versions and turn count only.
  aiProvenance: true,
  // Policy review (owner escalation, recommended option): a crisis attempt shows the 988 support
  // resources on its pending and failed cards too, not only on a report. Never on a refused report,
  // whose scenario can't be trusted. Alternative: false shows them on reports only.
  crisisResourcesOnCards: true,
  // Policy review (owner escalation, recommended option): W18's specific "you asked directly about
  // risk" sentence only on a scored report; a `met` result anywhere else (insufficient_evidence,
  // narrative_only) uses the plainer W18Unscored. Alternative: false uses W18 everywhere.
  specificMetSentenceOnlyWhenScored: true,
} as const;
