import type { Platform } from 'react-native';
import type { LibraryScenario } from './scenarios';

// Every word the library screen adds around the scenarios (ui.md). The card words themselves come
// from the session service; nothing here is ever built from a server field other than those.
export const libraryCopy = {
  eyebrow: 'Scenario library',
  loading: 'Loading scenarios…',
  error: {
    title: "We couldn't load the scenarios.",
    body: 'Please try again. If it keeps happening, check your internet connection.',
    action: 'Try again',
    busy: 'Loading scenarios…',
  },
  empty: {
    title: 'No scenarios are available right now.',
    body: 'Check back later.',
    action: 'Check again',
    busy: 'Checking…',
  },
  viewScenario: 'View scenario',
} as const;

// Fig. 3 words the heading differently on iOS.
export const libraryTitle = (os: typeof Platform.OS) =>
  os === 'ios' ? 'Choose a practice' : 'What would you like to practice?';

const counted: Partial<Record<number, { intro: string; ready: string }>> = {
  1: { intro: 'One guided scenario', ready: 'One scenario is ready.' },
  2: { intro: 'Two guided scenarios', ready: 'Two scenarios are ready.' },
  3: { intro: 'Three guided scenarios', ready: 'Three scenarios are ready.' },
};

const notEditable = 'designed for rehearsal. Scenarios cannot be created or edited.';

// States the number of scenarios only when the screen shows exactly that many cards.
export function libraryIntro(shown?: number) {
  const words = shown === undefined ? undefined : counted[shown];
  return `${words?.intro ?? 'Guided scenarios'}, ${notEditable}`;
}

// Read out once the cards appear, so a student who heard "Loading" knows it finished.
export const readyAnnouncement = (shown: number): string | undefined => counted[shown]?.ready;

// The card action's accessible name. It starts with the visible label (WCAG 2.5.3). The crisis card
// repeats its badge, so a student moving by heading or by button still hears the warning first;
// the middle dot is spoken as a comma.
export function viewScenarioName({ clientName, title, crisis, summary }: Pick<LibraryScenario, 'clientName' | 'title' | 'crisis' | 'summary'>) {
  const name = `${libraryCopy.viewScenario}: ${clientName}, ${title}`;
  return crisis ? `${name}. ${summary.split(' · ').join(', ')}.` : name;
}
