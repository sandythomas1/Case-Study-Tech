"""Records one live O7 web bench run (#20) and cuts it into one video per provider.

Google refuses sign-in in a browser that automation launched ("This browser or
app may not be secure"). So this starts an ordinary Chrome with its own profile
and a local debugging port, and attaches nothing while the owner signs in. Once
the Google sign-in popup has closed, it attaches over CDP, waits for the bench
screen, presses Start and records:

- the page through a CDP screencast (the bench tab only: never the popup), and
- the reply audio, tapped from the page's Web Audio output (no microphone).

Web credentials live only in memory (tokenStore.web.ts), so sign-in has to
happen in the same tab that records. Outputs, to OUT_DIR:

- 020-o7-web-<provider>.mp4: that provider's block, with the reply audio.
- 020-o7-web-full.mp4: the whole run from the bench screen on.
- 020-o7-web-results.json: the harness JSON (numbers and codes only).

RAW_DIR holds the frames and audio. The caller deletes it and PROFILE_DIR after.

    uv run --no-project --python 3.12 --with playwright==1.58.0 \
        python specs/020-speech-bakeoff/o7-web-recording.py URL PROFILE_DIR RAW_DIR OUT_DIR
"""

import base64
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PORT = 9333
SIGN_IN_TIMEOUT_S = 20 * 60
BENCH_TIMEOUT_MS = 20 * 60 * 1000
RUN_TIMEOUT_S = 45 * 60
POLL_S = 0.25
TAIL_S = 4.0
FPS = 25

# Copies everything the page sends to the speakers into a MediaRecorder. It hooks
# AudioNode.connect before Start creates the AudioContext; the bench code is unchanged.
AUDIO_TAP = """
() => {
  if (window.__cstTap) return;
  const tap = { chunks: [], startedAt: null, recorder: null };
  window.__cstTap = tap;
  const connect = AudioNode.prototype.connect;
  const taps = new WeakMap();
  AudioNode.prototype.connect = function (destination, ...rest) {
    const result = connect.call(this, destination, ...rest);
    if (destination instanceof AudioDestinationNode) {
      let stream = taps.get(this.context);
      if (!stream) {
        stream = this.context.createMediaStreamDestination();
        taps.set(this.context, stream);
        const recorder = new MediaRecorder(stream.stream, { mimeType: 'audio/webm;codecs=opus' });
        recorder.ondataavailable = (e) => { if (e.data.size) tap.chunks.push(e.data); };
        recorder.start(1000);
        tap.recorder = recorder;
        tap.startedAt = Date.now();
      }
      connect.call(this, stream);
    }
    return result;
  };
}
"""

READ_AUDIO = """
async () => {
  const tap = window.__cstTap;
  if (!tap || !tap.recorder) return null;
  if (tap.recorder.state !== 'inactive') {
    await new Promise((resolve) => { tap.recorder.onstop = resolve; tap.recorder.stop(); });
  }
  const bytes = new Uint8Array(await new Blob(tap.chunks).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { startedAt: tap.startedAt, data: btoa(binary) };
}
"""


def run(args: list[str]) -> str:
    return subprocess.run(args, check=True, capture_output=True, text=True).stdout


def targets() -> list[dict[str, str]]:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/list", timeout=2) as response:
            return json.loads(response.read())
    except OSError:
        return []


def wait_for_sign_in() -> None:
    """Waits, without attaching, until a Google sign-in popup has opened and closed."""
    deadline = time.time() + SIGN_IN_TIMEOUT_S
    seen_popup = False
    while time.time() < deadline:
        popup_open = any("accounts.google.com" in t.get("url", "") for t in targets() if t.get("type") == "page")
        if popup_open:
            seen_popup = True
        elif seen_popup:
            time.sleep(2)
            return
        time.sleep(1)
    raise SystemExit("No sign-in within the time limit.")


def provider_segments(events: list[tuple[float, str]], start: float, end: float) -> list[tuple[str, float, float]]:
    """Splits the run at each provider change. Each segment runs until the next one starts."""
    segments: list[tuple[str, float, float]] = []
    for at, provider in events:
        if segments and segments[-1][0] == provider:
            continue
        if segments:
            name, begin, _ = segments[-1]
            segments[-1] = (name, begin, at)
        segments.append((provider, start if not segments else at, end))
    return segments


