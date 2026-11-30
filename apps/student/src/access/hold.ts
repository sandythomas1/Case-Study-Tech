import { createContext } from 'react';

// The access screen reports here while its delete confirmation is open, so approval arriving
// meanwhile waits to open the student screens until the confirmation closes.
export const AccessHold = createContext<(held: boolean) => void>(() => undefined);
