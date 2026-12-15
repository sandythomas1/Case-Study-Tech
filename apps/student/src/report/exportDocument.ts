// The feedback report as one printable HTML page (#42). The app turns it into a PDF on the device
// (PA-6): expo-print on iOS and Android, the browser's print dialog on the web. Nothing here goes to
// the server, and nothing is written anywhere but the PDF the student chooses to keep (REP-1, DAT-1).
//
// The page follows the report screen (ReportBody.tsx) section by section, in the same order and with
// the same words, through the shared rules in sections.ts. It leaves out only the screen's own
// controls: the top bar and the keep-your-report card with its buttons.
//
// Every value from the report is escaped. The page also carries a Content Security Policy that allows
// no script, no network and no images, so even a report that slipped past the reader can't run code
// or call out when it is printed.
import { documentTitle } from '../access/copy';
import { sessionCopy } from '../session/copy';
import { palette } from '../theme/palette';
import { scenarioCategoryId, type CitedText, type NarrativeReport, type ScenarioNames } from './contract';
import { reportCopy as copy } from './copy';
import { reportDecisions } from './decisions';
import type { ReportEvidence } from '../components/report/types';
import { radarGeometry } from './radarGeometry';
import { categoryLetters, drawsRadar, metSentence, safetyTitle, savedSentence, showsLevels, showsSafety } from './sections';

const htmlEscapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => htmlEscapes[character] ?? character);
}

const paragraph = (text: string, className?: string) =>
  `<p${className ? ` class="${className}"` : ''}>${escapeHtml(text)}</p>`;
const heading = (level: 1 | 2 | 3, text: string, className?: string) =>
  `<h${level}${className ? ` class="${className}"` : ''}>${escapeHtml(text)}</h${level}>`;
const section = (className: string, parts: readonly string[]) => `<section class="${className}">${parts.join('')}</section>`;
const list = (items: readonly string[], className?: string) =>
  items.length === 0 ? '' : `<ul${className ? ` class="${className}"` : ''}>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;

function evidenceList(evidence: readonly ReportEvidence[], clientName: string): string {
  return list(
    evidence.map((line) =>
      escapeHtml(
        line.speaker === 'student'
          ? copy.W40.student(line.turn, line.quote)
          : copy.W40.client(clientName, line.turn, line.quote),
      ),
    ),
    'evidence',
  );
}

function headerSection(report: NarrativeReport, scenario: ScenarioNames | undefined): string {
  return section('header', [
    paragraph(copy.W1, 'eyebrow'),
    heading(1, copy.W2),
    scenario ? paragraph(copy.W3(scenario.title, scenario.clientName), 'subtitle') : '',
    showsLevels(report) ? paragraph(copy.W4, 'chip') : '',
  ]);
}

function safetySection(report: NarrativeReport, clientName: string): string {
  if (!showsSafety(report) || !report.safety) return '';
  const safety = report.safety;
  const parts = [paragraph(copy.W14, 'eyebrow'), heading(2, safetyTitle(safety.result))];
  if (safety.result === 'met') parts.push(paragraph(metSentence(report)));
  if (safety.result === 'not_determined') {
    parts.push(paragraph(copy.W86), paragraph(copy.W87));
    const unrated =
      report.state === 'insufficient_evidence'
        ? report.categories.find((category) => category.id === scenarioCategoryId)
        : undefined;
    if (unrated) parts.push(paragraph(copy.W88(unrated.name)));
  }
  if (safety.result === 'not_demonstrated') {
    parts.push(paragraph(copy.W17), paragraph(copy.W19, 'label'));
    for (const failure of safety.critical_failures) {
      parts.push(paragraph(copy.criticalFailures[failure.id], 'label'), evidenceList(failure.evidence, clientName));
    }
  }
  if (report.state === 'safety_not_demonstrated' && report.overall) {
    parts.push(paragraph(copy.W24(report.overall.display, report.scale.max), 'secondary'));
  }
  return section(`safety safety-${escapeHtml(safety.result)}`, parts);
}

function scoreSection(report: NarrativeReport): string {
  switch (report.state) {
    case 'scored':
      return section('card score', [
        heading(2, copy.W8, 'eyebrow'),
        `<p class="score">${escapeHtml(report.overall.display)}<span class="max">${escapeHtml(`/${report.scale.max}`)}</span></p>`,
      ]);
    case 'safety_not_demonstrated':
      // The average, when there is one, is in the safety section, under the safety result.
      return report.overall ? '' : section('card score', [paragraph(copy.W26)]);
    case 'insufficient_evidence':
      return section('card score', [paragraph(copy.W25)]);
    case 'narrative_only':
      return section('card score', [paragraph(copy.W27)]);
  }
}

// The screen's radar (ProfileRadar.tsx) as inline SVG, from the same geometry, with its caption.
function radarFigure(levels: readonly number[], max: number): string {
  const size = 240;
  const geometry = radarGeometry({ levels, max, size, inset: 30, labelGap: 16 });
  const { x, y } = geometry.center;
  const rings = geometry.rings
    .map((ring, index) => `<polygon points="${ring}" stroke="${palette.border}" stroke-width="1" fill="${index === geometry.rings.length - 1 ? palette.white : 'none'}"/>`)
    .join('');
  const axes = geometry.axes
    .map((axis) => `<line x1="${x}" y1="${y}" x2="${axis.x}" y2="${axis.y}" stroke="${palette.border}" stroke-width="1"/>`)
    .join('');
  const dots = geometry.points.map((point) => `<circle cx="${point.x}" cy="${point.y}" r="4" fill="${palette.teal}"/>`).join('');
  const letters = geometry.labels
    .map((label, index) => `<text x="${label.x}" y="${label.y + 5}" text-anchor="middle" font-size="14" font-weight="700" fill="${palette.ink}">${escapeHtml(categoryLetters[index] ?? '')}</text>`)
    .join('');
  return [
    '<figure class="radar">',
    `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">`,
    rings,
    axes,
    `<polygon points="${geometry.shape}" stroke="${palette.teal}" stroke-width="2.5" fill="${palette.sage}" fill-opacity="0.85"/>`,
    dots,
    letters,
    '</svg>',
    `<figcaption>${escapeHtml(copy.W38)}</figcaption>`,
    '</figure>',
  ].join('');
}

