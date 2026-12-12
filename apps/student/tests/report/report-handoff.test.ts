import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clearReport, handReport, handedReport } from '../../src/report/handoff';

// The report the session screen hands to the report screen (#68, R5, REP-1): app memory only, read once.

beforeEach(clearReport);

describe('the handed report', () => {
  const document = { contract: 'cst.report', strengths: [{ text: 'Reflected feelings.' }] };

  it('holds nothing until a report is handed over', () => {
    expect(handedReport()).toBeUndefined();
  });

  it('holds the report exactly as it arrived until the report screen clears it', () => {
    handReport({ kind: 'report', document, scenario: { title: 'Routine intake', clientName: 'Jordan' } });
    const taken = handedReport();
    expect(taken).toEqual({ kind: 'report', document, scenario: { title: 'Routine intake', clientName: 'Jordan' } });
    expect(taken?.kind === 'report' && taken.document).toBe(document);
    clearReport();
    expect(handedReport()).toBeUndefined();
  });

  it('carries a failed grading with its scenario and no report', () => {
    handReport({ kind: 'grading-failed', scenarioId: 'crisis_risk' });
    expect(handedReport()).toEqual({ kind: 'grading-failed', scenarioId: 'crisis_risk' });
  });

  it('keeps only the latest handed over', () => {
    handReport({ kind: 'grading-failed', scenarioId: 'routine_intake' });
    handReport({ kind: 'report', document });
    expect(handedReport()).toEqual({ kind: 'report', document });
  });

  it('keeps its own copy, which nothing can change afterwards', () => {
    const handoff: { kind: 'grading-failed'; scenarioId: 'routine_intake' | 'crisis_risk' } = { kind: 'grading-failed', scenarioId: 'routine_intake' };
    handReport(handoff);
    handoff.scenarioId = 'crisis_risk';
    const taken = handedReport();
    expect(taken).toEqual({ kind: 'grading-failed', scenarioId: 'routine_intake' });
    expect(Object.isFrozen(taken)).toBe(true);
  });

  it('is gone once cleared', () => {
    handReport({ kind: 'report', document });
    clearReport();
    expect(handedReport()).toBeUndefined();
  });

  it('is kept in a module variable only: no storage, log, URL or route parameter', () => {
    const source = readFileSync(resolve(__dirname, '../../src/report/handoff.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    expect(source).not.toMatch(/console\.|localStorage|sessionStorage|indexedDB|AsyncStorage|SecureStore|Linking|router|params|history/i);
    expect(source.match(/^import .*$/gm)).toEqual([
      "import type { ScenarioId } from '../library/scenarios';",
      "import type { ScenarioNames } from './contract';",
    ]);
  });
});
