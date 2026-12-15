// Export on iOS and Android (#42, PA-6): expo-print turns the report page into a PDF in the app's
// cache, the native share sheet lets the student keep it wherever they choose, and the cache copy is
// then deleted. The app keeps no copy of the student's report (DAT-1: only the file the student
// chooses to export). The web build uses exportReport.web.ts instead.
//
// If the app is killed while the share sheet is open, the delete never runs. So every report screen
// sweeps leftover export PDFs when it opens and closes, and each export sweeps before it prints
// (owner, 2026-12-13: "Sweep it on report open").
import { Directory, File, Paths } from 'expo-file-system';
import { printToFileAsync } from 'expo-print';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { ExportUnavailableError, type ExportRequest } from './exportReport.shared';

// Where expo-print writes on both platforms: <cache>/Print/<uuid>.pdf.
const PRINT_FOLDER = 'Print';

// The app's own copies of an export: the renamed PDF and anything expo-print left behind.
function exportFiles(title: string | undefined): File[] {
  const named = title === undefined ? [] : [new File(Paths.cache, `${title}.pdf`)];
  const folder = new Directory(Paths.cache, PRINT_FOLDER);
  const printed = folder.exists
    ? folder.list().filter((entry): entry is File => entry instanceof File && entry.uri.toLowerCase().endsWith('.pdf'))
    : [];
  return [...named, ...printed];
}

function deleteQuietly(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    // Already gone, or the system cleared its cache first. Either way no copy is left.
  }
}

function sweep(title: string | undefined): void {
  try {
    exportFiles(title).forEach(deleteQuietly);
  } catch {
    // The cache can't be listed right now; the next sweep tries again.
  }
}

export async function exportReport({ html, title }: ExportRequest): Promise<void> {
  if (!(await isAvailableAsync())) throw new ExportUnavailableError();
  sweep(title);
  const printed = new File((await printToFileAsync({ html })).uri);
  // A readable name for the student's copy, in place of the printer's random one.
  const named = new File(Paths.cache, `${title}.pdf`);
  try {
    printed.move(named);
    await shareAsync(named.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
  } finally {
    deleteQuietly(printed);
    deleteQuietly(named);
  }
}

// Deletes any export PDF a killed app left in the cache. The report screen calls it when it opens and
// when it closes.
export function releaseExport(title?: string): void {
  sweep(title);
}
