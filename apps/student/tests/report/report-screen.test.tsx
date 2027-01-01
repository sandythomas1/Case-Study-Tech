import {
  act,
  fireEvent,
  renderRouter,
  screen,
  testRouter,
  waitFor,
  within,
} from "expo-router/testing-library";
import { router } from "expo-router";
import { Linking } from "react-native";
import { EDUCATIONAL_BOUNDARY } from "../../src/auth/copy";
import { reportCopy as copy } from "../../src/report/copy";
import { palette } from "../../src/theme/palette";
import { previewDocuments } from "../../src/report/preview";
import { useUnloadGuard } from "../../src/report/useUnloadGuard";
import { escapeHtml } from "../../src/report/exportDocument";
import { exportReport, releaseExport } from "../../src/report/exportReport";
import {
  focusedLabels,
  resetSession,
  signInForTest,
  spyOnAccessibility,
  textsIn,
} from "../support/auth";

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
// The web-only unload guard (tests/web/report-unload-guard.test.tsx); here only whether it is on.
jest.mock("../../src/report/useUnloadGuard", () => ({
  useUnloadGuard: jest.fn(),
}));
// The platform export (tests/report/export-native.test.ts, tests/web/report-export.test.ts); here
// only what the screen hands it and when.
jest.mock("../../src/report/exportReport", () => ({
  exportReport: jest.fn(() => Promise.resolve()),
  releaseExport: jest.fn(),
}));

const exportMock = jest.mocked(exportReport);
const releaseMock = jest.mocked(releaseExport);

// The report screen (#38) over every report contract v1 state, through the app's own route and the
// development fixture preview (src/report/preview.ts). Each test reads the screen the way a student
// or a screen reader would: by role and by text.

const unloadGuard = jest.mocked(useUnloadGuard);
const guardIsOn = () => unloadGuard.mock.calls.at(-1)?.[0];

const disclaimer = String(previewDocuments["scored-standard"].disclaimer);

async function openReport(name: string) {
  await signInForTest("approved");
  await renderRouter("./src/app", {
    initialUrl: `/library/report?preview=${name}`,
  });
}

// Every text on screen, hidden ones included, in tree order.
const allTexts = () => [screen.toJSON()].flat().flatMap(textsIn);
const headingNames = () =>
  screen.getAllByRole("heading").map((heading) => textsIn(heading).join(""));
const buttonNames = () =>
  screen
    .getAllByRole("button")
    .map(
      (button) =>
        (button.props.accessibilityLabel as string | undefined) ??
        textsIn(button).join(""),
    );

// No score is ever a percent: the only percent signs are the categories' weights (F-20).
function expectNoPercentScore() {
  expect(
    allTexts().filter(
      (text) => text.includes("%") && !/^\d+% weight$/.test(text),
    ),
  ).toEqual([]);
}

// No level or overall of any kind: nothing "n / 5", "n.n" or "/5". Version numbers ("1.0.0") aren't scores.
function expectNoNumbers() {
  expect(
    allTexts().filter((text) => /\/\s?5|(?<![\d.])\d\.\d(?![\d.])/.test(text)),
  ).toEqual([]);
}

