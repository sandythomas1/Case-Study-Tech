import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { CategoryRow } from '../../src/components/report/CategoryRow';
import { ReportStatePanel } from '../../src/components/report/ReportStatePanel';
import { ScoreHero } from '../../src/components/report/ScoreHero';
import { ScoreRing } from '../../src/components/report/ScoreRing';
import { ringGeometry } from '../../src/components/report/scoreRingGeometry';
import { palette } from '../../src/theme/palette';
import { spyOnAccessibility } from '../support/auth';
import { fixtures, primaryOverall } from './fixtures';

const hiddenToo = { includeHiddenElements: true } as const;
const scored = fixtures.scoredStandard;
const scale = scored.scale!;
const overall = primaryOverall(scored);

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ScoreRing', () => {
  it('shows the supplied display text exactly, with no percent sign', async () => {
    await render(<ScoreRing value={overall.value} max={scale.max} display={overall.display} />);
    expect(screen.getByText('3.6', hiddenToo)).toBeDefined();
    expect(screen.queryByText(/%/, hiddenToo)).toBeNull();
    expect(screen.queryByText('3.55', hiddenToo)).toBeNull();
  });

  it('never rounds: an unusual display string is shown as given', async () => {
    await render(<ScoreRing value={2.05} max={5} display="2.1" />);
    expect(screen.getByText('2.1', hiddenToo)).toBeDefined();
  });

  it('draws the arc from the shared geometry, so it is centred and proportional', async () => {
    await render(<ScoreRing value={overall.value} max={scale.max} display={overall.display} size={120} strokeWidth={10} />);
    const expected = ringGeometry({ value: overall.value, max: scale.max, size: 120, strokeWidth: 10 });
    expect(screen.getByTestId('score-ring-arc', hiddenToo).props.d).toBe(expected.arcPath);
    expect(screen.getByTestId('score-ring-track', hiddenToo).props).toMatchObject({ cx: 60, cy: 60, r: 55 });
  });

  it('draws a whole ring at the maximum and no arc at zero', async () => {
    const { rerender } = await render(<ScoreRing value={5} max={5} display="5.0" />);
    expect(screen.getByTestId('score-ring-arc', hiddenToo).props.d).toBeUndefined();
    await rerender(<ScoreRing value={0} max={5} display="0" />);
    expect(screen.queryByTestId('score-ring-arc', hiddenToo)).toBeNull();
  });

  it('can read as a score on the scale, "of 5", never a percentage (RISK-05)', async () => {
    await render(<ScoreRing value={3.55} max={5} display="3.6" caption="of 5" />);
    expect(screen.getByText('3.6', hiddenToo)).toBeDefined();
    expect(screen.getByText('of 5', hiddenToo)).toBeDefined();
    expect(screen.queryByText(/%/, hiddenToo)).toBeNull();
    expect(screen.queryByRole('image')).toBeNull();
  });

  it('is decorative by default and one named image when labelled', async () => {
    const { rerender } = await render(<ScoreRing value={3.55} max={5} display="3.6" />);
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.queryByText('3.6')).toBeNull();
    await rerender(<ScoreRing value={3.55} max={5} display="3.6" label="3.6 out of 5" />);
    expect(screen.getAllByRole('image')).toHaveLength(1);
    expect(screen.getByRole('image', { name: '3.6 out of 5' })).toBeVisible();
  });
});

