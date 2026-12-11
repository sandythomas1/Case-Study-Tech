import { createContextPlayer, type AudioContextLike } from './contextPlayer';
import type { PcmPlayer } from './types';

type AudioContextConstructor = new (options: { latencyHint: 'interactive' }) => AudioContextLike;

// The web player: the browser's AudioContext, output only (T3). Create it inside the Start press,
// where the browser allows audio to begin.
export function createPcmPlayer(now: () => number = () => performance.now()): PcmPlayer {
  const Context = (globalThis as { AudioContext?: AudioContextConstructor }).AudioContext;
  if (!Context) throw new Error('This browser has no Web Audio.');
  return createContextPlayer(new Context({ latencyHint: 'interactive' }), now);
}