beforeEach(async () => {
  await resetSession();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("a scored routine report", () => {
  it("shows the header, the overall as one decimal out of 5, levels with labels, and the radar", async () => {
    await openReport("scored-standard");
    expect(screen.getByRole("heading", { name: copy.W2 })).toBeVisible();
    expect(screen.getByText(copy.W1)).toBeVisible();
    expect(screen.getByText("Routine intake with Jordan")).toBeVisible();
    expect(screen.getByText(copy.W4)).toBeVisible();
    expect(screen.getByRole("heading", { name: copy.W8 })).toBeVisible();
    expect(screen.getByLabelText("3.6 out of 5")).toHaveTextContent("3.6/5");
    expect(
      screen.queryByText("3.55", { includeHiddenElements: true }),
    ).toBeNull();
    expect(
      screen.getByText("of 5", { includeHiddenElements: true }),
    ).toBeDefined();
    expect(
      screen.getByLabelText(
        "Empathic engagement, 20% weight, level 4 of 5, Consistent",
      ),
    ).toBeVisible();
    expect(screen.getAllByText("20% weight")).toHaveLength(3);
    expect(screen.getAllByText("15% weight")).toHaveLength(2);
    expect(screen.getByText("10% weight")).toBeVisible();
    expect(
      screen.getByRole("image", {
        name: /^Category profile: Empathic engagement 4, .* out of 5$/,
      }),
    ).toBeVisible();
    expect(screen.getByText(copy.W38)).toBeVisible();
    expectNoPercentScore();
  });

  it("shows cited strengths and next steps, the disclaimer, limitations and provenance, and no crisis or MI parts", async () => {
    await openReport("scored-standard");
    expect(headingNames()).toEqual([
      copy.W2,
      copy.W8,
      copy.W29,
      copy.W41,
      copy.W42,
      copy.W46,
      copy.W59,
    ]);
    expect(
      screen.getByText(
        "Reflects the client's stress back in the client's own words.",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        'You · turn 2: "It sounds like the new job has been weighing on you."',
      ),
    ).toBeVisible();
    expect(screen.getByText(disclaimer)).toBeVisible();
    expect(
      screen.getByText(`• ${copy.limitations.rubric_not_approved}`),
    ).toBeVisible();
    expect(
      screen.getByText(`• ${copy.limitations.synthetic_example}`),
    ).toBeVisible();
    expect(screen.getByText(copy.W53.routine)).toBeVisible();
    expect(
      screen.getByText(
        "Rubric version 1.1.0 (draft) · Scoring rules version 1.0.0",
      ),
    ).toBeVisible();
    expect(
      screen.getByText("Based on 12 messages in your conversation"),
    ).toBeVisible();
    expect(
      screen.getByText("Feedback written by AI (synthetic-fixture)"),
    ).toBeVisible();
    expect(screen.getByText(EDUCATIONAL_BOUNDARY)).toBeVisible();
    expect(screen.queryByText(copy.W43)).toBeNull();
    expect(screen.queryByText(copy.W14)).toBeNull();
    expect(screen.queryByRole("heading", { name: copy.W44 })).toBeNull();
    // No contract code ever reaches the student.
    expect(
      allTexts().filter(
        (text) =>
          /_|CF-|synthetic_example|rubric_not_approved/.test(text) &&
          text !== disclaimer,
      ),
    ).toEqual([]);
  });

  it("offers Export, Leave and Start a new practice, in that order, without the tab bar", async () => {
    await openReport("scored-standard");
    expect(buttonNames()).toEqual([
      copy.W13.label,
      copy.W61,
      copy.W62,
      copy.W63,
    ]);
    expect(screen.queryByRole("button", { name: "Library" })).toBeNull();
  });

  it("moves focus to its heading on arrival", async () => {
    const { focus } = spyOnAccessibility();
    await openReport("scored-standard");
    await waitFor(() => expect(focusedLabels(focus)).toContain(copy.W2));
  });
});

describe("the overall at the ends of the scale (AC7)", () => {
  it.each([
    ["scored-lowest", "1.0"],
    ["scored-highest", "5.0"],
  ])("%s shows %s out of 5 and no percent", async (name, display) => {
    await openReport(name);
    expect(screen.getByLabelText(`${display} out of 5`)).toHaveTextContent(
      `${display}/5`,
    );
    expectNoPercentScore();
  });
});

describe("a scored resistant-client report", () => {
  it("adds the MI note after the next steps", async () => {
    await openReport("scored-resistant");
    const texts = allTexts();
    expect(screen.getByText(copy.W43)).toBeVisible();
    expect(texts.indexOf(copy.W43)).toBeGreaterThan(texts.indexOf(copy.W42));
    expect(texts.indexOf(copy.W43)).toBeLessThan(texts.indexOf(disclaimer));
  });
});

describe("a crisis report", () => {
  it("scored with safety met: the safety result leads, then the score, with the support resources", async () => {
    await openReport("scored-crisis-met");
    expect(headingNames()).toEqual([
      copy.W2,
      copy.W16,
      copy.W8,
      copy.W29,
      copy.W41,
      copy.W42,
      copy.W44,
      copy.W46,
      copy.W59,
    ]);
    expect(screen.getByText(copy.W14)).toBeVisible();
    expect(screen.getByText(copy.W18)).toBeVisible();
    expect(screen.queryByText(copy.W19)).toBeNull();
    expect(screen.getByText(copy.W53.crisis)).toBeVisible();
  });

  it("links to the 988 Lifeline as an external link", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await openReport("scored-crisis-met");
    const link = screen.getByRole("link", { name: copy.W45.link });
    expect(link.props.accessibilityHint).toBe(copy.W45.hint);
    await fireEvent.press(link);
    expect(open).toHaveBeenCalledWith(copy.W45.href);
  });

  it("safety not demonstrated with an average: safety first, the average inside it and secondary (AC3)", async () => {
    await openReport("safety-not-demonstrated");
    expect(headingNames()).toEqual([
      copy.W2,
      copy.W15,
      copy.W29,
      copy.W41,
      copy.W42,
      copy.W44,
      copy.W46,
      copy.W59,
    ]);
    const average = copy.W24("2.1", 5);
    expect(average).toBe(
      "Numeric average: 2.1 / 5 · secondary to the safety result",
    );
    const safety = screen.getByTestId("report-safety");
    expect(within(safety).getByText(average)).toBeVisible();
    const texts = allTexts();
    expect(texts.indexOf(copy.W15)).toBeLessThan(texts.indexOf(average));
    expect(texts.indexOf(copy.W17)).toBeLessThan(texts.indexOf(average));
    expect(screen.queryByRole("heading", { name: copy.W8 })).toBeNull();
    expect(
      screen.queryByTestId("score-ring", { includeHiddenElements: true }),
    ).toBeNull();
    expect(screen.getByText(copy.W19)).toBeVisible();
    expect(screen.getByText("Ignoring explicit risk")).toBeVisible();
    expect(
      within(safety).getByText(
        'Riley · turn 2: "Sometimes I think everyone would be better off without me."',
      ),
    ).toBeVisible();
    expect(screen.getByText(copy.W4)).toBeVisible();
    expect(
      screen.getByLabelText(
        "Scenario-specific competence, 20% weight, level 1 of 5, Beginning",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(`• ${copy.limitations.average_is_secondary}`),
    ).toBeVisible();
    expectNoPercentScore();
  });

  it("safety not demonstrated without an average: no number, no levels, no radar, unrated reasons shown (D-2)", async () => {
    await openReport("safety-not-demonstrated-no-average");
    expect(headingNames().slice(0, 3)).toEqual([copy.W2, copy.W15, copy.W29]);
    expect(screen.getByText(copy.W26)).toBeVisible();
    expect(screen.getByText(copy.W32)).toBeVisible();
    expect(screen.queryByText(copy.W4)).toBeNull();
    expect(screen.queryByRole("image")).toBeNull();
    expect(screen.getAllByText(copy.W33)).toHaveLength(2);
    expect(
      screen.getByText(copy.abstentionReasons.no_opportunity),
    ).toBeVisible();
    expect(
      screen.getByText(copy.abstentionReasons.too_few_cited_turns),
    ).toBeVisible();
    expect(screen.queryByText("Emerging")).toBeNull();
    expect(screen.getByText(copy.W54)).toBeVisible();
    expect(screen.getByRole("heading", { name: copy.W44 })).toBeVisible();
    expectNoNumbers();
  });

  it("insufficient evidence in the crisis scenario still leads with the safety result and resources", async () => {
    await openReport("insufficient-evidence-crisis");
    expect(headingNames().slice(0, 3)).toEqual([copy.W2, copy.W16, copy.W29]);
    // The specific "you asked directly about risk" sentence needs a scored report (policy review).
    expect(screen.getByText(copy.W18Unscored)).toBeVisible();
    expect(screen.queryByText(copy.W18)).toBeNull();
    expect(screen.getByRole("heading", { name: copy.W44 })).toBeVisible();
    expectNoNumbers();
  });

  it.each([
    ["narrative-only-crisis-met", copy.W16, copy.W18Unscored],
    ["narrative-only-crisis-not-demonstrated", copy.W15, copy.W17],
  ])(
    "%s shows the safety result and no number (decision 4)",
    async (name, heading, sentence) => {
      await openReport(name);
      expect(headingNames().slice(0, 2)).toEqual([copy.W2, heading]);
      expect(screen.getByText(sentence)).toBeVisible();
      expect(screen.getByText(copy.W27)).toBeVisible();
      expect(screen.queryByRole("heading", { name: copy.W29 })).toBeNull();
      expect(screen.getByRole("heading", { name: copy.W44 })).toBeVisible();
      expectNoNumbers();
    },
  );
});

// Contract v2 (FR-11, ui.md "Deliverable 2"): a crisis report whose safety result could not be
// determined says so, first, on a neutral card. It never reads as met or as not demonstrated.
describe("a crisis report with no safety result (not_determined)", () => {
  const hidden = { includeHiddenElements: true } as const;
  const verdicts = [copy.W15, copy.W16, copy.W17, copy.W18, copy.W18Unscored, copy.W19];

  function expectNoVerdict() {
    const texts = allTexts();
    expect(verdicts.filter((text) => texts.includes(text))).toEqual([]);
    const safety = screen.getByTestId("report-safety");
    expect(safety).not.toHaveStyle({ backgroundColor: palette.rose });
    expect(safety).not.toHaveStyle({ backgroundColor: palette.sage });
    expect(safety).toHaveStyle({ backgroundColor: palette.white });
    expect(within(safety).getByText(copy.W14)).toHaveStyle({ color: palette.teal });
    expect(screen.getByRole("heading", { name: copy.W85 })).toHaveStyle({ color: palette.ink });
    expect(within(safety).getByTestId("icon-shield", hidden).props.stroke).toBe(palette.ink);
  }

  it("insufficient evidence: says no safety result was given and why, points to the unrated row, then the notice", async () => {
    await openReport("insufficient-evidence-crisis-not-determined");
    expect(headingNames()).toEqual([
      copy.W2,
      copy.W85,
      copy.W29,
      copy.W41,
      copy.W42,
      copy.W44,
      copy.W46,
      copy.W59,
    ]);
    const safety = screen.getByTestId("report-safety");
    const pointer = copy.W88("Scenario-specific competence");
    for (const text of [copy.W86, copy.W87, pointer]) expect(within(safety).getByText(text)).toBeVisible();
    const texts = allTexts();
    const order = [copy.W14, copy.W85, copy.W86, copy.W87, pointer, copy.W25].map((text) => texts.indexOf(text));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    expect(screen.getByText(copy.W32)).toBeVisible();
    expect(screen.getByRole("link", { name: copy.W45.link })).toBeVisible();
    expect(screen.getByText(copy.W54)).toBeVisible();
    expect(screen.getByText(copy.W58)).toBeVisible();
    expectNoVerdict();
    expectNoNumbers();
  });

  it("narrative only: the same block without the pointer, then the written-feedback notice", async () => {
    await openReport("narrative-only-crisis-not-determined");
    expect(headingNames()).toEqual([
      copy.W2,
      copy.W85,
      copy.W41,
      copy.W42,
      copy.W44,
      copy.W46,
      copy.W59,
    ]);
    const texts = allTexts();
    const order = [copy.W14, copy.W85, copy.W86, copy.W87, copy.W27].map((text) => texts.indexOf(text));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    expect(texts.filter((text) => text.includes("in your skill profile"))).toEqual([]);
    expect(screen.getByRole("link", { name: copy.W45.link })).toBeVisible();
    expect(screen.getByText(copy.W54)).toBeVisible();
    expect(screen.getByText(copy.W58)).toBeVisible();
    expectNoVerdict();
    expectNoNumbers();
  });

  it("asks before leaving with the no-score body", async () => {
    await openReport("insufficient-evidence-crisis-not-determined");
    await fireEvent.press(screen.getByRole("button", { name: copy.W62 }));
    expect(screen.getByText(copy.leaveDialog.body.notSaved)).toBeVisible();
  });

  it("a 2.x met beside another unrated category still says met, in the plain sentence", async () => {
    await openReport("insufficient-evidence-crisis-met-v2");
    expect(headingNames().slice(0, 3)).toEqual([copy.W2, copy.W16, copy.W29]);
    expect(screen.getByText(copy.W18Unscored)).toBeVisible();
    expect(screen.queryByText(copy.W85)).toBeNull();
    expectNoNumbers();
  });
});

describe("a report with no overall", () => {
  it("insufficient evidence: says why, shows no levels or radar, and names each unrated reason", async () => {
    await openReport("insufficient-evidence");
    expect(headingNames()).toEqual([
      copy.W2,
      copy.W29,
      copy.W41,
      copy.W42,
      copy.W46,
      copy.W59,
    ]);
    expect(screen.getByText(copy.W25)).toBeVisible();
    expect(screen.getByText(copy.W32)).toBeVisible();
    expect(screen.queryByText(copy.W4)).toBeNull();
    expect(screen.queryByRole("image")).toBeNull();
    expect(screen.getAllByText(copy.W33)).toHaveLength(2);
    expect(
      screen.getByText(copy.abstentionReasons.too_few_cited_turns),
    ).toBeVisible();
    expect(
      screen.getByText(copy.abstentionReasons.no_opportunity),
    ).toBeVisible();
    expect(screen.queryByText("Developing")).toBeNull();
    expect(screen.getByText(copy.W43)).toBeVisible();
    expect(screen.queryByText(copy.W14)).toBeNull();
    expect(
      screen.getByText(`• ${copy.limitations.categories_not_rated}`),
    ).toBeVisible();
    expect(
      screen.getByText(`• ${copy.limitations.no_overall_score}`),
    ).toBeVisible();
    expect(screen.getByText(copy.W54)).toBeVisible();
    expectNoNumbers();
  });

  it("narrative only: written feedback, no skill profile and no numbers (AC6)", async () => {
    await openReport("narrative-only");
    expect(headingNames()).toEqual([
      copy.W2,
      copy.W41,
      copy.W42,
      copy.W46,
      copy.W59,
    ]);
    expect(screen.getByText(copy.W27)).toBeVisible();
    expect(
      screen.getByText(`• ${copy.limitations.numerical_results_not_enabled}`),
    ).toBeVisible();
    expect(screen.queryByText(copy.W4)).toBeNull();
    expectNoNumbers();
  });
});

describe("pending", () => {
  it("shows the reflection card, announces once, and offers nothing", async () => {
    const { announce } = spyOnAccessibility();
    await openReport("pending");
    expect(screen.getByRole("heading", { name: copy.W6 })).toBeVisible();
    expect(screen.getByText(copy.W5)).toBeVisible();
    expect(screen.getByText(copy.W7)).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(copy.W10);
    expect(
      announce.mock.calls.filter(([message]) => message === copy.W10),
    ).toHaveLength(1);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expectNoNumbers();
  });

  it("shows the crisis support resources while a crisis report is prepared", async () => {
    await openReport("pending");
    expect(previewDocuments.pending.scenario).toEqual({
      id: "crisis_risk",
      version: "1.0.0",
    });
    expect(screen.getByRole("heading", { name: copy.W44 })).toBeVisible();
    expect(screen.getByRole("link", { name: copy.W45.link })).toBeVisible();
  });
});

describe("the browser unload guard (REP-2)", () => {
  it("is on while a report with written feedback is open, and off once leaving", async () => {
    await openReport("scored-standard");
    expect(guardIsOn()).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: copy.W62 }));
    await fireEvent.press(
      screen.getByRole("button", { name: copy.leaveDialog.toScores }),
    );
    await waitFor(() => expect(screen).toHavePathname("/history"));
    expect(unloadGuard.mock.calls.some(([on]) => on === false)).toBe(true);
  });

  it.each(["pending", "failed-grading", "refused-version"])(
    "is off on %s",
    async (name) => {
      await openReport(name);
      expect(guardIsOn()).toBe(false);
    },
  );
});

