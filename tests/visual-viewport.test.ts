import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildWebAppClient } from "@pablozaiden/webapp/build";
import { getLayoutViewportHeight, isVisualViewportReduced } from "../src/web/visual-viewport";

function resolveWebViewBackend(): { type: "chrome"; path: string; url: false; argv: string[] } | undefined {
  if (process.platform !== "linux") return undefined;
  const path = Bun.which("chromium") ?? Bun.which("google-chrome") ?? Bun.which("chromium-browser");
  if (!path) throw new Error("Unable to locate Chromium or Google Chrome for Bun.WebView.");
  return { type: "chrome", path, url: false, argv: ["--no-sandbox", "--disable-dev-shm-usage"] };
}

describe("getLayoutViewportHeight", () => {
  test("prefers documentElement.clientHeight when window.innerHeight transiently shrinks to visualViewport.height", () => {
    const height = getLayoutViewportHeight(
      { innerHeight: 546 },
      { documentElement: { clientHeight: 874 } },
    );
    expect(height).toBe(874);
    expect(isVisualViewportReduced({ height: 546, offsetTop: 328 }, height, 1)).toBe(true);
  });

  test("falls back to window.innerHeight when clientHeight is unavailable or zero", () => {
    expect(getLayoutViewportHeight({ innerHeight: 844 }, { documentElement: { clientHeight: 0 } })).toBe(844);
    expect(getLayoutViewportHeight({ innerHeight: 714 }, { documentElement: { clientHeight: 714 } })).toBe(714);
    expect(getLayoutViewportHeight(undefined, undefined)).toBe(0);
  });
});