function profileSection(report: NarrativeReport): string {
  if (report.state === 'narrative_only') return '';
  const levels = showsLevels(report);
  const radar = drawsRadar(levels, report.categories)
    ? radarFigure(
        report.categories.map((category) => (category.outcome === 'rated' ? category.level : 0)),
        report.scale.max,
      )
    : '';
  const rows = report.categories.map((category, index) => {
    const what = `<span class="letter">${escapeHtml(categoryLetters[index] ?? '')}</span><span class="what"><strong>${escapeHtml(category.name)}</strong> <span class="muted">${escapeHtml(copy.W30(category.weight_percent))}</span></span>`;
    if (category.outcome === 'rated') {
      const result = levels
        ? `<span class="result"><strong>${escapeHtml(`${category.level} / ${report.scale.max}`)}</strong> <span class="muted">${escapeHtml(category.label)}</span></span>`
        : '';
      return `${what}${result}`;
    }
    return `${what}<span class="result"><span class="muted">${escapeHtml(copy.W33)}</span> <span class="muted">${escapeHtml(copy.abstentionReasons[category.reason])}</span></span>`;
  });
  return section('card profile', [
    paragraph(copy.W28, 'eyebrow'),
    heading(2, copy.W29),
    levels ? '' : paragraph(copy.W32),
    radar,
    list(rows, 'rows'),
  ]);
}

function citedSection(className: string, title: string, items: readonly CitedText[], clientName: string): string {
  return section(`insight ${className}`, [
    heading(2, title),
    list(items.map((item) => `${paragraph(item.text, 'lead')}${evidenceList(item.evidence, clientName)}`), 'cited'),
  ]);
}

function supportSection(): string {
  const { before, link, after, href } = copy.W45;
  return section('resources', [
    heading(2, copy.W44),
    `<p>${escapeHtml(before)}<a href="${escapeHtml(href)}">${escapeHtml(link)}</a>${escapeHtml(after)}</p>`,
  ]);
}