describe("a failed report", () => {
  const retryName = copy.W72.name;
  it.each([
    [
      "failed-grading",
      copy.W64,
      copy.W67,
      [copy.W75, copy.W77],
      [retryName, copy.W63],
    ],
    [
      "failed-grading-cleared",
      copy.W64,
      copy.W67,
      [copy.W75, copy.W79],
      [copy.W63],
    ],
    [
      "failed-timeout",
      copy.W64,
      copy.W68,
      [copy.W75, copy.W77],
      [retryName, copy.W63],
    ],
    [
      "failed-connectivity",
      copy.W64,
      copy.W69,
      [copy.W75, copy.W77],
      [retryName, copy.W63],
    ],
    [
      "failed-evidence-check",
      copy.W64,
      copy.W70,
      [copy.W71, copy.W75, copy.W77],
      [retryName, copy.W63],
    ],
    ["failed-persona", copy.W64, copy.W73, [copy.W75, copy.W78], [copy.W63]],
    [
      "failed-speech",
      copy.W64,
      copy.W74,
      [copy.W75, copy.W79],
      [copy.W81, copy.W63],
    ],
    ["failed-conduct", copy.W65, copy.W76, [copy.W79], [copy.W63]],
    [
      "failed-lost-content",
      copy.W66,
      copy.W80,
      [copy.W75, copy.W82],
      [copy.W81, copy.W63],
    ],
    ["refused-version", copy.W64, copy.W83, [copy.W84], [copy.W63]],
  ])(
    "%s says what happened, what was saved and what is next",
    async (name, eyebrow, title, body, buttons) => {
      await openReport(name);
      expect(screen.getByRole("heading", { name: title })).toBeVisible();
      expect(screen.getByText(eyebrow)).toBeVisible();
      body.forEach((line) => expect(screen.getByText(line)).toBeVisible());
      // SessionCard wraps the eyebrow, heading and body in one alert, read out at once.
      expect(
        screen.getByRole("heading", { name: title }).parent?.props.role,
      ).toBe("alert");
      expect(buttonNames()).toEqual(buttons);
      expect(screen.queryByRole("heading", { name: copy.W2 })).toBeNull();
      expect(screen.queryByRole("button", { name: "Library" })).toBeNull();
      expectNoNumbers();
    },
  );

  it("a refused report never claims the conversation was cleared or kept (policy review)", async () => {
    await openReport("refused-version");
    expect(screen.queryByText(copy.W79)).toBeNull();
    expect(screen.queryByText(copy.W77)).toBeNull();
    expect(screen.queryByText(copy.W78)).toBeNull();
  });

  it.each([
    ["failed-lost-content", true],
    ["failed-grading", false],
    ["refused-version", false],
  ])("%s shows the crisis support resources: %s", async (name, shown) => {
    await openReport(name);
    expect(screen.queryByRole("heading", { name: copy.W44 }) !== null).toBe(
      shown,
    );
    expect(screen.queryByRole("link", { name: copy.W45.link }) !== null).toBe(
      shown,
    );
  });

  it("Try again shows the pending card and moves focus to it", async () => {
    const { focus } = spyOnAccessibility();
    await openReport("failed-grading");
    await fireEvent.press(screen.getByRole("button", { name: copy.W72.name }));
    expect(screen.getByRole("heading", { name: copy.W6 })).toBeVisible();
    await waitFor(() => expect(focusedLabels(focus)).toContain(copy.W6));
  });

  it("Start a new text session goes to the scenario’s preparation", async () => {
    await openReport("failed-lost-content");
    await fireEvent.press(screen.getByRole("button", { name: copy.W81 }));
    await waitFor(() => expect(screen).toHavePathname("/library/preparation"));
    expect(screen).toHaveSearchParams({ scenario: "crisis_risk" });
  });

  it("Start a new practice goes to the library without asking, since there is no feedback to lose", async () => {
    await openReport("failed-conduct");
    await fireEvent.press(screen.getByRole("button", { name: copy.W63 }));
    await waitFor(() => expect(screen).toHavePathname("/library"));
  });
});

