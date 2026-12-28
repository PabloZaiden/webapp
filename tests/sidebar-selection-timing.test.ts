import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildWebAppClient } from "@pablozaiden/webapp/build";

function resolveWebViewBackend(): { type: "chrome"; path: string; url: false; argv: string[] } | undefined {
  if (process.platform !== "linux") return undefined;
  const path = Bun.which("chromium") ?? Bun.which("google-chrome") ?? Bun.which("chromium-browser");
  if (!path) throw new Error("Unable to locate Chromium or Google Chrome for Bun.WebView.");
  return { type: "chrome", path, url: false, argv: ["--no-sandbox", "--disable-dev-shm-usage"] };
}

test("sidebar selection paints before heavy route mount, supersedes rapid clicks, respects unsaved changes, and skips mobile drawer transitions", async () => {
  const directory = resolve(".cache/tests", `sidebar-selection-timing-${crypto.randomUUID()}`);
  const fixture = join(directory, "input");
  const output = join(directory, "public");
  let server: ReturnType<typeof Bun.serve> | undefined;
  let webview: Bun.WebView | undefined;
  try {
    await Bun.write(join(fixture, "main.tsx"), `
import "@pablozaiden/webapp/web/styles.css";
import {
  Page,
  WebAppRoot,
  renderWebApp,
  useEffect,
  useMemo,
  useState,
  useUnsavedChanges,
} from "@pablozaiden/webapp/web";

declare global {
  interface Window {
    __viewTransitionCalls: number;
    __homeMounts: number;
    __heavyMounts: number;
    __headerActionGetterCalls: number;
    __setDirty: (dirty: boolean) => void;
    __dirty: boolean;
  }
}

const originalMatchMedia = window.matchMedia.bind(window);
window.matchMedia = ((query: string) => {
  const result = originalMatchMedia(query);
  if (query === "(prefers-reduced-motion: reduce)") {
    return {
      media: query,
      matches: false,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() { return false; },
    } as unknown as MediaQueryList;
  }
  return result;
}) as typeof window.matchMedia;

window.__viewTransitionCalls = 0;
window.__homeMounts = 0;
window.__heavyMounts = 0;
window.__headerActionGetterCalls = 0;
window.__dirty = false;
if (typeof document.startViewTransition === "function") {
  const original = document.startViewTransition.bind(document);
  document.startViewTransition = ((callback: ViewTransitionUpdateCallback) => {
    window.__viewTransitionCalls += 1;
    return original(callback);
  }) as typeof document.startViewTransition;
}

function HomePage() {
  useEffect(() => {
    window.__homeMounts += 1;
  }, []);
  return <Page><div data-testid="home-view">Home content</div></Page>;
}

function HeavyPage() {
  const start = performance.now();
  while (performance.now() - start < 140) {
    // Simulate a heavy synchronous transcript render.
  }
  useEffect(() => {
    window.__heavyMounts += 1;
  }, []);
  return <Page><div data-testid="heavy-view">Heavy content</div></Page>;
}

function OtherPage({ dirty, onDiscard }: { dirty: boolean; onDiscard: () => void }) {
  useUnsavedChanges(dirty, onDiscard);
  return <Page><div data-testid="other-view">Other content</div></Page>;
}

const SIDEBAR_NODES = [
  { id: "home", title: "Home", route: { view: "home" } },
  { id: "heavy", title: "Heavy", route: { view: "heavy" } },
  { id: "other", title: "Other", route: { view: "other" } },
];

const HEADER_CONFIG = {
  getHeaderActions: () => {
    window.__headerActionGetterCalls += 1;
    return {};
  },
};

function App() {
  const [dirty, setDirty] = useState(false);
  window.__setDirty = setDirty;
  window.__dirty = dirty;
  const routes = useMemo(() => ({
    home: <HomePage />,
    heavy: <HeavyPage />,
    other: <OtherPage dirty={dirty} onDiscard={() => setDirty(false)} />,
  }), [dirty]);
  const sidebar = useMemo(() => ({
    getNodes: () => SIDEBAR_NODES,
  }), []);
  return (
    <WebAppRoot
      appName="Sidebar Selection Timing Test"
      homeRoute={{ view: "home" }}
      routes={routes}
      header={HEADER_CONFIG}
      sidebar={sidebar}
    />
  );
}

renderWebApp(<App />);
`);

    await buildWebAppClient({
      entry: pathToFileURL(join(fixture, "main.tsx")),
      outdir: output,
      appName: "Sidebar Selection Timing Test",
      title: "Sidebar Selection Timing Test",
      apiBaseUrl: "/",
    });

    server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        const pathname = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "");
        const file = Bun.file(join(output, pathname || "index.html"));
        if (!await file.exists()) return new Response(null, { status: 404 });
        return new Response(file);
      },
    });

    const backend = resolveWebViewBackend();
    webview = new Bun.WebView({ width: 1200, height: 800, ...(backend ? { backend } : {}) });
    await webview.navigate(`http://127.0.0.1:${server.port}/#/home`);

    async function waitFor<T>(expression: string, timeoutMs = 4_000): Promise<T> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const value = await webview!.evaluate(expression) as T;
        if (value) return value;
        await Bun.sleep(20);
      }
      throw new Error(`Timed out waiting for condition: ${expression}`);
    }

    await waitFor(`Boolean(document.querySelector('[data-testid="home-view"]')) && !document.querySelector('#wapp-sidebar [role="status"]')`);

    // 1. Clicking Heavy updates sidebar selection on the very first animation frame,
    // before the heavy route mounts and without rerunning header action getters.
    const headerCallsBeforeClick = await webview.evaluate(`window.__headerActionGetterCalls`) as number;
    const firstFrame = await webview.evaluate(`(async () => {
      const findSidebarButton = (label) =>
        [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.trim() === label);
      const heavyBtn = findSidebarButton("Heavy");
      const homeBtn = findSidebarButton("Home");
      const start = performance.now();
      heavyBtn?.click();
      return await new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve({
            elapsedMs: performance.now() - start,
            heavyCurrent: heavyBtn?.getAttribute("aria-current"),
            homeCurrent: homeBtn?.getAttribute("aria-current"),
            heavyMounted: Boolean(document.querySelector('[data-testid="heavy-view"]')),
            homeStillMounted: Boolean(document.querySelector('[data-testid="home-view"]')),
            headerCallsAtFrame1: window.__headerActionGetterCalls,
          });
        });
      });
    })()`) as {
      elapsedMs: number;
      heavyCurrent: string | null;
      homeCurrent: string | null;
      heavyMounted: boolean;
      homeStillMounted: boolean;
      headerCallsAtFrame1: number;
    };

    expect(firstFrame.heavyCurrent).toBe("page");
    expect(firstFrame.homeCurrent).toBeNull();
    expect(firstFrame.heavyMounted).toBe(false);
    expect(firstFrame.homeStillMounted).toBe(true);
    expect(firstFrame.headerCallsAtFrame1).toBe(headerCallsBeforeClick);
    expect(firstFrame.elapsedMs).toBeLessThan(100);

    await waitFor(`Boolean(document.querySelector('[data-testid="heavy-view"]'))`);
    const transitionsAfterDesktopHeavy = await webview.evaluate(`window.__viewTransitionCalls`) as number;
    expect(transitionsAfterDesktopHeavy).toBe(1);

    // 2. Rapid clicks supersede the intermediate route without mounting it.
    const homeMountsBeforeRapid = await webview.evaluate(`window.__homeMounts`) as number;
    const rapidFirstFrame = await webview.evaluate(`(async () => {
      const findSidebarButton = (label) =>
        [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.trim() === label);
      findSidebarButton("Home")?.click();
      findSidebarButton("Other")?.click();
      return await new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve({
            otherCurrent: findSidebarButton("Other")?.getAttribute("aria-current"),
            homeCurrent: findSidebarButton("Home")?.getAttribute("aria-current"),
          });
        });
      });
    })()`) as { otherCurrent: string | null; homeCurrent: string | null };

    expect(rapidFirstFrame.otherCurrent).toBe("page");
    expect(rapidFirstFrame.homeCurrent).toBeNull();
    await waitFor(`Boolean(document.querySelector('[data-testid="other-view"]'))`);
    const homeMountsAfterRapid = await webview.evaluate(`window.__homeMounts`) as number;
    expect(homeMountsAfterRapid).toBe(homeMountsBeforeRapid);

    // 3. Cancelled navigation due to unsaved changes leaves sidebar selection on Other.
    await webview.evaluate(`window.__setDirty(true)`);
    await webview.evaluate(`(() => {
      const btn = [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.trim() === "Home");
      btn?.click();
    })()`);
    await waitFor(`Boolean(document.querySelector('[role="alertdialog"], [role="dialog"]'))`);
    const guardedState = await webview.evaluate(`(() => {
      const findSidebarButton = (label) =>
        [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.trim() === label);
      return {
        otherCurrent: findSidebarButton("Other")?.getAttribute("aria-current"),
        homeCurrent: findSidebarButton("Home")?.getAttribute("aria-current"),
        otherStillMounted: Boolean(document.querySelector('[data-testid="other-view"]')),
      };
    })()`) as { otherCurrent: string | null; homeCurrent: string | null; otherStillMounted: boolean };

    expect(guardedState.otherCurrent).toBe("page");
    expect(guardedState.homeCurrent).toBeNull();
    expect(guardedState.otherStillMounted).toBe(true);

    // Dismiss unsaved-changes dialog (keeping dirty), then confirm discard to verify callback resets state and navigates.
    await webview.evaluate(`(() => {
      const cancel = [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')]
        .find((el) => el.textContent?.trim() === "Cancel" || el.textContent?.trim() === "Stay");
      cancel?.click();
    })()`);
    await waitFor(`!document.querySelector('[role="alertdialog"], [role="dialog"]')`);
    await webview.evaluate(`(() => {
      const btn = [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.trim() === "Home");
      btn?.click();
    })()`);
    await waitFor(`Boolean(document.querySelector('[role="alertdialog"], [role="dialog"]'))`);
    await webview.evaluate(`(() => {
      const confirm = [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')]
        .find((el) => el.textContent?.trim() === "Discard changes");
      confirm?.click();
    })()`);
    await waitFor(`Boolean(document.querySelector('[data-testid="home-view"]'))`);
    expect(await webview.evaluate(`window.__dirty`)).toBe(false);

    // 4. Rapid return to the already-committed route cancels the intermediate commit without remounting Home.
    const homeMountsBeforeReturn = await webview.evaluate(`window.__homeMounts`) as number;
    const rapidReturn = await webview.evaluate(`(async () => {
      const findSidebarButton = (label) =>
        [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.trim() === label);
      findSidebarButton("Other")?.click();
      findSidebarButton("Home")?.click();
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 40)));
      return {
        homeCurrent: findSidebarButton("Home")?.getAttribute("aria-current"),
        otherCurrent: findSidebarButton("Other")?.getAttribute("aria-current"),
        homeMounted: Boolean(document.querySelector('[data-testid="home-view"]')),
      };
    })()`) as { homeCurrent: string | null; otherCurrent: string | null; homeMounted: boolean };
    expect(rapidReturn).toEqual({ homeCurrent: "page", otherCurrent: null, homeMounted: true });
    expect(await webview.evaluate(`window.__homeMounts`)).toBe(homeMountsBeforeReturn);

    // 4. On mobile drawer, tapping Heavy selects immediately and skips view transitions while closing.
    await webview.resize(390, 844);
    await waitFor(`Boolean(document.querySelector('button[aria-label="Show sidebar"]'))`);
    const transitionsBeforeMobile = await webview.evaluate(`window.__viewTransitionCalls`) as number;
    await webview.evaluate(`document.querySelector('button[aria-label="Show sidebar"]')?.click()`);
    await waitFor(`Boolean(document.querySelector('.wapp-shell.sidebar-open'))`);

    const mobileFirstFrame = await webview.evaluate(`(async () => {
      const heavyBtn = [...document.querySelectorAll("#wapp-sidebar button")]
        .find((el) => el.textContent?.trim() === "Heavy");
      heavyBtn?.click();
      return await new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve({
            heavyCurrent: heavyBtn?.getAttribute("aria-current"),
            heavyMounted: Boolean(document.querySelector('[data-testid="heavy-view"]')),
          });
        });
      });
    })()`) as { heavyCurrent: string | null; heavyMounted: boolean };

    expect(mobileFirstFrame.heavyCurrent).toBe("page");
    expect(mobileFirstFrame.heavyMounted).toBe(false);
    await waitFor(`Boolean(document.querySelector('[data-testid="heavy-view"]'))`);
    const transitionsAfterMobile = await webview.evaluate(`window.__viewTransitionCalls`) as number;
    expect(transitionsAfterMobile).toBe(transitionsBeforeMobile);
  } finally {
    webview?.close();
    server?.stop(true);
    rmSync(directory, { recursive: true, force: true });
  }
}, 25_000);
