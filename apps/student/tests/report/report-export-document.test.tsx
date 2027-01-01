import { renderRouter, screen } from "expo-router/testing-library";
import { reportCopy as copy } from "../../src/report/copy";
import type { NarrativeReport, ScenarioNames } from "../../src/report/contract";
import { escapeHtml, reportDocumentHtml } from "../../src/report/exportDocument";
import { previewDocuments, reportPreview } from "../../src/report/preview";
import { readReport } from "../../src/report/readReport";
import { signInForTest } from "../support/auth";

jest.mock("../../src/auth/runtime", () => ({
  session: jest.requireActual("../support/auth").testSession,
}));
jest.mock(
  "@react-native-google-signin/google-signin",
  () => jest.requireActual("../support/auth").googleSignInMock,
);
jest.mock("../../src/preparation/connectivity", () =>
  jest.requireActual("../support/connectivity").mockedConnectivity(),
);
jest.mock("../../src/report/useUnloadGuard", () => ({ useUnloadGuard: jest.fn() }));
jest.mock("../../src/report/exportReport", () => ({
  exportReport: jest.fn(() => Promise.resolve()),
  releaseExport: jest.fn(),
}));

// AC1 of #42: the exported report matches the displayed report. For every fixture with written
// feedback, the screen is rendered through the app's own route, and every word it shows must appear in
// the export's page, in the same order. The screen's own controls are the only exceptions: the top
// bar, the keep-your-report card with its buttons, and the score ring, which repeats the score beside
// it as a picture. The top bar sits outside the report body and is never part of it.

const narrativeStates = new Set(["scored", "safety_not_demonstrated", "insufficient_evidence", "narrative_only"]);

function narrativeReport(name: string): { report: NarrativeReport; names: ScenarioNames | undefined } {
  const opened = reportPreview.open(name);
  const reading = readReport(opened?.document, { allowSynthetic: true });
  if (reading.kind !== "report" || !narrativeStates.has(reading.report.state)) throw new Error(`${name} has no written feedback`);
  return { report: reading.report as NarrativeReport, names: opened?.scenario };
}

const narrativeFixtures = reportPreview.names.filter((name) => {
  const reading = readReport(previewDocuments[name], { allowSynthetic: true });
  return reading.kind === "report" && narrativeStates.has(reading.report.state);
});

const controls = new Set(["report-actions"]);

// The report body\'s subtree in the rendered tree.
function reportBody(node: unknown): unknown {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) return node.map(reportBody).find(Boolean);
  const element = node as Node;
  if (element.props?.testID === "report-body") return element;
  return (element.children ?? []).map(reportBody).find(Boolean);
}

type Node = { props?: { testID?: string }; children?: unknown[] | null };

function screenTexts(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap(screenTexts);
  const element = node as Node | null;
  const testID = element?.props?.testID ?? "";
  // Controls, and the decorative icons beside a heading, aren't part of the report.
  if (!element || controls.has(testID) || testID.startsWith("icon-")) return [];
  // The score ring: its graphic holds the ring and the score it repeats as a picture.
  if (element.children?.some((child) => (child as Node | null)?.props?.testID === "score-ring")) return [];
  return (element.children ?? []).flatMap(screenTexts);
}

const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

// The words of the export's page, as a reader of the PDF sees them: no head, no tags.
function pageText(html: string): string {
  const body = html.slice(html.indexOf("<body>"));
  return body.replace(/<[^>]+>/g, "\n").replace(/&(amp|lt|gt|quot|#39);/g, (entity) => entities[entity] ?? entity);
}

function expectInOrder(page: string, texts: readonly string[]) {
  let from = 0;
  const words = texts.map((value) => value.trim()).filter(Boolean);
  for (const [index, text] of words.entries()) {
    const at = page.indexOf(text, from);
    if (at < 0) {
      const after = JSON.stringify(words.slice(Math.max(0, index - 2), index));
      throw new Error(`The export is missing, or has out of order: ${JSON.stringify(text)} (after ${after})`);
    }
    from = at + text.length;
  }
}

describe("the export matches the displayed report (#42 AC1)", () => {
  it("covers every state with written feedback, crisis results included", () => {
    expect(narrativeFixtures).toEqual(
      expect.arrayContaining([
        "scored-standard",
        "scored-resistant",
        "scored-crisis-met",
        "safety-not-demonstrated",
        "safety-not-demonstrated-no-average",
        "insufficient-evidence",
        "insufficient-evidence-crisis-not-determined",
        "narrative-only",
        "narrative-only-crisis-not-demonstrated",
      ]),
    );
  });

  it.each(narrativeFixtures)("%s: every word on screen is in the export, in order", async (name) => {
    const { report, names } = narrativeReport(name);
    await signInForTest("approved");
    await renderRouter("./src/app", { initialUrl: `/library/report?preview=${name}` });
    expect(screen.getByRole("heading", { name: copy.W2 })).toBeVisible();
    const body = reportBody(screen.toJSON());
    expect(body).toBeDefined();
    const shown = screenTexts(body);
    expect(shown.length).toBeGreaterThan(10);
    expectInOrder(pageText(reportDocumentHtml(report, names)), shown);
  });
});

describe("the export page", () => {
  const { report, names } = narrativeReport("scored-standard");

  it("leaves out the screen's controls", () => {
    const page = pageText(reportDocumentHtml(report, names));
    for (const control of [copy.W59, copy.W60, copy.W61, copy.W62, copy.W63]) expect(page).not.toContain(control);
  });

  it.each([
    [1, "Based on 1 message in your conversation"],
    [2, "Based on 2 messages in your conversation"],
  ])("counts the conversation's messages: %i", (turn_count, line) => {
    expect(pageText(reportDocumentHtml({ ...report, turn_count }, names)).split("\n")).toContain(line);
  });

  it("escapes every value from the report, so report text can't become markup", () => {
    const hostile = '<script>alert("x")</script><img src=x onerror=alert(1)>';
    const tampered: NarrativeReport = {
      ...report,
      disclaimer: hostile,
      strengths: [{ text: hostile, evidence: [{ turn: 1, speaker: "student", quote: hostile }] }],
    };
    const html = reportDocumentHtml(tampered, { title: hostile, clientName: hostile });
    expect(html).not.toMatch(/<script|<img/i);
    expect(html).toContain(escapeHtml(hostile));
    expect(pageText(html)).toContain(hostile);
  });

  it("allows no script, no network and no images (CSP)", () => {
    const html = reportDocumentHtml(report, names);
    expect(html).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`);
    expect(html).not.toMatch(/<script|<link|<img|<iframe|https?:\/\/(?!988lifeline\.org)/i);
  });

  it("names the PDF after the report", () => {
    expect(reportDocumentHtml(report, names)).toContain(`<title>${escapeHtml(`${copy.W2} · CaseStudy Tech`)}</title>`);
  });
});
