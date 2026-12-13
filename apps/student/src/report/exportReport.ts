// Export on iOS and Android (#42, PA-6): expo-print turns the report page into a PDF in the app's
// cache, the native share sheet lets the student keep it wherever they choose, and the cache copy is
// then deleted. The app keeps no copy of the student's report (DAT-1: only the file the student
// chooses to export). The web build uses exportReport.web.ts instead.
import { File, Paths } from 'expo-file-system';
import { printToFileAsync } from 'expo-print';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { ExportUnavailableError, type ExportRequest } from './exportReport.shared';

function deleteQuietly(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    // Already gone, or the system cleared its cache first. Either way no copy is left.
  }
}

export async function exportReport({ html, title }: ExportRequest): Promise<void> {
  if (!(await isAvailableAsync())) throw new ExportUnavailableError();
  const printed = new File((await printToFileAsync({ html })).uri);
  // A readable name for the student's copy, in place of the printer's random one.
  const named = new File(Paths.cache, `${title}.pdf`);
  try {
    deleteQuietly(named);
    printed.move(named);
    await shareAsync(named.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
  } finally {
    deleteQuietly(printed);
    deleteQuietly(named);
  }
}

// Nothing to release on native: the PDF is deleted as soon as the share sheet closes.
export function releaseExport(): void {}
