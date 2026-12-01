import { AudioContext } from 'react-native-audio-api';
import { createContextPlayer, type AudioContextLike } from './contextPlayer';
import type { PcmPlayer } from './types';

// The native player: react-native-audio-api's AudioContext (D-4), output only (T3).
export function createPcmPlayer(now: () => number = () => performance.now()): PcmPlayer {
  const context: AudioContextLike = new AudioContext() as unknown as AudioContextLike;
  return createContextPlayer(context, now);
}