describe('ScoreHero', () => {
  it('shows the label, the display value over the scale maximum, and a decorative ring', async () => {
    await render(<ScoreHero label="Overall" overall={overall} scale={scale} />);
    expect(screen.getByText('Overall')).toBeVisible();
    expect(screen.getByText('Overall')).toHaveStyle({ textTransform: 'uppercase', color: palette.teal });
    expect(screen.queryByTestId('icon-check', hiddenToo)).toBeNull();
    expect(screen.getByText('3.6')).toBeVisible();
    expect(screen.getByText('/5')).toBeVisible();
    expect(screen.queryByText(/%/, hiddenToo)).toBeNull();
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.getByTestId('score-ring', hiddenToo)).toBeDefined();
  });

  it('accepts only a primary overall, so a secondary overall never leads the report (SCO-5)', () => {
    const secondary = fixtures.safetyNotDemonstrated.overall!;
    expect(secondary.role).toBe('secondary');
    expect(() => primaryOverall(fixtures.safetyNotDemonstrated)).toThrow('expected a primary overall, got secondary');
    // @ts-expect-error A secondary overall must not compile as the score hero's overall.
    const element = <ScoreHero label="Overall" overall={secondary} scale={scale} />;
    // @ts-expect-error Nor may a literal secondary role.
    const literal = <ScoreHero label="Overall" overall={{ value: 3, display: '3.0', role: 'secondary' }} scale={scale} />;
    expect([element, literal]).toHaveLength(2);
  });

  it('can make its label the section heading, and pass a caption to the ring', async () => {
    await render(<ScoreHero label="Overall" labelIsHeading overall={overall} scale={scale} ringCaption="of 5" />);
    expect(screen.getByRole('heading', { name: 'Overall' })).toBeVisible();
    expect(screen.getByText('of 5', hiddenToo)).toBeDefined();
  });

  it('keeps the label a plain eyebrow by default', async () => {
    await render(<ScoreHero label="Overall" overall={overall} scale={scale} />);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('follows the supplied scale maximum rather than assuming five', async () => {
    await render(<ScoreHero label="Overall" overall={{ value: 3, display: '3.0', role: 'primary' }} scale={{ max: 4 }} />);
    expect(screen.getByText('/4')).toBeVisible();
  });

  it('shows an optional summary and lets the screen say how the score is read aloud', async () => {
    await render(<ScoreHero label="Overall" overall={overall} scale={scale} summary="Supplied summary." spokenScore="3.6 out of 5" />);
    expect(screen.getByText('Supplied summary.')).toBeVisible();
    expect(screen.getByLabelText('3.6 out of 5')).toHaveTextContent('3.6/5');
  });

  it('shows only the supplied sentence when there is no overall (D-35)', async () => {
    expect(fixtures.insufficientEvidence.overall).toBeUndefined();
    await render(<ScoreHero unavailableMessage="Supplied sentence about why there is no score." />);
    expect(screen.getByText('Supplied sentence about why there is no score.')).toBeVisible();
    expect(screen.queryByText(/\d/, hiddenToo)).toBeNull();
    expect(screen.queryByTestId('score-ring', hiddenToo)).toBeNull();
  });
});

describe('CategoryRow', () => {
  const categories = scored.categories!;

  it.each(categories.map((category, index) => [category.name, index] as const))(
    'shows %s with its weight, level over the maximum and level label',
    async (_name, index) => {
      const category = categories[index];
      if (category.outcome !== 'rated') throw new Error('scored-standard has only rated categories');
      await render(<CategoryRow letter="A" category={category} scale={scale} unratedLabel="Not rated" />);
      expect(screen.getByText(category.name)).toBeVisible();
      expect(screen.getByText(`${category.weight_percent}%`)).toBeVisible();
      expect(screen.getByText(`${category.level} / 5`)).toBeVisible();
      expect(screen.getByText(category.label)).toBeVisible();
    },
  );

  it('shows the unrated wording, never a level or the reason code, for an abstained category', async () => {
    const abstained = fixtures.insufficientEvidence.categories!.find((category) => category.outcome === 'abstained')!;
    await render(
      <CategoryRow letter="C" category={abstained} scale={scale} unratedLabel="Not rated" reasonText="Supplied reason." />,
    );
    expect(screen.getByText(abstained.name)).toBeVisible();
    expect(screen.getByText('Not rated')).toBeVisible();
    expect(screen.getByText('Supplied reason.')).toBeVisible();
    expect(screen.queryByText(/\/ 5/)).toBeNull();
    expect(screen.queryByText(/too_few|no_opportunity|uncertain|unresolved/)).toBeNull();
  });

  it('can hide the level and level label where the contract shows no levels (D-2)', async () => {
    const category = scored.categories![0];
    if (category.outcome !== 'rated') throw new Error('scored-standard has only rated categories');
    await render(<CategoryRow letter="A" category={category} scale={scale} unratedLabel="Not rated" showLevel={false} />);
    expect(screen.getByText(category.name)).toBeVisible();
    expect(screen.getByText(`${category.weight_percent}%`)).toBeVisible();
    expect(screen.queryByText(`${category.level} / 5`)).toBeNull();
    expect(screen.queryByText(category.label)).toBeNull();
    expect(screen.queryByText('Not rated')).toBeNull();
  });

  it('words the weight and reads the row as one element when the screen supplies them', async () => {
    const category = scored.categories![0];
    if (category.outcome !== 'rated') throw new Error('scored-standard has only rated categories');
    const spoken = 'Empathic engagement, 20% weight, level 4 of 5, Consistent';
    await render(
      <CategoryRow letter="A" category={category} scale={scale} unratedLabel="Not rated" weightText="20% weight" spokenLabel={spoken} />,
    );
    expect(screen.getByText('20% weight')).toBeVisible();
    expect(screen.queryByText('20%')).toBeNull();
    expect(screen.getByLabelText(spoken)).toBeVisible();
  });

  it('shows the level by default', async () => {
    const category = scored.categories![0];
    if (category.outcome !== 'rated') throw new Error('scored-standard has only rated categories');
    await render(<CategoryRow letter="A" category={category} scale={scale} unratedLabel="Not rated" />);
    expect(screen.getByText(`${category.level} / 5`)).toBeVisible();
  });

  it('is a row of a divided list, with a rule under it and no card of its own (*-20)', async () => {
    await render(<CategoryRow letter="A" category={scored.categories![0]} scale={scale} unratedLabel="Not rated" />);
    const row = screen.getByTestId('category-empathic_engagement');
    expect(row).toHaveStyle({ borderBottomWidth: 1, borderBottomColor: palette.border });
    expect(row).not.toHaveStyle({ borderRadius: 16 });
  });

  it('hides the decorative letter badge', async () => {
    const category = scored.categories![0];
    await render(<CategoryRow letter="A" category={category} scale={scale} unratedLabel="Not rated" />);
    expect(screen.queryByText('A')).toBeNull();
    expect(screen.getByText('A', hiddenToo)).toBeDefined();
  });
});

describe('ReportStatePanel', () => {
  it('announces loading politely, once', async () => {
    const { announce } = spyOnAccessibility();
    await render(<ReportStatePanel state="loading" message="Supplied loading message." />);
    expect(screen.getByRole('status')).toHaveTextContent('Supplied loading message.');
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Supplied loading message.');
  });

  it('reads a failure out at once and shows the screen’s actions', async () => {
    expect(fixtures.failedGrading.failure).toEqual({ reason: 'grading', conversation_available: true });
    await render(
      <ReportStatePanel state="failure" title="Supplied title." message="Supplied sentence." actions={<Text>Supplied action</Text>} />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Supplied title. Supplied sentence.');
    expect(screen.getByText('Supplied action')).toBeVisible();
  });

  it('shows an unavailable report as polite information', async () => {
    spyOnAccessibility();
    await render(<ReportStatePanel state="unavailable" title="Supplied title." />);
    expect(screen.getByRole('status')).toHaveTextContent('Supplied title.');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