class Screencast:
    """Screenshots of the bench tab, taken from the poll loop, each with its wall-clock time.

    Polling, not CDP Page.startScreencast: a sync-API event handler can't send the frame
    ack, so the screencast stalled after a few frames (2026-12-06).
    """

    def __init__(self, page: Page, folder: Path) -> None:
        self.page = page
        self.folder = folder
        self.frames: list[tuple[float, Path]] = []
        self.capture()

    def capture(self) -> None:
        path = self.folder / f"f{len(self.frames):06d}.jpg"
        at = time.time()
        self.page.screenshot(path=str(path), type="jpeg", quality=85)
        self.frames.append((at, path))

    def stop(self) -> None:
        self.capture()

    def write_video(self, out: Path, end: float) -> float:
        """Encodes the frames, each held until the next, and returns the first frame's time."""
        listing = self.folder / "frames.txt"
        lines = []
        for i, (at, path) in enumerate(self.frames):
            until = self.frames[i + 1][0] if i + 1 < len(self.frames) else end
            lines += [f"file '{path.as_posix()}'", f"duration {max(until - at, 0.001):.4f}"]
        lines.append(f"file '{self.frames[-1][1].as_posix()}'")
        listing.write_text("\n".join(lines) + "\n", encoding="utf-8")
        run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", str(listing),
             "-vf", f"fps={FPS},scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p",
             "-crf", "20", str(out)])
        return self.frames[0][0]


def cut(video: Path, audio: Path | None, audio_offset_s: float, begin_s: float, end_s: float, out: Path) -> None:
    args = ["ffmpeg", "-y", "-v", "error", "-i", str(video)]
    if audio is not None:
        args += ["-itsoffset", f"{audio_offset_s:.3f}", "-i", str(audio)]
    args += ["-ss", f"{max(0.0, begin_s):.3f}", "-to", f"{end_s:.3f}", "-map", "0:v"]
    if audio is not None:
        args += ["-map", "1:a", "-c:a", "aac", "-b:a", "128k"]
    args += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", str(out)]
    run(args)


def main(url: str, profile: Path, raw: Path, out: Path) -> int:
    frames = raw / "frames"
    frames.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    chrome: subprocess.Popen[bytes] | None = None
    if targets():
        # A bench Chrome from an earlier attempt is still open and signed in: reuse it.
        print("Attaching to the open bench Chrome. Press Try again there if it shows an error.", flush=True)
    else:
        chrome = subprocess.Popen([CHROME, f"--remote-debugging-port={PORT}", f"--user-data-dir={profile}",
                                   "--no-first-run", "--no-default-browser-check", "--window-size=1280,900",
                                   "--autoplay-policy=no-user-gesture-required", url])
        print("Sign in with Google in the new Chrome window. Nothing is attached until the popup closes.", flush=True)
        wait_for_sign_in()
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}")
        page = next(pg for ctx in browser.contexts for pg in ctx.pages if "speech-bench" in pg.url)
        page.get_by_test_id("cst-speech-bench").wait_for(timeout=BENCH_TIMEOUT_MS)
        page.evaluate(AUDIO_TAP)
        cast = Screencast(page, frames)
        bench_at = time.time()
        time.sleep(1.5)
        page.get_by_role("button", name="Start bench").click()
        print("Bench started.", flush=True)

        events: list[tuple[float, str]] = []
        last = ""
        finished = ""
        deadline = time.time() + RUN_TIMEOUT_S
        while time.time() < deadline:
            if page.get_by_test_id("bench-results").count():
                finished = "done"
                break
            if page.get_by_text("Bench stopped:").count():
                finished = page.get_by_text("Bench stopped:").inner_text()
                break
            cast.capture()
            # The bench's own progress line, not the access banner's live region above it.
            line = page.get_by_test_id("cst-speech-bench").locator("[aria-live=polite]").first
            text = line.inner_text() if line.count() else ""
            if text and text != last:
                last = text
                print(f"  {text}", flush=True)
                provider = text.split(":", 1)[0]
                if provider in {"google", "deepgram"}:
                    events.append((time.time(), provider))
            time.sleep(POLL_S)
        tail_until = time.time() + TAIL_S
        while time.time() < tail_until:
            cast.capture()
            time.sleep(POLL_S)
        end_at = time.time()
        print(f"Run ended: {finished or 'timed out'}", flush=True)
        results = page.get_by_test_id("bench-results").inner_text() if finished == "done" else None
        audio = page.evaluate(READ_AUDIO)
        cast.stop()
        browser.close()
    if chrome is not None:
        chrome.terminate()

    video = raw / "screencast.mp4"
    video_start = cast.write_video(video, end_at)
    audio_file: Path | None = None
    offset = 0.0
    if audio and audio["data"]:
        audio_file = raw / "reply-audio.webm"
        audio_file.write_bytes(base64.b64decode(audio["data"]))
        offset = audio["startedAt"] / 1000 - video_start

    if results:
        (out / "020-o7-web-results.json").write_text(json.dumps(json.loads(results), indent=2) + "\n", encoding="utf-8")
    cut(video, audio_file, offset, bench_at - video_start, end_at - video_start, out / "020-o7-web-full.mp4")
    for provider, begin, end in provider_segments(events, bench_at, end_at):
        cut(video, audio_file, offset, begin - video_start, end - video_start, out / f"020-o7-web-{provider}.mp4")
        print(f"Wrote 020-o7-web-{provider}.mp4 ({end - begin:.0f} s)", flush=True)
    return 0 if finished == "done" else 1


if __name__ == "__main__":
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])))
