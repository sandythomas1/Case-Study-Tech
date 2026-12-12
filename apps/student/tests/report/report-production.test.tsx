import { act, renderRouter, screen } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { reportCopy as copy } from '../../src/report/copy';
import { clearReport, handReport, handedReport } from '../../src/report/handoff';
import { resetSession, signInForTest } from '../support/auth';

jest.mock('../../src/auth/runtime', () => ({ session: jest.requireActual('../support/auth').testSession }));
jest.mock('@react-native-google-signin/google-signin', () => jest.requireActual('../support/auth').googleSignInMock);

// A deploy build (AC6, FR-1): it has no fixture preview, and even if a synthetic report reached the
// screen, the reader would refuse it and show the fallback, never a score.
const mockBuild = { reportPreviewEnabled: false, reportPreview: undefined as unknown };
jest.mock('../../src/report/build', () => ({
  get reportPreviewEnabled() {
    return mockBuild.reportPreviewEnabled;
  },
  get reportPreview() {
    return mockBuild.reportPreview;
  },
}));

beforeEach(async () => {
  mockBuild.reportPreview = undefined;
  await resetSession();
  await signInForTest('approved');
});

it('ignores the preview parameter and says no report is open', async () => {
  await renderRouter('./src/app', { initialUrl: '/library/report?preview=scored-standard' });
  expect(screen.getByRole('heading', { name: copy.noReport.title })).toBeVisible();
  expect(screen.queryByText('3.6')).toBeNull();
});

it('refuses a synthetic report that reaches the screen, showing the fallback and no score', async () => {
  mockBuild.reportPreview = jest.requireActual('../../src/report/preview').reportPreview;
  await renderRouter('./src/app', { initialUrl: '/library/report?preview=scored-standard' });
  expect(screen.getByRole('heading', { name: copy.W83 })).toBeVisible();
  expect(screen.getByText(copy.W84)).toBeVisible();
  expect(screen.queryByText('3.6', { includeHiddenElements: true })).toBeNull();
  expect(screen.queryByRole('heading', { name: copy.W2 })).toBeNull();
});

it('refuses a synthetic report handed over by the session screen (#68), showing the fallback and no score', async () => {
  const { previewDocuments } = jest.requireActual('../../src/report/preview');
  try {
    await renderRouter('./src/app', { initialUrl: '/library' });
    // As the session screen does: hand the report over, then open the report screen.
    handReport({ kind: 'report', document: previewDocuments['scored-standard'] });
    await act(async () => router.replace('/library/report'));
    expect(screen.getByRole('heading', { name: copy.W83 })).toBeVisible();
    expect(screen.queryByText('3.6', { includeHiddenElements: true })).toBeNull();
    // Read once: on screen, it is no longer handed over.
    expect(handedReport()).toBeUndefined();
  } finally {
    clearReport();
  }
});