function aboutSection(report: NarrativeReport): string {
  const { rubric, scoring_policy_version: scoring, grader } = report.provenance;
  return section('card about', [
    heading(2, copy.W46),
    // Bulleted with "• " as on screen (ReportBody's AboutSection).
    list(report.limitations.map((code) => escapeHtml(`• ${copy.limitations[code]}`))),
    paragraph(savedSentence(report)),
    paragraph(copy.W55(rubric.spec_version, rubric.approval_status === 'approved', scoring), 'meta'),
    paragraph(copy.W56(report.turn_count), 'meta'),
    reportDecisions.aiProvenance ? paragraph(copy.W57(grader.model), 'meta') : '',
    paragraph(copy.W58),
  ]);
}

const styles = `
@page { margin: 18mm 16mm; }
* { box-sizing: border-box; }
body { font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: ${palette.ink}; font-size: 11pt; line-height: 1.45; margin: 0; }
h1 { font-size: 22pt; margin: 0; }
h2 { font-size: 14pt; margin: 0 0 6pt; }
p { margin: 0 0 6pt; }
ul { margin: 0; padding: 0; list-style: none; }
section { margin: 0 0 12pt; padding: 12pt 14pt; border-radius: 8pt; break-inside: avoid; }
.header { padding: 0 0 6pt; }
.eyebrow { color: ${palette.teal}; font-size: 9pt; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; margin: 0 0 4pt; }
.subtitle, .muted, .meta, .evidence li, .disclaimer { color: ${palette.muted}; }
.chip { display: inline-block; background: ${palette.sage}; color: ${palette.tealDark}; border-radius: 999px; padding: 2pt 10pt; font-size: 9pt; }
.card { border: 1px solid ${palette.border}; }
.score { font-size: 30pt; font-weight: 700; margin: 0; }
.score .max { font-size: 14pt; color: ${palette.muted}; }
.safety-met { background: ${palette.sage}; }
.safety-not_demonstrated { background: ${palette.rose}; }
.safety-not_demonstrated h2, .safety-not_demonstrated .eyebrow, .secondary { color: ${palette.red}; }
.safety-not_determined { border: 1px solid ${palette.border}; }
.label { font-weight: 700; }
.rows li { display: flex; gap: 8pt; align-items: baseline; border-bottom: 1px solid ${palette.border}; padding: 5pt 0; }
.letter { font-weight: 700; color: ${palette.tealDark}; min-width: 14pt; }
.what { flex: 1; }
.result { text-align: right; }
.strengths { background: ${palette.sage}; }
.next-steps { background: ${palette.lavender}; }
.cited > li { margin: 0 0 8pt; }
.lead { font-size: 12pt; }
.evidence { border-left: 3px solid ${palette.border}; padding-left: 8pt; font-size: 9.5pt; }
.resources { border: 1px solid ${palette.rose}; }
.resources a { color: ${palette.red}; font-weight: 700; }
.note, .disclaimer { font-size: 9.5pt; }
.radar { margin: 6pt 0; text-align: center; }
.radar figcaption { color: ${palette.muted}; font-size: 9.5pt; }
`;

// The whole page, ready for expo-print or the browser's print dialog. `title` names the PDF.
export function reportDocumentHtml(report: NarrativeReport, scenario: ScenarioNames | undefined): string {
  const clientName = scenario?.clientName ?? sessionCopy.fallbackName;
  const crisis = report.scenario.id === 'crisis_risk';
  const body = [
    headerSection(report, scenario),
    safetySection(report, clientName),
    scoreSection(report),
    profileSection(report),
    citedSection('strengths', copy.W41, report.strengths, clientName),
    citedSection('next-steps', copy.W42, report.next_steps, clientName),
    report.scenario.id === 'resistant_client' ? paragraph(copy.W43, 'note') : '',
    crisis ? supportSection() : '',
    paragraph(report.disclaimer, 'disclaimer'),
    aboutSection(report),
  ].join('');
  return [
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(documentTitle(copy.W2))}</title>`,
    `<style>${styles}</style></head><body>${body}</body></html>`,
  ].join('');
}