test("mobile shell keeps a focused bottom composer visible and interactive during iOS WebKit innerHeight shrinkage", async () => {
  const directory = resolve(".cache/tests", `visual-viewport-${crypto.randomUUID()}`);
  const fixture = join(directory, "input");
  const output = join(directory, "public");
  let server: ReturnType<typeof Bun.serve> | undefined;
  let webview: Bun.WebView | undefined;
  try {
    await Bun.write(join(fixture, "main.tsx"), `
import { useState } from "react";
import "@pablozaiden/webapp/web/styles.css";
import { Page, WebAppRoot, renderWebApp, type WebAppRoute } from "@pablozaiden/webapp/web";

declare global {
  interface Window {
    __fullHeight: number;
    __emitViewportState: (state: { innerHeight: number; viewportHeight: number; offsetTop: number; event: "resize" | "scroll" }) => void;
  }
}

const fullHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
window.__fullHeight = fullHeight;
let simulatedInnerHeight = fullHeight;
let simulatedViewportHeight = fullHeight;
let simulatedOffsetTop = 0;
const listeners = { resize: new Set<() => void>(), scroll: new Set<() => void>() };

Object.defineProperty(window, "innerHeight", {
  configurable: true,
  get: () => simulatedInnerHeight,
});

Object.defineProperty(document.documentElement, "clientHeight", {
  configurable: true,
  get: () => fullHeight,
});

Object.defineProperty(window, "visualViewport", {
  configurable: true,
  value: {
    get height() { return simulatedViewportHeight; },
    get offsetTop() { return simulatedOffsetTop; },
    get scale() { return 1; },
    addEventListener(type: "resize" | "scroll", listener: () => void) {
      listeners[type]?.add(listener);
    },
    removeEventListener(type: "resize" | "scroll", listener: () => void) {
      listeners[type]?.delete(listener);
    },
  },
});

window.__emitViewportState = ({ innerHeight, viewportHeight, offsetTop, event }) => {
  simulatedInnerHeight = innerHeight;
  simulatedViewportHeight = viewportHeight;
  simulatedOffsetTop = offsetTop;
  for (const listener of listeners[event]) {
    listener();
  }
};

function ChatPage() {
  const [draft, setDraft] = useState("");
  return (
    <Page layout="full">
      <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
        <div style={{ flex: 1 }}>Messages</div>
        <div style={{ padding: "8px" }}>
          <textarea
            id="composer"
            aria-label="Message composer"
            placeholder="Write a message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            style={{ width: "100%", height: "56px", boxSizing: "border-box" }}
          />
        </div>
      </div>
    </Page>
  );
}

const homeRoute: WebAppRoute = { view: "chat" };

renderWebApp(
  <WebAppRoot
    appName="Visual Viewport Test"
    homeRoute={homeRoute}
    sidebar={{ getNodes: () => [{ id: "chat", label: "Chat", route: { view: "chat" } }] }}
    routes={{ chat: <ChatPage /> }}
  />,
);
`);
    await buildWebAppClient({
      entry: pathToFileURL(join(fixture, "main.tsx")),
      outdir: output,
      appName: "Visual Viewport Test",
      title: "Visual Viewport Test",
      apiBaseUrl: "/",
    });

    server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(request) {
        const pathname = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, "");
        const file = Bun.file(join(output, pathname || "index.html"));
        if (!await file.exists()) return new Response(null, { status: 404 });
        return new Response(file);
      },
    });

    const backend = resolveWebViewBackend();
    webview = new Bun.WebView({ width: 390, height: 700, ...(backend ? { backend } : {}) });
    await webview.navigate(`http://127.0.0.1:${server.port}/#/chat`);

    async function waitFor<T>(expression: string, timeoutMs = 4_000): Promise<T> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const value = await webview!.evaluate(expression) as T;
        if (value) return value;
        await Bun.sleep(25);
      }
      const debug = await webview!.evaluate(`({
        href: location.href,
        html: document.body?.innerHTML?.slice(0, 400) ?? null,
      })`);
      throw new Error(`Timed out waiting for condition: ${expression}\nDebug: ${JSON.stringify(debug)}`);
    }

    async function nextTwoFrames(): Promise<void> {
      await webview!.evaluate(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`);
    }

    async function readComposerGeometry(): Promise<{ top: number; bottom: number; hitComposer: boolean }> {
      return await webview!.evaluate(`(() => {
        const el = document.getElementById("composer");
        if (!el) return { top: -1, bottom: -1, hitComposer: false };
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return { top: rect.top, bottom: rect.bottom, hitComposer: hit === el };
      })()`) as { top: number; bottom: number; hitComposer: boolean };
    }

    await waitFor<boolean>(`Boolean(document.getElementById("composer"))`);
    await nextTwoFrames();

    const fullHeight = await webview.evaluate(`window.__fullHeight`) as number;
    const keyboardViewportHeight = Math.round(fullHeight * 0.6);
    const scrollOffset = fullHeight - keyboardViewportHeight;

    // Initially, the bottom-anchored composer sits near the bottom of the full viewport.
    const initial = await readComposerGeometry();
    expect(initial.bottom).toBeGreaterThan(keyboardViewportHeight + 100);
    expect(initial.bottom).toBeLessThanOrEqual(fullHeight);

    // Focus composer and simulate iOS WebKit reporting innerHeight === visualViewport.height during keyboard scroll.
    await webview.click("#composer");
    await webview.evaluate(`window.__emitViewportState({ innerHeight: ${keyboardViewportHeight}, viewportHeight: ${keyboardViewportHeight}, offsetTop: ${scrollOffset}, event: "resize" })`);
    const movedAboveKeyboard = await waitFor<boolean>(`(() => {
      const rect = document.getElementById("composer")?.getBoundingClientRect();
      return Boolean(rect && rect.top >= 0 && rect.bottom <= ${keyboardViewportHeight});
    })()`);
    expect(movedAboveKeyboard).toBe(true);

    // Subsequent vv.scroll with scrollTop reset to 0 while innerHeight still lags at keyboardViewportHeight must keep the composer above the keyboard.
    await webview.evaluate(`window.__emitViewportState({ innerHeight: ${keyboardViewportHeight}, viewportHeight: ${keyboardViewportHeight}, offsetTop: 0, event: "scroll" })`);
    await nextTwoFrames();
    const afterScroll = await readComposerGeometry();
    expect(afterScroll.top).toBeGreaterThanOrEqual(0);
    expect(afterScroll.bottom).toBeLessThanOrEqual(keyboardViewportHeight);
    expect(afterScroll.hitComposer).toBe(true);

    await webview.type("Hello");
    const typedValue = await webview.evaluate(`document.getElementById("composer")?.value ?? ""`);
    expect(typedValue).toBe("Hello");

    // Dismiss keyboard and verify the composer returns to the bottom of the full viewport.
    await webview.evaluate(`(() => {
      document.getElementById("composer")?.blur();
      window.__emitViewportState({ innerHeight: ${fullHeight}, viewportHeight: ${fullHeight}, offsetTop: 0, event: "resize" });
    })()`);
    const restoredToBottom = await waitFor<boolean>(`(() => {
      const rect = document.getElementById("composer")?.getBoundingClientRect();
      return Boolean(rect && rect.bottom > ${keyboardViewportHeight + 100} && rect.bottom <= ${fullHeight});
    })()`);
    expect(restoredToBottom).toBe(true);
  } finally {
    webview?.close();
    await server?.stop(true);
    rmSync(directory, { recursive: true, force: true });
  }
}, 30_000);
