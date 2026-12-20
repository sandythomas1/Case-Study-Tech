import { useEffect, useRef, useState } from "react";
import { accessCopy } from "../access/copy";
import { Button } from "../components/Button";
import type { GoogleButtonProps } from "./googleButtonProps";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { newSignInNonce, type SignInNonce } from "./signInNonce";
type GoogleId = {
  initialize(options: {
    client_id: string;
    nonce: string;
    callback(response: { credential: string }): void;
  }): void;
  renderButton(
    element: HTMLElement,
    options: Record<string, string | number>,
  ): void;
  disableAutoSelect(): void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}
// Google draws its button between 200 and 400 px wide; it fills the card up to that.
const googleWidth = { min: 200, max: 400 } as const;
export function googleButtonWidth(available: number) {
  if (!Number.isFinite(available) || available <= 0) return googleWidth.max;
  return Math.round(Math.min(googleWidth.max, Math.max(googleWidth.min, available)));
}
// The width rule every button in this slot shares: the card's width, kept to the range Google
// draws. The app's own buttons sit in a flex column box, so their stretch fills it.
const buttonBox = { width: "100%", minWidth: googleWidth.min, maxWidth: googleWidth.max } as const;
const columnBox = { ...buttonBox, display: "flex", flexDirection: "column" } as const;
const ignorePress = () => undefined;
const scriptSelector = "script[data-cst-google]";
// The page's one Google script, added when missing. A script that failed to load stays marked as
// failed, and is replaced only when the student asks to try again.
function googleScript(replaceFailed: boolean) {
  let script = document.querySelector<HTMLScriptElement>(scriptSelector);
  if (script?.dataset.cstFailed && replaceFailed) {
    script.remove();
    script = null;
  }
  if (!script) {
    script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.dataset.cstGoogle = "true";
    document.head.append(script);
  }
  return script;
}
// Google's own rendered button (its outline theme is the neutral style), because only it returns
// the ID token the accounts service checks. While the sign-in finishes, the app's neutral button
// takes its place to show "Signing in…". If Google's script doesn't load, Try again loads it anew.
// Google's button stays mounted, hidden, while either shows.
export function GoogleButton({ onCredential, onError, onRetry, busy }: GoogleButtonProps) {
  const frame = useRef<HTMLDivElement>(null);
  const element = useRef<HTMLDivElement>(null);
  const configured = !!process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!configured) {
      onError("unavailable");
      return;
    }
    let active = true;
    const script = googleScript(attempt > 0);
    const ready = () => active && element.current !== null && window.google !== undefined;
    const initialize = async () => {
      if (!ready()) return;
      let nonce: SignInNonce;
      try {
        nonce = await newSignInNonce();
      } catch {
        // This browser can't make one, and the service refuses a web sign-in without it.
        if (active) onError("unavailable");
        return;
      }
      if (!ready() || !element.current || !window.google) return;
      let used = false;
      window.google.accounts.id.initialize({
        client_id: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID!,
        nonce: nonce.hashed,
        callback: (response) => {
          if (!active || used) return;
          used = true;
          onCredential(response.credential, nonce.raw);
          // One credential per nonce: the next attempt is set up with a new one.
          setAttempt((count) => count + 1);
        },
      });
      window.google.accounts.id.renderButton(element.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "signin_with",
        shape: "pill",
        logo_alignment: "center",
        width: googleButtonWidth(frame.current?.clientWidth ?? 0),
      });
    };
    const unreachable = () => {
      script.dataset.cstFailed = "true";
      if (!active) return;
      setFailed(true);
      onError("unreachable");
    };
    const onLoad = () => void initialize();
    script.addEventListener("load", onLoad);
    script.addEventListener("error", unreachable);
    if (script.dataset.cstFailed) unreachable();
    else void initialize();
    return () => {
      active = false;
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", unreachable);
    };
  }, [attempt, configured, onCredential, onError]);
  const retry = () => {
    setFailed(false);
    onRetry();
    setAttempt((count) => count + 1);
  };
  // The card says why in its message slot; there is nothing to press.
  if (!configured) return null;
  return (
    <div
      ref={frame}
      style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%" }}
    >
      <div
        ref={element}
        data-google-button=""
        style={{ ...buttonBox, display: busy || failed ? "none" : "flex", justifyContent: "center" }}
      />
      {busy ? (
        <div style={columnBox}>
          <GoogleSignInButton busy announce={false} onPress={ignorePress} />
        </div>
      ) : failed ? (
        <div style={columnBox}>
          <Button tone="secondary" label={accessCopy.error.action} fill onPress={retry} />
        </div>
      ) : null}
    </div>
  );
}
export async function signOutGoogle() {
  window.google?.accounts.id.disableAutoSelect();
}
