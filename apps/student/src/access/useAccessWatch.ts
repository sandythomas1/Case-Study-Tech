import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { Session, SessionState } from "../auth/session";

// How often a waiting student's access is re-read: 15 s, doubling to 5 min, for about 30 min.
// After that the student can still press "Check again".
export const accessWatch = {
  firstPollMs: 15_000,
  longestPollMs: 300_000,
  pollForMs: 1_800_000,
  foregroundEveryMs: 30_000,
};

type Checker = Pick<Session, "checkAccess">;

// iOS passes through "inactive" for notification banners and the app switcher; that still counts
// as the foreground, so only a real return from the background re-checks.
const inForeground = (state: string | null | undefined) => state !== "background";

type PollBudget = { elapsed: number; delay: number };
const freshBudget = (): PollBudget => ({ elapsed: 0, delay: accessWatch.firstPollMs });

// Re-reads access while the student waits for approval, and whenever the app returns to the
// foreground. On the web, React Native's AppState follows the page's visibility.
export function useAccessWatch(session: Checker, state: SessionState) {
  const account = state.status === "authenticated" ? state.account : undefined;
  const pending = state.status === "authenticated" && state.access === "pending";
  const [foreground, setForeground] = useState(inForeground(AppState.currentState));
  const wasForeground = useRef(foreground);
  const lastForegroundCheck = useRef(-Infinity);
  // One budget per account and waiting period: leaving and returning to the app resumes it.
  const budget = useRef(freshBudget());

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      const returned = inForeground(next) && !wasForeground.current;
      wasForeground.current = inForeground(next);
      setForeground(wasForeground.current);
      if (!returned || account === undefined) return;
      const now = Date.now();
      if (now - lastForegroundCheck.current < accessWatch.foregroundEveryMs)
        return;
      lastForegroundCheck.current = now;
      void session.checkAccess();
    });
    return () => subscription?.remove();
  }, [session, account]);

  useEffect(() => {
    if (pending) budget.current = freshBudget();
  }, [pending, account]);

  useEffect(() => {
    if (!pending || !foreground || account === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const spent = budget.current;
    const schedule = () => {
      if (stopped || spent.elapsed + spent.delay > accessWatch.pollForMs) return;
      timer = setTimeout(() => {
        spent.elapsed += spent.delay;
        spent.delay = Math.min(spent.delay * 2, accessWatch.longestPollMs);
        // Each check asks the session for a current token, so a long wait never uses an old one.
        session.checkAccess().then(schedule, schedule);
      }, spent.delay);
    };
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [session, pending, foreground, account]);
}
