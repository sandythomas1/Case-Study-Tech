import { printToFileAsync } from "expo-print";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { exportReport, releaseExport } from "../../src/report/exportReport";
import { ExportUnavailableError } from "../../src/report/exportReport.shared";

// A file system held in memory: which paths exist, and every delete.
const mockFiles = new Set<string>();
const mockDeleted: string[] = [];

jest.mock("expo-file-system", () => {
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === "string" ? part : part.uri)).join("/");
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      if (!mockFiles.delete(this.uri)) throw new Error("no such file");
      mockDeleted.push(this.uri);
    }
    move(target: File) {
      if (!mockFiles.delete(this.uri)) throw new Error("no such file");
      mockFiles.add(target.uri);
      this.uri = target.uri;
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === "string" ? part : part.uri)).join("/");
    }
    get exists() {
      return [...mockFiles].some((path) => path.startsWith(`${this.uri}/`));
    }
    list() {
      return [...mockFiles]
        .filter((path) => path.startsWith(`${this.uri}/`) && !path.slice(this.uri.length + 1).includes("/"))
        .map((path) => new File(path));
    }
  }
  return { Directory, File, Paths: { cache: { uri: "file:///cache" } } };
});
jest.mock("expo-print", () => ({ printToFileAsync: jest.fn() }));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

const print = jest.mocked(printToFileAsync);
const available = jest.mocked(isAvailableAsync);
const share = jest.mocked(shareAsync);

const request = { html: "<!DOCTYPE html><p>report</p>", title: "CaseStudy Tech feedback report" };
const named = "file:///cache/CaseStudy Tech feedback report.pdf";
const printed = "file:///cache/Print/3f1c.pdf";

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockDeleted.length = 0;
  available.mockResolvedValue(true);
  print.mockImplementation(async () => {
    mockFiles.add(printed);
    return { uri: printed, numberOfPages: 1 };
  });
  share.mockResolvedValue(undefined);
});

describe("export on iOS and Android (#42)", () => {
  it("prints the page to a PDF, shares it under the report's name, then deletes the app's copy", async () => {
    await exportReport(request);
    expect(print).toHaveBeenCalledWith({ html: request.html });
    expect(share).toHaveBeenCalledWith(named, {
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
      dialogTitle: request.title,
    });
    expect(mockFiles.size).toBe(0);
    expect(mockDeleted).toEqual([named]);
  });

  it("replaces a copy an earlier export left behind", async () => {
    mockFiles.add(named);
    await exportReport(request);
    expect(share).toHaveBeenCalledWith(named, expect.anything());
    expect(mockFiles.size).toBe(0);
  });

  it("deletes the app's copy even when sharing fails, and reports the failure", async () => {
    share.mockRejectedValue(new Error("share sheet failed"));
    await expect(exportReport(request)).rejects.toThrow("share sheet failed");
    expect(mockFiles.size).toBe(0);
  });

  it("deletes the printed file when it can't be renamed", async () => {
    const move = jest.spyOn(jest.requireMock("expo-file-system").File.prototype, "move").mockImplementation(() => {
      throw new Error("disk full");
    });
    await expect(exportReport(request)).rejects.toThrow("disk full");
    expect(mockFiles.size).toBe(0);
    expect(share).not.toHaveBeenCalled();
    move.mockRestore();
  });

  it("prints nothing on a device that can't share a file", async () => {
    available.mockResolvedValue(false);
    await expect(exportReport(request)).rejects.toBeInstanceOf(ExportUnavailableError);
    expect(print).not.toHaveBeenCalled();
    expect(mockFiles.size).toBe(0);
  });

  it("sweeps export PDFs a killed app left behind, before it prints", async () => {
    const leftover = "file:///cache/Print/old.pdf";
    mockFiles.add(leftover);
    mockFiles.add(named);
    await exportReport(request);
    expect(mockDeleted).toEqual(expect.arrayContaining([leftover, named]));
    expect(mockFiles.size).toBe(0);
  });
});

describe("the sweep when a report screen opens or closes (#42, owner 2026-12-13)", () => {
  it("deletes the renamed PDF and every printed PDF, and nothing else", () => {
    mockFiles.add(named);
    mockFiles.add("file:///cache/Print/a.pdf");
    mockFiles.add("file:///cache/Print/B.PDF");
    mockFiles.add("file:///cache/Print/notes.txt");
    mockFiles.add("file:///cache/other.pdf");
    releaseExport(request.title);
    expect([...mockFiles].sort()).toEqual(["file:///cache/Print/notes.txt", "file:///cache/other.pdf"]);
  });

  it("does nothing when nothing was left", () => {
    expect(() => releaseExport(request.title)).not.toThrow();
    expect(mockDeleted).toEqual([]);
  });
});
