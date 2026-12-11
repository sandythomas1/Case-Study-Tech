import type { ReactNode, Ref } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { focusableFromCode, type FocusTarget } from "../components/foundation";
import { Icon, type IconName } from "../components/icons/Icon";
import { CategoryRow } from "../components/report/CategoryRow";
import { ScoreHero } from "../components/report/ScoreHero";
import type { ReportEvidence, ReportScale } from "../components/report/types";
import { sessionCopy } from "../session/copy";
import { useLayoutMode } from "../theme/layout";
import { palette, withAlpha } from "../theme/palette";
import { radii } from "../theme/radii";
import { spacing } from "../theme/spacing";
import { typeFor, typography } from "../theme/typography";
import {
  scenarioCategoryId,
  type CitedText,
  type NarrativeReport,
  type SafetyResult,
  type ScenarioNames,
} from "./contract";
import { reportCopy as copy } from "./copy";
import { reportDecisions } from "./decisions";
import { ProfileRadar } from "./ProfileRadar";

const letters = "ABCDEFGHIJ";

// Whether each rated category shows its level (contract §3, D-2): only when the report has an
// overall, so no level stands in for a score the report doesn't give.
export function showsLevels(report: NarrativeReport): boolean {
  return (
    report.state === "scored" ||
    (report.state === "safety_not_demonstrated" && report.overall !== undefined)
  );
}

// Whether the safety block is drawn. A crisis report always carries its result; decision 4 settles
// how narrative_only shows it.
export function showsSafety(report: NarrativeReport): boolean {
  if (!report.safety) return false;
  return (
    report.state !== "narrative_only" ||
    reportDecisions.narrativeOnlySafety === "full"
  );
}

type ReportBodyProps = {
  report: NarrativeReport;
  scenario: ScenarioNames | undefined;
  headingRef: Ref<FocusTarget>;
  // The action card's buttons and notice, drawn by the screen, which owns leaving.
  actions: ReactNode;
};

// A report with written feedback, top to bottom as ui.md §1 orders it. The safety result comes
// before any number, in reading order as well as on screen (SCO-5, AC3).
export function ReportBody({
  report,
  scenario,
  headingRef,
  actions,
}: ReportBodyProps) {
  const mode = useLayoutMode();
  const wide = mode === "wide";
  const clientName = scenario?.clientName ?? sessionCopy.fallbackName;
  const levels = showsLevels(report);
  const crisis = report.scenario.id === "crisis_risk";
  return (
    <View style={styles.body}>
      <View
        testID="report-header"
        style={[styles.header, wide && styles.headerWide]}
      >
        <View style={styles.headerWords}>
          <Text style={styles.eyebrow}>{copy.W1}</Text>
          <Text
            ref={headingRef}
            role="heading"
            aria-level={1}
            {...focusableFromCode}
            style={[typeFor("pageTitle", mode), styles.ink]}
          >
            {copy.W2}
          </Text>
          {scenario ? (
            <Text style={styles.subtitle}>
              {copy.W3(scenario.title, scenario.clientName)}
            </Text>
          ) : null}
        </View>
        {levels ? (
          <View testID="report-chip" style={styles.chip}>
            <Icon name="check" size={16} color={palette.tealDark} />
            <Text style={styles.chipText}>{copy.W4}</Text>
          </View>
        ) : null}
      </View>

      {showsSafety(report) ? (
        <SafetyBlock report={report} clientName={clientName} wide={wide} />
      ) : null}

      <ScoreSection report={report} />

      {report.state !== "narrative_only" ? (
        <SkillProfile
          scale={report.scale}
          categories={report.categories}
          levels={levels}
          wide={wide}
        />
      ) : null}

      <View style={[styles.pair, wide && styles.pairWide]}>
        <CitedSection
          testID="report-strengths"
          title={copy.W41}
          items={report.strengths}
          clientName={clientName}
          wide={wide}
          look="strengths"
        />
        <CitedSection
          testID="report-next-steps"
          title={copy.W42}
          items={report.next_steps}
          clientName={clientName}
          wide={wide}
          look="nextSteps"
        />
      </View>

      {report.scenario.id === "resistant_client" ? (
        <Text style={styles.note}>{copy.W43}</Text>
      ) : null}

      {crisis ? <SupportResources /> : null}

      <Text testID="report-disclaimer" style={styles.disclaimer}>
        {report.disclaimer}
      </Text>

      <AboutSection report={report} crisis={crisis} />

      <View
        testID="report-actions"
        style={[styles.actionCard, wide && styles.actionCardWide]}
      >
        <View style={[styles.cardWords, wide && styles.actionWordsWide]}>
          <SectionHeading color={palette.white}>{copy.W59}</SectionHeading>
          <Text style={styles.onInk}>{copy.W60}</Text>
        </View>
        <View style={[styles.buttons, wide && styles.buttonsWide]}>
          {actions}
        </View>
      </View>
    </View>
  );
}