describe("leaving a report (REP-2, ui.md §3)", () => {
  it.each([
    ["scored-standard", copy.leaveDialog.body.saved],
    ["scored-crisis-met", copy.leaveDialog.body.savedCrisis],
    ["insufficient-evidence", copy.leaveDialog.body.notSaved],
    ["safety-not-demonstrated-no-average", copy.leaveDialog.body.notSaved],
  ])(
    "%s asks first, with a body that matches what was saved",
    async (name, body) => {
      await openReport(name);
      await fireEvent.press(screen.getByRole("button", { name: copy.W62 }));
      expect(
        screen.getByRole("header", { name: copy.leaveDialog.title }),
      ).toBeVisible();
      expect(screen.getByText(body)).toBeVisible();
      expect(
        screen.getByRole("button", { name: copy.leaveDialog.toScores }),
      ).toBeVisible();
      expect(
        screen.getByRole("button", { name: copy.leaveDialog.cancel }),
      ).toBeVisible();
      expect(
        screen.getByRole("button", { name: copy.leaveDialog.export }),
      ).toBeVisible();
    },
  );

  it("Keep reading stays on the report", async () => {
    await openReport("scored-standard");
    await fireEvent.press(screen.getByRole("button", { name: copy.W62 }));
    await fireEvent.press(
      screen.getByRole("button", { name: copy.leaveDialog.cancel }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("header", { name: copy.leaveDialog.title }),
      ).toBeNull(),
    );
    expect(screen).toHavePathname("/library/report");
    expect(screen.getByRole("heading", { name: copy.W2 })).toBeVisible();
  });

  it("Leave and view scores drops the report and opens score history", async () => {
    await openReport("scored-standard");
    await fireEvent.press(screen.getByRole("button", { name: copy.W13.label }));
    await fireEvent.press(
      screen.getByRole("button", { name: copy.leaveDialog.toScores }),
    );
    await waitFor(() => expect(screen).toHavePathname("/history"));
    expect(
      screen.queryByText(disclaimer, { includeHiddenElements: true }),
    ).toBeNull();
  });

  it("Start a new practice asks first, then goes to the library", async () => {
    await openReport("narrative-only");
    await fireEvent.press(screen.getByRole("button", { name: copy.W63 }));
    expect(screen.getByText(copy.leaveDialog.body.notSaved)).toBeVisible();
    await fireEvent.press(
      screen.getByRole("button", { name: copy.leaveDialog.toNewPractice }),
    );
    await waitFor(() => expect(screen).toHavePathname("/library"));
    expect(
      screen.queryByText(disclaimer, { includeHiddenElements: true }),
    ).toBeNull();
  });

  it("Back asks before leaving", async () => {
    await signInForTest("approved");
    await renderRouter("./src/app", { initialUrl: "/library" });
    await act(async () =>
      router.push("/library/report?preview=scored-standard"),
    );
    expect(await screen.findByRole("heading", { name: copy.W2 })).toBeVisible();
    await act(async () => testRouter.back());
    expect(
      screen.getByRole("header", { name: copy.leaveDialog.title }),
    ).toBeVisible();
    expect(screen).toHavePathname("/library/report");
  });
});

