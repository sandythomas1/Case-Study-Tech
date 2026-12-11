// The slice of react-dom/client the web tests use. react-dom ships with the app for web builds,
// but its type package is not installed, and the tests need nothing more than this.
declare module 'react-dom/client' {
  import type { ReactNode } from 'react';

  export interface Root {
    render(children: ReactNode): void;
    unmount(): void;
  }

  export function createRoot(container: Element): Root;
}
