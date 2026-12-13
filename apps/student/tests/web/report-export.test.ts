import { exportReport, releaseExport } from "../../src/report/exportReport.web";

// Export on the web (#42): the report page is printed from a hidden, script-free frame, so the
// browser's print dialog ("Save as PDF") shows the report alone. jsdom can't print, so each frame's
// window is a stand-in that records what the export asked of it.

type FakePage = { focus: jest.Mock; print: jest.Mock; addEventListener: jest.Mock };
const pages = new Map<HTMLIFrameElement, FakePage>();

const frames = () => Array.from(document.querySelectorAll("iframe"));

beforeEach(() => {
  pages.clear();
  jest.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockImplementation(function (this: HTMLIFrameElement) {
    let page = pages.get(this);
    if (!page) {
      page = { focus: jest.fn(), print: jest.fn(), addEventListener: jest.fn() };
      pages.set(this, page);
    }
    return page as unknown as Window;
  });
  // jsdom doesn't load srcdoc, so each frame says it loaded once it is in the page.
  const append = document.body.appendChild.bind(document.body);
  jest.spyOn(document.body, "appendChild").mockImplementation(<T extends Node>(node: T): T => {
    const added = append(node);
    if (node instanceof HTMLIFrameElement) queueMicrotask(() => node.dispatchEvent(new Event("load")));
    return added;
  });
});

afterEach(() => {
  releaseExport();
  jest.restoreAllMocks();
});

const request = { html: "<!DOCTYPE html><p>report</p>", title: "CaseStudy Tech feedback report" };

describe("export on the web (#42)", () => {
  it("prints the report page from a hidden frame that can't run scripts", async () => {
    await exportReport(request);
    const [frame] = frames();
    expect(frame.srcdoc).toBe(request.html);
    expect(frame.getAttribute("sandbox")).toBe("allow-modals allow-same-origin");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(frame.getAttribute("aria-hidden")).toBe("true");
    expect(frame.tabIndex).toBe(-1);
    expect(frame.style.width).toBe("0px");
    expect(pages.get(frame)?.print).toHaveBeenCalledTimes(1);
  });

  it("removes the frame after printing", async () => {
    await exportReport(request);
    const [frame] = frames();
    const page = pages.get(frame)!;
    const [event, afterPrint] = page.addEventListener.mock.calls[0];
    expect(event).toBe("afterprint");
    afterPrint();
    expect(frames()).toHaveLength(0);
  });

  it("keeps one frame at most: a new export replaces the last one", async () => {
    await exportReport(request);
    const [first] = frames();
    await exportReport({ ...request, html: "<!DOCTYPE html><p>again</p>" });
    expect(frames()).toHaveLength(1);
    expect(frames()[0]).not.toBe(first);
    // The first frame's late afterprint doesn't remove the second.
    pages.get(first)!.addEventListener.mock.calls[0][1]();
    expect(frames()).toHaveLength(1);
  });

  it("removes the frame when the report closes", async () => {
    await exportReport(request);
    releaseExport();
    expect(frames()).toHaveLength(0);
  });

  it("writes nothing to web storage", async () => {
    localStorage.clear();
    sessionStorage.clear();
    await exportReport(request);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
