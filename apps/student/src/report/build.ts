import type { ReportPreview } from './preview';

// Whether this build may show a synthetic report and open the fixture preview: a development build
// (__DEV__, which Jest also sets), or a local or test export made with EXPO_PUBLIC_REPORT_PREVIEW=1
// for QA captures. Deploy builds set neither, so the reader refuses every fixture there (contract §2).
export const reportPreviewEnabled = __DEV__ || process.env.EXPO_PUBLIC_REPORT_PREVIEW === '1';

// The fixture preview (#38, QA and screenshots only). Both values are inlined at build time, so in a
// deploy build the require below is dropped and no fixture ships, like the voice demo (#43).
export const reportPreview: ReportPreview | undefined =
  __DEV__ || process.env.EXPO_PUBLIC_REPORT_PREVIEW === '1'
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./preview').reportPreview
    : undefined;