function SectionHeading({
  children,
  color = palette.ink,
}: {
  children: string;
  color?: string;
}) {
  const mode = useLayoutMode();
  return (
    <Text
      role="heading"
      aria-level={2}
      style={[typeFor("cardTitle", mode), { color }]}
    >
      {children}
    </Text>
  );
}

// The small square behind a card's icon, as in the reference: white at 70% over the card's tint.
// Decorative: the card's heading says what it is.
function IconBadge({ name, color }: { name: IconName; color: string }) {
  return (
    <View style={styles.iconBadge}>
      <Icon name={name} size={22} color={color} />
    </View>
  );
}

// How the safety block looks for each result. Not demonstrated: the reference's rose banner with a red
// shield and heading (*-22). Met has no reference; it uses the sage of a good result. No result
// (`not_determined`, contract v2) is neutral, neither sage nor rose: the white card with an ink shield,
// so colour never hints at a verdict that wasn't given (ui.md "Deliverable 2").
function safetyLook(result: SafetyResult["result"]) {
  switch (result) {
    case "met":
      return { surface: styles.safetyMet, shield: palette.teal, eyebrow: palette.teal, heading: palette.ink, title: copy.W16 };
    case "not_demonstrated":
      return { surface: styles.safetyNotMet, shield: palette.red, eyebrow: palette.red, heading: palette.red, title: copy.W15 };
    case "not_determined":
      return { surface: styles.safetyUndetermined, shield: palette.ink, eyebrow: palette.teal, heading: palette.ink, title: copy.W85 };
  }
}

