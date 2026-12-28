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

test("Modal renders titleContent with aria-label and falls back to heading with aria-labelledby", async () => {
  const directory = resolve(".cache/tests", `modal-title-content-${crypto.randomUUID()}`);
  const fixture = join(directory, "input");
  const output = join(directory, "public");
  let server: ReturnType<typeof Bun.serve> | undefined;
  let webview: Bun.WebView | undefined;
  try {
    await Bun.write(join(fixture, "main.tsx"), `
import "@pablozaiden/webapp/web/styles.css";
import {
  Modal,
  Page,
  Tabs,
  WebAppRoot,
  renderWebApp,
  useMemo,
  useState,
} from "@pablozaiden/webapp/web";

function DemoPage() {
  const [mode, setMode] = useState<"closed" | "plain" | "tabs">("closed");
  const [tab, setTab] = useState("info");

  return (
    <Page>
      <div data-testid="modal-demo">
        <button type="button" data-testid="open-plain" onClick={() => setMode("plain")}>Open plain</button>
        <button type="button" data-testid="open-tabs" onClick={() => setMode("tabs")}>Open tabs</button>
        <Modal
          isOpen={mode !== "closed"}
          onClose={() => setMode("closed")}
          title={mode === "tabs" ? (tab === "activity" ? "Activity" : "Chat info") : "Plain title"}
          titleContent={mode === "tabs" ? (
            <Tabs
              ariaLabel="Sheet view"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "info", label: "Chat info" },
                { id: "activity", label: "Activity" },
              ]}
            />
          ) : undefined}
        >
          <div data-testid="modal-body">{mode === "tabs" ? \`panel:\${tab}\` : "plain-body"}</div>
        </Modal>
      </div>
    </Page>
  );
}

function App() {
  const routes = useMemo(() => ({
    home: <DemoPage />,
  }), []);
  const sidebar = useMemo(() => ({
    getNodes: () => [],
  }), []);
  return (
    <WebAppRoot
      appName="Modal Title Content Test"
      homeRoute={{ view: "home" }}
      routes={routes}
      sidebar={sidebar}
      footer={false}
    />
  );
}

renderWebApp(<App />);
`);

    await buildWebAppClient({
      entry: pathToFileURL(join(fixture, "main.tsx")),
      outdir: output,
      appName: "Modal Title Content Test",
      title: "Modal Title Content Test",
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
    webview = new Bun.WebView({ width: 1000, height: 700, ...(backend ? { backend } : {}) });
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

    await waitFor(`Boolean(document.querySelector('[data-testid="modal-demo"]'))`);

    await webview.evaluate(`document.querySelector('[data-testid="open-plain"]')?.click()`);
    const plainState = await waitFor<{
      ariaLabel: string | null;
      ariaLabelledBy: string | null;
      headingId: string | null;
      headingText: string | null;
    }>(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const heading = dialog?.querySelector('.wapp-modal-title-block h2');
      if (!dialog || !heading) return null;
      return {
        ariaLabel: dialog.getAttribute("aria-label"),
        ariaLabelledBy: dialog.getAttribute("aria-labelledby"),
        headingId: heading.id,
        headingText: heading.textContent,
      };
    })()`);

    expect(plainState.ariaLabel).toBeNull();
    expect(plainState.headingId).toBeTruthy();
    expect(plainState.ariaLabelledBy).toBe(plainState.headingId);
    expect(plainState.headingText).toBe("Plain title");

    await webview.evaluate(`document.querySelector('.wapp-modal-close')?.click()`);
    await waitFor(`!document.querySelector('[role="dialog"]')`);

    await webview.evaluate(`document.querySelector('[data-testid="open-tabs"]')?.click()`);
    const tabsState = await waitFor<{
      ariaLabel: string | null;
      ariaLabelledBy: string | null;
      hasHeading: boolean;
      hasTablist: boolean;
      body: string | null;
    }>(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const tablist = dialog?.querySelector('.wapp-modal-title-block [role="tablist"]');
      if (!dialog || !tablist) return null;
      return {
        ariaLabel: dialog.getAttribute("aria-label"),
        ariaLabelledBy: dialog.getAttribute("aria-labelledby"),
        hasHeading: Boolean(dialog.querySelector('.wapp-modal-title-block h2')),
        hasTablist: true,
        body: dialog.querySelector('[data-testid="modal-body"]')?.textContent ?? null,
      };
    })()`);

    expect(tabsState.ariaLabel).toBe("Chat info");
    expect(tabsState.ariaLabelledBy).toBeNull();
    expect(tabsState.hasHeading).toBe(false);
    expect(tabsState.hasTablist).toBe(true);
    expect(tabsState.body).toBe("panel:info");

    await webview.evaluate(`(() => {
      const tabs = [...document.querySelectorAll('[role="dialog"] [role="tab"]')];
      tabs.find((el) => el.textContent?.trim() === "Activity")?.click();
    })()`);

    const switchedState = await waitFor<{
      ariaLabel: string | null;
      body: string | null;
    }>(`(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const body = dialog?.querySelector('[data-testid="modal-body"]')?.textContent ?? null;
      if (!dialog || body !== "panel:activity") return null;
      return {
        ariaLabel: dialog.getAttribute("aria-label"),
        body,
      };
    })()`);

    expect(switchedState.ariaLabel).toBe("Activity");
    expect(switchedState.body).toBe("panel:activity");
  } finally {
    webview?.close();
    server?.stop(true);
    rmSync(directory, { recursive: true, force: true });
  }
});
