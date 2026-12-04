// react-dom ships without its own types and @types/react-dom isn't installed. This declares the one
// function the web build uses (usePageHide.web.ts), with the signature React documents.
declare module 'react-dom' {
  export function flushSync<R>(callback: () => R): R;
}