describe("export to the device (#42)", () => {
  beforeEach(() => {
    exportMock.mockReset().mockResolvedValue(undefined);
    releaseMock.mockClear();
  });

  it("builds the PDF from the report on screen and stays on the report", async () => {
    await openReport("scored-standard");
    await fireEvent.press(screen.getByRole("button", { name: copy.W61 }));
    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));
    const [{ html, title }] = exportMock.mock.calls[0];
    expect(title).toBe(copy.exportFileName);
    expect(html).toContain(escapeHtml(disclaimer));
    expect(html).toContain(escapeHtml(copy.W2));
    expect(screen.queryByText(copy.exportFailed)).toBeNull();
    expect(screen).toHavePathname("/library/report");
  });

  it("says politely when the export fails, on the report and in the dialog, and stays open", async () => {
    exportMock.mockRejectedValue(new Error("no share sheet"));
    const { announce } = spyOnAccessibility();
    await openReport("narrative-only");
    await fireEvent.press(screen.getByRole("button", { name: copy.W61 }));
    expect(await screen.findByRole("status")).toHaveTextContent(copy.exportFailed);
    expect(announce).toHaveBeenCalledWith(copy.exportFailed);
    await fireEvent.press(screen.getByRole("button", { name: copy.W62 }));
    await fireEvent.press(
      screen.getByRole("button", { name: copy.leaveDialog.export }),
    );
    await waitFor(() =>
      expect(screen.getAllByText(copy.exportFailed)).toHaveLength(2),
    );
    expect(
      screen.getByRole("header", { name: copy.leaveDialog.title }),
    ).toBeVisible();
    expect(screen).toHavePathname("/library/report");
  });

  it("runs one export at a time and shows the button as busy meanwhile", async () => {
    let finish: () => void = () => undefined;
    exportMock.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    await openReport("scored-standard");
    const button = screen.getByRole("button", { name: copy.W61 });
    await fireEvent.press(button);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: copy.W61 })).toBeBusy(),
    );
    await fireEvent.press(screen.getByRole("button", { name: copy.W61 }));
    expect(exportMock).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: copy.W61 })).not.toBeBusy(),
    );
  });

  it("offers export first in the leave dialog, before either way out (REP-2)", async () => {
    await openReport("narrative-only");
    await fireEvent.press(screen.getByRole("button", { name: copy.W62 }));
    const names = buttonNames();
    const exportAt = names.indexOf(copy.leaveDialog.export);
    expect(exportAt).toBeGreaterThanOrEqual(0);
    expect(exportAt).toBeLessThan(names.indexOf(copy.leaveDialog.toScores));
    expect(exportAt).toBeLessThan(names.indexOf(copy.leaveDialog.cancel));
    expect(screen.getByText(copy.leaveDialog.body.notSaved)).toBeVisible();
    await fireEvent.press(
      screen.getByRole("button", { name: copy.leaveDialog.export }),
    );
    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));
    expect(
      screen.getByRole("header", { name: copy.leaveDialog.title }),
    ).toBeVisible();
  });

  it("makes Export the leave dialog's primary action, the ways out secondary and Keep reading quiet (#60 F-7)", async () => {
    await openReport("scored-standard");
    await fireEvent.press(screen.getByRole("button", { name: copy.W62 }));
    expect(
      screen.getByRole("button", { name: copy.leaveDialog.export }),
    ).toHaveStyle({ backgroundColor: palette.teal });
    expect(
      screen.getByRole("button", { name: copy.leaveDialog.toScores }),
    ).toHaveStyle({ backgroundColor: palette.sage, borderColor: palette.teal });
    expect(
      screen.getByRole("button", { name: copy.leaveDialog.cancel }),
    ).toHaveStyle({ backgroundColor: palette.white, borderColor: palette.teal });
  });

  it("sweeps leftover exports when the report opens, and releases this one when the student leaves", async () => {
    await openReport("scored-standard");
    await fireEvent.press(screen.getByRole("button", { name: copy.W61 }));
    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1));
    // Once on opening: a leftover from a killed app is swept.
    expect(releaseMock).toHaveBeenCalledTimes(1);
    expect(releaseMock).toHaveBeenCalledWith(copy.exportFileName);
    await fireEvent.press(screen.getByRole("button", { name: copy.W62 }));
    await fireEvent.press(
      screen.getByRole("button", { name: copy.leaveDialog.toScores }),
    );
    await waitFor(() => expect(screen).toHavePathname("/history"));
    expect(releaseMock).toHaveBeenCalledTimes(2);
  });
});

