import fixture from '../../../../report/fixtures/v1/history.json';
import { historyCategories, parseHistory } from '../../src/history/history';

// #41: GET /v1/scores is read as the cst.history document of report contract v1 §7, strictly.
type Doc = { contract: string; contract_version: string; synthetic: boolean; entries: Record<string, unknown>[] };
const copyOf = (): Doc => JSON.parse(JSON.stringify(fixture));

describe('reading the score history', () => {
  it('reads the contract fixture newest first, with scores only', () => {
    const entries = parseHistory(fixture);
    expect(entries?.map((e) => e.recordId)).toEqual(['h-0006', 'h-0005', 'h-0004', 'h-0003', 'h-0002', 'h-0001']);
    expect(entries?.[0]).toEqual({
      recordId: 'h-0006', scenarioId: 'crisis_risk', completedAt: '2026-11-20T15:04:05Z',
      overall: '3.8', levels: [4, 4, 4, 3, 3, 4], safetyResult: 'met',
    });
    expect(entries?.[1].safetyResult).toBeUndefined();
    expect(entries?.[3].safetyResult).toBe('not_demonstrated');
  });

  it('puts the newest first whatever order arrives (REP-5)', () => {
    const doc = copyOf();
    doc.entries.reverse();
    expect(parseHistory(doc)?.map((e) => e.recordId)[0]).toBe('h-0006');
  });

  it('names the six categories in the rubric order', () => {
    expect(historyCategories.map((c) => c.id)).toEqual(fixture.entries[0].categories.map((c) => c.id));
  });

  it('reads entries without a provenance, as records are kept (D-5, owner 2026-12-13)', () => {
    const doc = copyOf();
    doc.entries[0].provenance = null;
    delete doc.entries[1].provenance;
    expect(parseHistory(doc)).toHaveLength(6);
  });

  it('drops fields it does not know from a newer 1.x, and copies none of them (contract §9, REP-3)', () => {
    const doc = copyOf() as Doc & Record<string, unknown>;
    doc.student = 'someone';
    doc.contract_version = '1.4.0';
    doc.entries[1].transcript = 'Synthetic transcript text';
    (doc.entries[1].overall as Record<string, unknown>).note = 'Synthetic note';
    (doc.entries[1].categories as Record<string, unknown>[])[0].evidence = 'Synthetic quote';
    const entries = parseHistory(doc);
    expect(entries?.[1]).toEqual({
      recordId: 'h-0005', scenarioId: 'routine_intake', completedAt: '2026-11-18T10:00:00Z', overall: '3.6', levels: [4, 4, 3, 4, 3, 3],
    });
    expect(JSON.stringify(entries)).not.toMatch(/Synthetic|someone/);
  });

  it('keeps the sample mark of a sample entry and gives a real entry none (#224, history 1.1.0)', () => {
    const doc = copyOf();
    doc.contract_version = '1.1.0';
    (doc.entries[1] as Record<string, unknown>).sample = true;
    const entries = parseHistory(doc);
    expect(entries?.[1]).toEqual({
      recordId: 'h-0005', scenarioId: 'routine_intake', completedAt: '2026-11-18T10:00:00Z', overall: '3.6', levels: [4, 4, 3, 4, 3, 3], sample: true,
    });
    expect(entries?.filter((entry) => 'sample' in entry)).toHaveLength(1);
  });

  it.each([false, 'true', 1, null])('refuses the whole answer when a sample mark is %p, never showing a sample as real', (mark) => {
    const doc = copyOf();
    (doc.entries[1] as Record<string, unknown>).sample = mark;
    expect(parseHistory(doc)).toBeUndefined();
  });

  it('reads an empty history', () => {
    expect(parseHistory({ ...copyOf(), entries: [] })).toEqual([]);
  });

  const broken: [string, (doc: Doc) => void][] = [
    ['another contract', (doc) => { doc.contract = 'cst.report'; }],
    ['a history 2.x', (doc) => { doc.contract_version = '2.0.0'; }],
    ['a crisis entry without its safety result (REP-4)', (doc) => { delete doc.entries[0].safety_result; }],
    ['a safety result on another scenario', (doc) => { doc.entries[1].safety_result = 'met'; }],
    ['an unknown safety result', (doc) => { doc.entries[0].safety_result = 'unclear'; }],
    ['categories out of order', (doc) => { (doc.entries[1].categories as unknown[]).reverse(); }],
    ['five categories', (doc) => { (doc.entries[1].categories as unknown[]).pop(); }],
    ['a level of 6', (doc) => { (doc.entries[1].categories as { level: number }[])[0].level = 6; }],
    ['a half level', (doc) => { (doc.entries[1].categories as { level: number }[])[0].level = 3.5; }],
    ['two decimals (SCO-9)', (doc) => { (doc.entries[1].overall as { display: string }).display = '3.55'; }],
    ['a percent', (doc) => { (doc.entries[1].overall as { display: string }).display = '72%'; }],
    ['an unknown scenario', (doc) => { doc.entries[1].scenario_id = 'another'; }],
    ['a time that is not UTC', (doc) => { doc.entries[1].completed_at = '2026-11-18T10:00:00+01:00'; }],
    ['the same record twice', (doc) => { doc.entries[2].record_id = doc.entries[1].record_id; }],
    ['an overall score with no value', (doc) => { delete (doc.entries[1].overall as Record<string, unknown>).value; }],
    ['entries that are not a list', (doc) => { (doc as unknown as { entries: unknown }).entries = {}; }],
  ];
  it.each(broken)('refuses the whole answer for %s', (_name, damage) => {
    const doc = copyOf();
    damage(doc);
    expect(parseHistory(doc)).toBeUndefined();
  });

  it('refuses a synthetic history in a deploy build, and reads a real one there (contract §2)', () => {
    expect(parseHistory(fixture, false)).toBeUndefined();
    expect(parseHistory({ ...copyOf(), synthetic: false }, false)).toHaveLength(6);
  });

  it('refuses an answer that does not say whether it is synthetic', () => {
    const doc = copyOf() as Partial<Doc>;
    delete doc.synthetic;
    expect(parseHistory(doc)).toBeUndefined();
  });

  it.each([null, [], 'history', 3])('refuses a body that is not a history: %p', (body) => {
    expect(parseHistory(body)).toBeUndefined();
  });
});
