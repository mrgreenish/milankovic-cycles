import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STALL_MS, TRIES } from "./download";

type Line = {
  url: string;
  /** Delivers this many bytes. */
  send: (bytes: number) => void;
  finish: () => void;
};

let lines: Line[] = [];
let online = true;
let download: typeof import("./download").download;

/** A fetch whose bytes arrive only when a test sends them, and that stops when it is aborted. */
function fakeFetch(url: string, { signal }: { signal: AbortSignal }) {
  return new Promise<Response>((resolve, reject) => {
    let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
    const open = () => {
      if (controller) return;
      const body = new ReadableStream<Uint8Array>({
        start: (own) => {
          controller = own;
        },
      });
      resolve(new Response(body, { headers: { "Content-Type": "image/webp" } }));
    };
    signal.addEventListener("abort", () => {
      if (controller) controller.error(signal.reason);
      else reject(signal.reason);
    });
    lines.push({
      url,
      send: (bytes) => {
        open();
        controller?.enqueue(new Uint8Array(bytes));
      },
      finish: () => {
        open();
        controller?.close();
      },
    });
  });
}

const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

beforeEach(async () => {
  lines = [];
  online = true;
  // The module remembers when bytes last arrived, and each test restarts the clock.
  vi.resetModules();
  ({ download } = await import("./download"));
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("downloads on a poor connection", () => {
  it("lets a slow file take as long as it needs while bytes keep coming", async () => {
    const file = download("/day.webp");
    for (let i = 0; i < 12; i++) {
      await seconds(STALL_MS / 1000 - 5);
      lines[0].send(100);
    }
    lines[0].finish();
    const blob = await file;
    expect(blob.size).toBe(1200);
    expect(blob.type).toBe("image/webp");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not call a file stalled while the others are using the line", async () => {
    const first = download("/detail.webp");
    const second = download("/clouds.webp");
    for (let i = 0; i < 8; i++) {
      await seconds(10);
      lines[0].send(100);
    }
    lines[0].finish();
    lines[1].send(50);
    lines[1].finish();
    expect((await first).size).toBe(800);
    expect((await second).size).toBe(50);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("asks for the same file again once the line has gone silent", async () => {
    const file = download("/night.webp");
    lines[0].send(100);
    await seconds(STALL_MS / 1000 + 3);
    expect(lines.map((line) => line.url)).toEqual(["/night.webp", "/night.webp"]);
    lines[1].send(300);
    lines[1].finish();
    expect((await file).size).toBe(300);
  });

  it("gives up after a few silent tries", async () => {
    const failed = expect(download("/day.webp")).rejects.toThrow("Nothing arrived for 20 s");
    await seconds((STALL_MS / 1000 + 6) * TRIES);
    await failed;
    expect(fetch).toHaveBeenCalledTimes(TRIES);
  });

  it("waits for the connection when the browser is offline", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    online = false;
    const file = download("/day.webp");
    await seconds(600);
    expect(fetch).toHaveBeenCalledTimes(1);
    online = true;
    window.dispatchEvent(new Event("online"));
    await seconds(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    lines[0].send(10);
    lines[0].finish();
    expect((await file).size).toBe(10);
  });

  it("reports a file the server does not have", async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response("", { status: 404 }));
    const failed = expect(download("/gone.webp")).rejects.toThrow("Status 404");
    await seconds(10);
    await failed;
    expect(fetch).toHaveBeenCalledTimes(TRIES);
  });
});
