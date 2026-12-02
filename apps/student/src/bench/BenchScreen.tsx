import { getNetworkStateAsync } from 'expo-network';
import { useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { session } from '../auth/runtime';
import { createBenchApi } from './benchApi';
import { createPcmPlayer } from './pcmPlayer';
import { runBench, type BenchReport, type Progress } from './runner';
import type { BenchApi, BenchClient, PcmPlayer } from './types';

// The speech bake-off dev screen (#20). Mounted only in a build made with EXPO_PUBLIC_SPEECH_BENCH=1
// (T12). It plays the server's synthetic clips' replies; it never records (T3). Results show on screen
// as numbers and codes for the tester to copy; nothing is logged, stored or sent anywhere (L3).

export const BENCH_MARKER = 'cst-speech-bench';

export type BenchDeps = Readonly<{
  client: BenchClient;
  createApi: () => BenchApi;
  createPlayer: () => PcmPlayer;
  networkType: () => Promise<string>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}>;

const defaultDeps: BenchDeps = {
  client: Platform.OS === 'web' ? 'web' : 'device',
  createApi: () => createBenchApi(session),
  createPlayer: () => createPcmPlayer(),
  // The connection type only, never the address (see the ESLint rule on getIpAddressAsync).
  networkType: async () => String((await getNetworkStateAsync()).type ?? 'unknown').toLowerCase(),
  now: () => performance.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

type View_ =
  | { kind: 'idle' }
  | { kind: 'running'; progress?: Progress }
  | { kind: 'done'; network: string; report: BenchReport }
  | { kind: 'failed'; code: string };

const cell = (value: number | null) => (value === null ? '–' : String(value));

export function BenchScreen({ deps = defaultDeps }: { deps?: BenchDeps }) {
  const [view, setView] = useState<View_>({ kind: 'idle' });
  const cancelled = useRef(false);

  const start = () => {
    cancelled.current = false;
    let player: PcmPlayer;
    try {
      // Made and resumed inside the press: the web only lets audio start after a user gesture.
      player = deps.createPlayer();
    } catch {
      setView({ kind: 'failed', code: 'no_audio_output' });
      return;
    }
    const resumed = player.resume();
    setView({ kind: 'running' });
    void (async () => {
      try {
        await resumed;
        const network = await deps.networkType().catch(() => 'unknown');
        const report = await runBench({
          client: deps.client,
          api: deps.createApi(),
          player,
          now: deps.now,
          sleep: deps.sleep,
          isCancelled: () => cancelled.current,
          onProgress: (progress) => setView({ kind: 'running', progress }),
        });
        setView({ kind: 'done', network, report });
      } catch {
        setView({ kind: 'failed', code: 'bench_error' });
      } finally {
        await player.close().catch(() => undefined);
      }
    })();
  };

  return (
    <ScrollView testID={BENCH_MARKER} contentContainerStyle={styles.page}>
      <Text accessibilityRole="header" style={styles.heading}>Speech bench</Text>
      <Text>Plays synthetic clips only. Nothing is recorded or saved.</Text>
      {view.kind === 'running' ? (
        <>
          <Text accessibilityLiveRegion="polite">
            {view.progress
              ? `${view.progress.provider}: ${view.progress.phase}, ${view.progress.timed} of ${view.progress.target} timed, ${view.progress.failures} failed`
              : 'Starting'}
          </Text>
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => (cancelled.current = true)}>
            <Text>Cancel</Text>
          </Pressable>
        </>
      ) : (
        <Pressable accessibilityRole="button" style={styles.button} onPress={start}>
          <Text>Start bench</Text>
        </Pressable>
      )}
      {view.kind === 'failed' ? <Text>Bench stopped: {view.code}</Text> : null}
      {view.kind === 'done' ? (
        <View>
          <Text>Outcome: {view.report.outcome}</Text>
          {view.report.providers.map((p) => (
            <Text key={p.provider}>
              {`${p.provider}: n ${p.n}, p50 ${cell(p.latency.p50)} ms, p95 ${cell(p.latency.p95)} ms, WER ${cell(p.wer)}, failed ${p.failureCount}`}
            </Text>
          ))}
          <Text selectable testID="bench-results">
            {JSON.stringify({ network: view.network, ...view.report })}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 24, gap: 12 },
  heading: { fontSize: 22, fontWeight: '600' },
  button: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 8, alignSelf: 'flex-start' },
});
