// What both export builds share (exportReport.ts on iOS and Android, exportReport.web.ts on the web).

export type ExportRequest = {
  // The whole page from reportDocumentHtml.
  html: string;
  // The PDF's file name without ".pdf", and the share sheet's title on Android.
  title: string;
};

// Thrown when this device can't share a file. The screen shows the export failure notice.
export class ExportUnavailableError extends Error {
  constructor() {
    super('File sharing is not available on this device.');
    this.name = 'ExportUnavailableError';
  }
}
