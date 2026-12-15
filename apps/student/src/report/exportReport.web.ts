// Export on the web (#42, PA-6; owner, 2026-12-13: "expo-print + print dialog"). The report page is
// printed from a hidden frame, so the browser's print dialog shows the report alone and the student
// saves it with "Save as PDF". The page never leaves the device and the app writes nothing to storage.
//
// The frame is sandboxed with no scripts: the parent may print it, but nothing inside it can run, even
// if a report slipped past both the reader and the HTML escaping. It is removed after printing, before
// the next export, and when the report screen closes.
import type { ExportRequest } from './exportReport.shared';

let frame: HTMLIFrameElement | undefined;

// The web keeps no file, so the name the native build sweeps by isn't needed here.
export function releaseExport(): void {
  frame?.remove();
  frame = undefined;
}

function loadFrame(html: string): Promise<HTMLIFrameElement> {
  return new Promise((resolve, reject) => {
    const next = document.createElement('iframe');
    // allow-modals lets the parent open the print dialog; allow-same-origin lets it reach the frame.
    // Without allow-scripts nothing in the page runs.
    next.setAttribute('sandbox', 'allow-modals allow-same-origin');
    next.setAttribute('aria-hidden', 'true');
    next.tabIndex = -1;
    next.title = 'Report export';
    Object.assign(next.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    next.addEventListener('load', () => resolve(next), { once: true });
    next.addEventListener('error', () => reject(new Error('The report page did not load for printing.')), { once: true });
    next.srcdoc = html;
    document.body.appendChild(next);
  });
}

export async function exportReport({ html }: ExportRequest): Promise<void> {
  releaseExport();
  const loaded = await loadFrame(html);
  frame = loaded;
  const page = loaded.contentWindow;
  if (!page) {
    releaseExport();
    throw new Error('The report page has no window to print.');
  }
  page.addEventListener('afterprint', () => {
    if (frame === loaded) releaseExport();
  }, { once: true });
  // Focus stays on the Export button: the frame is hidden from assistive tech and removed after
  // printing, so moving focus into it would lose the student's place.
  page.print();
}
