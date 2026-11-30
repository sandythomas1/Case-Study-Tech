import { createContext } from 'react';

// Answers once whether the screen now opening should move focus to its heading, because the
// student just arrived from another screen (for example, the access screen after approval).
export const ArrivalFocus = createContext<() => boolean>(() => false);
