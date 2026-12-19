import type { NarrativeReport } from '../../src/report/contract';
import { reportDocumentHtml } from '../../src/report/exportDocument';
import { previewDocuments, reportPreview } from '../../src/report/preview';
import { readReport } from '../../src/report/readReport';

// The exported page's largest type is for the score number alone (Issue 245). A report without an
// overall score has a sentence in its place, which is body text, as on the screen.

const reports = reportPreview.names.flatMap((name) => {
  const reading = readReport(previewDocuments[name], { allowSynthetic: true });
  if (reading.kind !== 'report' || reading.report.state === 'pending' || reading.report.state === 'failed') return [];
  return [{ name, report: reading.report as NarrativeReport }];
});

// The text of every element that the page's own styles print larger than the title's 22pt.
function oversized(report: NarrativeReport): string[] {
  document.documentElement.innerHTML = reportDocumentHtml(report, undefined);
  return [...document.body.querySelectorAll<HTMLElement>('*')]
    .filter((element) => parseFloat(getComputedStyle(element).fontSize) > 22 && getComputedStyle(element).fontSize.endsWith('pt'))
    .map((element) => element.textContent ?? '');
}

describe('the exported page', () => {
  it('is checked in every state with written feedback', () => {
    expect(new Set(reports.map(({ report }) => report.state))).toEqual(
      new Set(['scored', 'safety_not_demonstrated', 'insufficient_evidence', 'narrative_only']),
    );
  });

  it.each(reports)('prints only a score number larger than its title: $name', ({ report }) => {
    expect(oversized(report)).toEqual(
      report.state === 'scored' ? [`${report.overall.display}/${report.scale.max}`] : [],
    );
  });

  // The check above reads only sizes in pt over 22. This one refuses any size or weight, in any unit.
  it.each(reports.filter(({ report }) => !('overall' in report && report.overall)))(
    'gives the sentence in place of a score no type of its own: $name',
    ({ report }) => {
      document.documentElement.innerHTML = reportDocumentHtml(report, undefined);
      const body = getComputedStyle(document.body);
      for (const selector of ['section.score', 'section.score > p']) {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`The page has no ${selector}`);
        const { fontSize, fontWeight } = getComputedStyle(element);
        // jsdom leaves an inherited size or weight empty.
        expect(['', body.fontSize]).toContain(fontSize);
        expect(['', body.fontWeight]).toContain(fontWeight);
      }
    },
  );
});
