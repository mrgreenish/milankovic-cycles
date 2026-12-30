/** No new bytes for this long means the connection is gone. A slow one keeps delivering. */
export const STALL_MS = 20_000;
export const TRIES = 3;
const PAUSE_MS = 1500;

/**
 * When any download last moved. On a slow line the files take turns, so a file
 * still waiting for its first byte has only stalled if the others have too.
 */
let lastBytes = 0;

async function attempt(url: string): Promise<Blob> {
  const controller = new AbortController();
  const started = performance.now();
  const watch = setInterval(() => {
    if (performance.now() - Math.max(started, lastBytes) >= STALL_MS)
      controller.abort(new Error(`Nothing arrived for ${STALL_MS / 1000} s: ${url}`));
  }, 1000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Status ${response.status}: ${url}`);
    lastBytes = performance.now();
    if (!response.body) return await response.blob();
    const reader = response.body.getReader();
    const parts: BlobPart[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      lastBytes = performance.now();
      if (done) break;
      parts.push(value);
    }
    return new Blob(parts, { type: response.headers.get("Content-Type") ?? "" });
  } finally {
    clearInterval(watch);
  }
}

/** Waits a moment and, when the browser knows it is offline, for the connection to return. */
async function pause(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  if (!navigator.onLine)
    await new Promise((resolve) =>
      window.addEventListener("online", resolve, { once: true }),
    );
}

/**
 * Fetches a file, however slowly it comes in. Only silence counts as a failure,
 * and the same file is then asked for again before the caller hears about it.
 */
export async function download(url: string): Promise<Blob> {
  for (let tries = 1; ; tries++) {
    try {
      return await attempt(url);
    } catch (error) {
      if (tries === TRIES) throw error;
      await pause(PAUSE_MS * tries);
    }
  }
}
