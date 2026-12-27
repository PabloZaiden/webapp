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

test("route navigation skips view transitions while a modal overlay is mounted", async () => {
  const directory = resolve(".cache/tests", `route-transition-overlay-${crypto.randomUUID()}`);
  const fixture = join(directory, "input");
  const output = join(directory, "public");
  let server: ReturnType<typeof Bun.serve> | undefined;
  let webview: Bun.WebView | undefined;
  try {
    await Bun.write(join(fixture, "main.tsx"), `
import "@pablozaiden/webapp/web/styles.css";
import {
  Button,
  ConfirmDialog,
  Page,
  WebAppRoot,
  renderWebApp,
  replaceWebAppRoute,
  useState,
} from "@pablozaiden/webapp/web";

declare global {
  interface Window {
    __viewTransitionCalls: number;
    __supportsViewTransitions: boolean;
    __confirmOpen: boolean;
    __navigate: (view: string) => void;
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
window.__supportsViewTransitions = typeof document.startViewTransition === "function";
window.__confirmOpen = false;
window.__navigate = (view: string) => { replaceWebAppRoute({ view }); };
if (typeof document.startViewTransition === "function") {
  const original = document.startViewTransition.bind(document);
  document.startViewTransition = ((callback: ViewTransitionUpdateCallback) => {
    window.__viewTransitionCalls += 1;
    return original(callback);
  }) as typeof document.startViewTransition;
}

function DetailPage({ onRequestDelete }: { onRequestDelete: () => void }) {
  return (
    <Page>
      <div data-testid="detail-view">Detail content</div>
      <Button variant="danger" onClick={onRequestDelete}>Delete item</Button>
    </Page>
  );
}

function HomePage() {
  return (
    <Page>
      <div data-testid="home-view">Home content</div>
      <Button onClick={() => replaceWebAppRoute({ view: "detail" })}>Open detail</Button>
    </Page>
  );
}

function App() {
  const [confirmOpen, setConfirmOpen] = useState(false);
  window.__confirmOpen = confirmOpen;
  return (
    <>
      <WebAppRoot
        appName="Overlay Transition Test"
        homeRoute={{ view: "home" }}
        routes={{
          home: <HomePage />,
          detail: <DetailPage onRequestDelete={() => setConfirmOpen(true)} />,
        }}
        sidebar={{
          getNodes: () => [
            { id: "home", label: "Home", route: { view: "home" } },
            { id: "detail", label: "Detail", route: { view: "detail" } },
          ],
        }}
      />
      <ConfirmDialog
        open={confirmOpen}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          replaceWebAppRoute({ view: "home" });
        }}
        title="Delete item?"
        message="This action cannot be undone."
        confirmLabel="Confirm delete"
        danger
      />
    </>
  );
}

renderWebApp(<App />);
`);

    await buildWebAppClient({
      entry: pathToFileURL(join(fixture, "main.tsx")),
      outdir: output,
      appName: "Overlay Transition Test",
      title: "Overlay Transition Test",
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
    webview = new Bun.WebView({ width: 1024, height: 700, ...(backend ? { backend } : {}) });
    await webview.navigate(`http://127.0.0.1:${server.port}/#/home`);

    async function waitFor<T>(expression: string, timeoutMs = 4_000): Promise<T> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const value = await webview!.evaluate(expression) as T;
        if (value) return value;
        await Bun.sleep(25);
      }
      throw new Error(`Timed out waiting for condition: ${expression}`);
    }

    await waitFor(`Boolean(document.querySelector('[data-testid="home-view"]'))`);
    const supportsViewTransitions = await webview.evaluate(`Boolean(window.__supportsViewTransitions)`) as boolean;
    expect(supportsViewTransitions).toBe(true);

    // 1. Navigating with no overlay mounted uses a view transition.
    await webview.evaluate(`(() => {
      const btn = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === "Open detail");
      btn?.click();
    })()`);
    await waitFor(`Boolean(document.querySelector('[data-testid="detail-view"]'))`);
    const countAfterNormalNav = await webview.evaluate(`window.__viewTransitionCalls`) as number;
    expect(countAfterNormalNav).toBe(1);

    // 2. Navigating while a confirm dialog is open and while it has committed its closing state skips view transitions.
    await webview.evaluate(`(() => {
      const btn = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === "Delete item");
      btn?.click();
    })()`);
    await waitFor(`Boolean(document.querySelector('[role="alertdialog"], [role="dialog"]'))`);
    await webview.evaluate(`(() => {
      const btn = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === "Confirm delete");
      btn?.click();
    })()`);
    await waitFor(`Boolean(document.querySelector('[data-testid="home-view"]'))`);
    const countAfterConfirmNav = await webview.evaluate(`window.__viewTransitionCalls`) as number;
    expect(countAfterConfirmNav).toBe(1);

    // Wait for React to commit open=false while the dialog remains mounted in its closing phase, then navigate again.
    const closingNavigation = await webview.evaluate(`(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const stillMounted = Boolean(document.querySelector('[role="alertdialog"], [role="dialog"]'));
      const openState = window.__confirmOpen;
      if (stillMounted && !openState) {
        window.__navigate("detail");
      }
      return { stillMounted, openState };
    })()`) as { stillMounted: boolean; openState: boolean };
    expect(closingNavigation).toEqual({ stillMounted: true, openState: false });
    await waitFor(`Boolean(document.querySelector('[data-testid="detail-view"]'))`);
    await waitFor(`!document.querySelector('[role="alertdialog"], [role="dialog"]')`);
    const countAfterClosingNav = await webview.evaluate(`window.__viewTransitionCalls`) as number;
    expect(countAfterClosingNav).toBe(1);

    // 3. Once the overlay unmounts, view transitions resume normally.
    await webview.evaluate(`window.__navigate("home")`);
    await waitFor(`Boolean(document.querySelector('[data-testid="home-view"]'))`);
    const countAfterOverlayGone = await webview.evaluate(`window.__viewTransitionCalls`) as number;
    expect(countAfterOverlayGone).toBe(2);
  } finally {
    webview?.close();
    server?.stop(true);
    rmSync(directory, { recursive: true, force: true });
  }
}, 20_000);