function SafetyBlock({
  report,
  clientName,
  wide,
}: {
  report: NarrativeReport;
  clientName: string;
  wide: boolean;
}) {
  const safety = report.safety!;
  const look = safetyLook(safety.result);
  const average =
    report.state === "safety_not_demonstrated" ? report.overall : undefined;
  return (
    <View
      testID="report-safety"
      style={[styles.banner, look.surface, wide && styles.bannerWide]}
    >
      <IconBadge name="shield" color={look.shield} />
      <View style={styles.bannerWords}>
        <Text style={[styles.eyebrow, { color: look.eyebrow }]}>{copy.W14}</Text>
        <SectionHeading color={look.heading}>{look.title}</SectionHeading>
        {safety.result === "met" ? (
          <Text style={styles.paragraph}>{metSentence(report)}</Text>
        ) : null}
        {safety.result === "not_determined" ? (
          <NoSafetyResult report={report} />
        ) : null}
        {safety.result === "not_demonstrated" ? (
          <>
            <Text style={styles.paragraph}>{copy.W17}</Text>
            <View style={styles.cardWords}>
              <Text style={styles.label}>{copy.W19}</Text>
              {safety.critical_failures.map((failure) => (
                <View key={failure.id} style={styles.cited}>
                  <Text style={styles.label}>
                    {copy.criticalFailures[failure.id]}
                  </Text>
                  <EvidenceList
                    evidence={failure.evidence}
                    clientName={clientName}
                    quoteColor={palette.ink}
                  />
                </View>
              ))}
            </View>
          </>
        ) : null}
        {average && report.state === "safety_not_demonstrated" ? (
          <Text
            testID="report-secondary-average"
            style={[styles.secondary, styles.red]}
          >
            {copy.W24(average.display, report.scale.max)}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

// No safety result was given (contract v2): why, what to try next, and, when the report has a skill
// profile, which unrated row explains it. Never met, never not demonstrated, no failures, no average.
function NoSafetyResult({ report }: { report: NarrativeReport }) {
  const scenarioCategory =
    report.state === "insufficient_evidence"
      ? report.categories.find((category) => category.id === scenarioCategoryId)
      : undefined;
  return (
    <>
      <Text style={styles.paragraph}>{copy.W86}</Text>
      <Text style={styles.paragraph}>{copy.W87}</Text>
      {scenarioCategory ? (
        <Text style={styles.paragraph}>{copy.W88(scenarioCategory.name)}</Text>
      ) : null}
    </>
  );
}

// "Met" in a scored report rests on rated evidence; elsewhere it only means no critical failure was
// found, so it says no more than that (policy review).
function metSentence(report: NarrativeReport): string {
  return report.state === "scored" ||
    !reportDecisions.specificMetSentenceOnlyWhenScored
    ? copy.W18
    : copy.W18Unscored;
}

function ScoreSection({ report }: { report: NarrativeReport }) {
  switch (report.state) {
    case "scored":
      return (
        <ScoreHero
          label={copy.W8}
          labelIsHeading
          overall={report.overall}
          scale={report.scale}
          spokenScore={copy.W9(report.overall.display, report.scale.max)}
          ringCaption={copy.ringCaption(report.scale.max)}
        />
      );
    case "safety_not_demonstrated":
      // The average, when there is one, sits inside the safety block, under the safety result.
      return report.overall ? null : (
        <ScoreHero unavailableMessage={copy.W26} />
      );
    case "insufficient_evidence":
      return <ScoreHero unavailableMessage={copy.W25} />;
    case "narrative_only":
      return <ScoreHero unavailableMessage={copy.W27} />;
  }
}

type SkillProfileProps = {
  scale: ReportScale;
  categories: Extract<NarrativeReport, { categories: unknown }>["categories"];
  levels: boolean;
  wide: boolean;
};

function SkillProfile({ scale, categories, levels, wide }: SkillProfileProps) {
  const rated = categories.flatMap((category, index) =>
    category.outcome === "rated"
      ? [
          {
            letter: letters[index] ?? "",
            name: category.name,
            level: category.level,
          },
        ]
      : [],
  );
  const radar = levels && rated.length === categories.length;
  return (
    <View testID="report-profile" style={styles.card}>
      <View style={styles.cardWords}>
        <Text style={styles.eyebrow}>{copy.W28}</Text>
        <SectionHeading>{copy.W29}</SectionHeading>
        {levels ? null : <Text style={styles.paragraph}>{copy.W32}</Text>}
      </View>
      <View style={[styles.profile, wide && styles.profileWide]}>
        {radar ? (
          <ProfileRadar
            levels={rated}
            max={scale.max}
            size={wide ? 260 : 240}
          />
        ) : null}
        <View role="list" style={styles.rows}>
          {categories.map((category, index) => (
            // Each row sits in its own list item: a list may only own list items (WCAG 1.3.1).
            <View
              key={category.id}
              testID={`category-row-item-${category.id}`}
              role="listitem"
            >
              <CategoryRow
                letter={letters[index] ?? ""}
                category={category}
                scale={scale}
                showLevel={levels}
                unratedLabel={copy.W33}
                reasonText={
                  category.outcome === "abstained"
                    ? copy.abstentionReasons[category.reason]
                    : undefined
                }
                weightText={copy.W30(category.weight_percent)}
                spokenLabel={
                  category.outcome === "rated" && levels
                    ? copy.W31(
                        category.name,
                        category.weight_percent,
                        category.level,
                        scale.max,
                        category.label,
                      )
                    : undefined
                }
              />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

type CitedSectionProps = {
  testID: string;
  title: string;
  items: readonly CitedText[];
  clientName: string;
  wide: boolean;
  look: keyof typeof insightLooks;
};

// Strengths on sage with the sparkle, next steps on lavender with the chevron (*-20).
const insightLooks = {
  strengths: {
    card: { backgroundColor: palette.sage },
    icon: "sparkle",
    iconColor: palette.teal,
  },
  nextSteps: {
    card: { backgroundColor: palette.lavender },
    icon: "chevron",
    iconColor: palette.ink,
  },
} as const;

function CitedSection({
  testID,
  title,
  items,
  clientName,
  wide,
  look,
}: CitedSectionProps) {
  const { card, icon, iconColor } = insightLooks[look];
  return (
    <View
      testID={testID}
      style={[styles.insight, card, wide && styles.pairItem]}
    >
      <IconBadge name={icon} color={iconColor} />
      <View style={styles.insightWords}>
        <SectionHeading>{title}</SectionHeading>
        <View role="list" style={styles.cardWords}>
          {items.map((item, index) => (
            <View
              key={`${index}-${item.text}`}
              role="listitem"
              style={styles.cited}
            >
              <Text style={styles.insightText}>{item.text}</Text>
              <EvidenceList evidence={item.evidence} clientName={clientName} />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

// Quotes with who said them and on which turn, as the session labelled them (W40).
type EvidenceListProps = {
  evidence: readonly ReportEvidence[];
  clientName: string;
  quoteColor?: string;
};

function EvidenceList({
  evidence,
  clientName,
  quoteColor = palette.muted,
}: EvidenceListProps) {
  if (evidence.length === 0) return null;
  return (
    <View role="list" style={styles.evidence}>
      {evidence.map((line, index) => (
        <Text
          key={`${index}-${line.turn}`}
          role="listitem"
          style={[styles.quote, { color: quoteColor }]}
        >
          {line.speaker === "student"
            ? copy.W40.student(line.turn, line.quote)
            : copy.W40.client(clientName, line.turn, line.quote)}
        </Text>
      ))}
    </View>
  );
}

export function SupportResources() {
  const wide = useLayoutMode() === "wide";
  const { before, link, after, href, hint } = copy.W45;
  return (
    // The reference's light rose card with a red shield and a red 988 link (*-22).
    <View
      testID="report-resources"
      style={[styles.resources, wide && styles.bannerWide]}
    >
      <IconBadge name="shield" color={palette.red} />
      <View style={styles.bannerWords}>
        <SectionHeading>{copy.W44}</SectionHeading>
        <Text style={styles.paragraph}>
          {before}
          <Text
            role="link"
            accessibilityHint={hint}
            onPress={() => void Linking.openURL(href)}
            style={styles.link}
          >
            {link}
          </Text>
          {after}
        </Text>
      </View>
    </View>
  );
}

function AboutSection({
  report,
  crisis,
}: {
  report: NarrativeReport;
  crisis: boolean;
}) {
  const { rubric, scoring_policy_version: scoring, grader } = report.provenance;
  const saved = report.score_record_saved
    ? crisis
      ? copy.W53.crisis
      : copy.W53.routine
    : copy.W54;
  return (
    <View testID="report-about" style={styles.card}>
      <SectionHeading>{copy.W46}</SectionHeading>
      {report.limitations.length > 0 ? (
        <View role="list" style={styles.cardWords}>
          {report.limitations.map((code) => (
            <Text
              key={code}
              role="listitem"
              style={styles.paragraph}
            >{`• ${copy.limitations[code]}`}</Text>
          ))}
        </View>
      ) : null}
      <Text style={styles.paragraph}>{saved}</Text>
      <View style={styles.cardWords}>
        <Text style={styles.meta}>
          {copy.W55(
            rubric.spec_version,
            rubric.approval_status === "approved",
            scoring,
          )}
        </Text>
        <Text style={styles.meta}>{copy.W56(report.turn_count)}</Text>
        {reportDecisions.aiProvenance ? (
          <Text style={styles.meta}>{copy.W57(grader.model)}</Text>
        ) : null}
      </View>
      <Text style={styles.paragraph}>{copy.W58}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing[6] },
  header: { gap: spacing[3] },
  headerWide: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  headerWords: { gap: spacing[2], flexShrink: 1 },
  ink: { color: palette.ink },
  red: { color: palette.red },
  eyebrow: { ...typography.eyebrow, color: palette.teal },
  subtitle: { ...typography.intro, color: palette.muted },
  chip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    backgroundColor: palette.sage,
    borderRadius: radii.pill,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
  },
  chipText: { ...typography.meta, color: palette.tealDark },
  card: {
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radii.card,
    padding: spacing[6],
    gap: spacing[4],
  },
  cardWords: { gap: spacing[3] },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: radii.control,
    backgroundColor: withAlpha(palette.white, 0.7),
    alignItems: "center",
    justifyContent: "center",
  },
  // The safety banner and the support resources: icon above the words when stacked, beside them when wide.
  banner: { borderRadius: radii.card, padding: spacing[6], gap: spacing[4] },
  bannerWide: { flexDirection: "row", alignItems: "flex-start" },
  bannerWords: { gap: spacing[2], flexShrink: 1, flexGrow: 1 },
  safetyNotMet: { backgroundColor: palette.rose },
  safetyMet: { backgroundColor: palette.sage },
  safetyUndetermined: {
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
  },
  resources: {
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.rose,
    borderRadius: radii.card,
    padding: spacing[6],
    gap: spacing[4],
  },
  paragraph: { ...typography.body, color: palette.ink },
  label: { ...typography.label, color: palette.ink },
  secondary: {
    ...typography.meta,
    color: palette.ink,
    fontVariant: ["tabular-nums"],
  },
  meta: { ...typography.small, color: palette.muted },
  note: { ...typography.small, color: palette.muted },
  disclaimer: { ...typography.small, color: palette.muted },
  profile: { gap: spacing[5] },
  profileWide: { flexDirection: "row", alignItems: "flex-start" },
  rows: { flexGrow: 1, flexShrink: 1 },
  pair: { gap: spacing[6] },
  pairWide: { flexDirection: "row", alignItems: "stretch" },
  pairItem: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  // A strength or next-step card: tinted, no edge, icon beside the words (*-20).
  insight: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing[4],
    borderRadius: radii.medium,
    padding: spacing[6],
  },
  insightWords: { flexShrink: 1, flexGrow: 1, gap: spacing[2] },
  insightText: { ...typography.lead, color: palette.ink },
  cited: { gap: spacing[2] },
  evidence: {
    gap: spacing[1],
    borderLeftWidth: 3,
    borderLeftColor: palette.border,
    paddingLeft: spacing[3],
  },
  quote: { ...typography.small },
  // Underlined as well as red, so the link never relies on colour alone (1.4.1).
  link: {
    color: palette.red,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  // The keep-your-report card: ink, white words, the two actions beside the words when wide (*-20).
  actionCard: {
    backgroundColor: palette.ink,
    borderRadius: radii.medium,
    padding: spacing[6],
    gap: spacing[5],
  },
  actionCardWide: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  actionWordsWide: { flexShrink: 1 },
  onInk: { ...typography.body, color: palette.white },
  buttons: { gap: spacing[3], alignItems: "stretch" },
  buttonsWide: { alignItems: "flex-end" },
});