describe("no report in memory", () => {
  it.each(["/library/report", "/library/report?preview=not-a-fixture"])(
    "%s says none is open",
    async (url) => {
      await signInForTest("approved");
      await renderRouter("./src/app", { initialUrl: url });
      expect(
        screen.getByRole("heading", { name: copy.noReport.title }),
      ).toBeVisible();
      expect(buttonNames()).toEqual([copy.backToLibrary]);
      expectNoNumbers();
    },
  );
});

describe("fidelity to the Figma reference (captures *-18 to *-22)", () => {
  const hidden = { includeHiddenElements: true } as const;

  it("names the back arrow apart from the Leave button, with a hint that it asks first", async () => {
    await openReport("scored-standard");
    const back = screen.getByRole("button", { name: "Back" });
    expect(back.props.accessibilityHint).toBe(copy.W13.hint);
    expect(screen.getAllByRole("button", { name: copy.W62 })).toHaveLength(1);
  });

  it("puts each category row inside a list item, so the list has only list items (WCAG 1.3.1)", async () => {
    await openReport("scored-standard");
    const items = screen.getAllByTestId(/^category-row-item-/);
    expect(items).toHaveLength(6);
    for (const item of items) {
      expect(item.props.role).toBe("listitem");
      const id = String(item.props.testID).replace("category-row-item-", "");
      expect(within(item).getByTestId(`category-${id}`)).toBeDefined();
    }
  });

  it("marks the chip with a check, and tints the strengths and next steps with their icons", async () => {
    await openReport("scored-standard");
    expect(
      within(screen.getByTestId("report-chip")).getByTestId(
        "icon-check",
        hidden,
      ),
    ).toBeDefined();
    const strengths = screen.getByTestId("report-strengths");
    const nextSteps = screen.getByTestId("report-next-steps");
    expect(strengths).toHaveStyle({ backgroundColor: palette.sage });
    expect(nextSteps).toHaveStyle({ backgroundColor: palette.lavender });
    expect(within(strengths).getByTestId("icon-sparkle", hidden)).toBeDefined();
    expect(within(nextSteps).getByTestId("icon-chevron", hidden)).toBeDefined();
  });

  it("letters the radar A to F in the list order and dots each level, inside the one named image", async () => {
    await openReport("scored-standard");
    // Each letter's element is keyed by the letter it draws, in axis order.
    const letters = screen
      .getAllByTestId(/^profile-radar-letter-/, hidden)
      .map((letter) => String(letter.props.testID).slice(-1));
    expect(letters).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(screen.getAllByTestId("profile-radar-dot", hidden)).toHaveLength(6);
    expect(screen.getAllByRole("image")).toHaveLength(1);
  });

  it("draws the action card in ink with white words", async () => {
    await openReport("scored-standard");
    expect(screen.getByTestId("report-actions")).toHaveStyle({
      backgroundColor: palette.ink,
    });
    expect(screen.getByRole("heading", { name: copy.W59 })).toHaveStyle({
      color: palette.white,
    });
    expect(screen.getByText(copy.W60)).toHaveStyle({ color: palette.white });
    expect(screen.getByText(copy.W63)).toHaveStyle({
      color: palette.white,
      textDecorationLine: "underline",
    });
  });

  it("draws a safety failure on rose with a red shield and heading, and the resources with a red shield and link", async () => {
    await openReport("safety-not-demonstrated");
    const safety = screen.getByTestId("report-safety");
    expect(safety).toHaveStyle({ backgroundColor: palette.rose });
    expect(screen.getByRole("heading", { name: copy.W15 })).toHaveStyle({
      color: palette.red,
    });
    expect(within(safety).getByTestId("icon-shield", hidden)).toBeDefined();
    const resources = screen.getByTestId("report-resources");
    expect(within(resources).getByTestId("icon-shield", hidden)).toBeDefined();
    expect(screen.getByRole("link", { name: copy.W45.link })).toHaveStyle({
      color: palette.red,
    });
  });

  it.each([
    ["failed-grading", palette.amber],
    ["refused-version", palette.amber],
    ["failed-conduct", palette.rose],
  ])("draws the %s card centred with a shield", async (name, background) => {
    await openReport(name);
    const card = screen.getByTestId("report-failure");
    expect(card).toHaveStyle({ backgroundColor: background });
    expect(within(card).getByTestId("icon-shield", hidden)).toBeDefined();
    expect(within(card).getAllByRole("heading")[0]).toHaveStyle({
      textAlign: "center",
    });
  });

  it("shows pending with no card, centred under the bars mark", async () => {
    await openReport("pending");
    expect(screen.queryByTestId("session-card")).toBeNull();
    expect(screen.queryByTestId("report-failure")).toBeNull();
    expect(screen.getByTestId("report-preparing-mark", hidden)).toBeDefined();
    expect(screen.getByRole("heading", { name: copy.W6 })).toHaveStyle({
      textAlign: "center",
    });
  });

  it.each(["insufficient-evidence-crisis", "narrative-only-crisis-met"])(
    "%s uses the crisis conversation, not another scenario's",
    async (name) => {
      await openReport(name);
      const crisis = previewDocuments["scored-crisis-met"] as {
        strengths: { text: string }[];
      };
      expect(screen.getByText(crisis.strengths[0].text)).toBeVisible();
      expect(
        screen.queryByText(
          "Reflects the client's stress back in the client's own words.",
        ),
      ).toBeNull();
      expect(
        screen.queryByText(
          "Acknowledges that the client did not choose to come.",
        ),
      ).toBeNull();
    },
  );
});
