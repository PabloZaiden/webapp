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

test("native toolbar keeps fitting primary actions in the web header and collapses overflowing ones into snapshot.primary", async () => {
  const directory = resolve(".cache/tests", `native-header-primary-${crypto.randomUUID()}`);
  const fixture = join(directory, "input");
  const output = join(directory, "public");
  let server: ReturnType<typeof Bun.serve> | undefined;
  let webview: Bun.WebView | undefined;
  try {
    await Bun.write(join(fixture, "main.tsx"), `
import "@pablozaiden/webapp/web/styles.css";
import { Page, WebAppRoot, renderWebApp, useHeaderActions, useState, type WebAppRoute } from "@pablozaiden/webapp/web";

declare global {
  interface Window {
    __toolbarSnapshots: unknown[];
    __invokeNative: (id: string, scope?: string) => Promise<void>;
    __setNativeSupported: (value: boolean) => void;
    __holdNextUpdates: (mode: "empty-primary" | "nonempty-primary" | null) => void;
    __flushPendingUpdates: () => number;
    __pendingUpdateCount: () => number;
    __setLongDisabled: (value: boolean) => void;
    __submissions: Array<{ form: string; value: string }>;
    __createdCount: number;
  }
}

window.__toolbarSnapshots = [];
window.__submissions = [];
window.__createdCount = 0;

let nativeSupported = true;
let holdMode: "empty-primary" | "nonempty-primary" | null = null;
const pendingResolvers: Array<() => void> = [];
let actionHandler: ((scope: string, id: string) => void | Promise<void>) | undefined;
const listeners = new Set<() => void>();

window.webappNativeToolbar = {
  async update(snapshot) {
    window.__toolbarSnapshots.push(snapshot);
    const shouldHold = snapshot !== null && (
      (holdMode === "empty-primary" && snapshot.primary.length === 0)
      || (holdMode === "nonempty-primary" && snapshot.primary.length > 0)
    );
    if (shouldHold) {
      await new Promise<void>((resolve) => pendingResolvers.push(resolve));
    }
    return nativeSupported;
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setActionHandler(handler) {
    actionHandler = handler;
    return () => {
      if (actionHandler === handler) actionHandler = undefined;
    };
  },
};

window.__setNativeSupported = (value: boolean) => {
  nativeSupported = value;
  for (const listener of listeners) listener();
};

window.__holdNextUpdates = (mode) => {
  holdMode = mode;
};

window.__flushPendingUpdates = () => {
  const count = pendingResolvers.length;
  while (pendingResolvers.length) pendingResolvers.shift()?.();
  return count;
};

window.__pendingUpdateCount = () => pendingResolvers.length;

window.__invokeNative = async (id: string, explicitScope?: string) => {
  const latest = window.__toolbarSnapshots.at(-1) as { scope: string } | null | undefined;
  const targetScope = explicitScope ?? latest?.scope;
  if (!targetScope || !actionHandler) throw new Error("No active native toolbar handler.");
  await actionHandler(targetScope, id);
};

function FormRoute() {
  const [value, setValue] = useState("initial");
  useHeaderActions({
    primary: [{ id: "save-item", label: "Save Changes", form: "item-form", systemImage: "checkmark" }],
    overflow: [{ id: "reset-item", label: "Reset", onAction: () => setValue("") }],
  });
  return (
    <Page layout="form">
      <form
        id="item-form"
        onSubmit={(event) => {
          event.preventDefault();
          window.__submissions.push({ form: "item-form", value });
        }}
      >
        <input aria-label="Item name" value={value} onChange={(event) => setValue(event.currentTarget.value)} />
      </form>
    </Page>
  );
}

function LongPrimaryRoute() {
  const [value, setValue] = useState("long-value");
  const [note, setNote] = useState("note-value");
  const [disabled, setDisabled] = useState(false);
  window.__setLongDisabled = setDisabled;
  useHeaderActions({
    primary: [{ id: "save-long", label: "Save Very Long Configuration Changes", form: "long-form", systemImage: "checkmark", disabled }],
    overflow: [],
  });
  return (
    <Page layout="form">
      <form
        id="long-form"
        onSubmit={(event) => {
          event.preventDefault();
          window.__submissions.push({ form: "long-form", value });
        }}
      >
        <input aria-label="Long field" value={value} onChange={(event) => setValue(event.currentTarget.value)} />
        <input aria-label="Long note" value={note} onChange={(event) => setNote(event.currentTarget.value)} />
      </form>
    </Page>
  );
}

function CreateRoute() {
  useHeaderActions({
    primary: [{ id: "create-item", label: "Create", onAction: () => { window.__createdCount += 1; } }],
    overflow: [],
  });
  return <Page layout="form"><p>Ready</p></Page>;
}

const homeRoute: WebAppRoute = { view: "form" };

renderWebApp(
  <WebAppRoot
    appName="Native Header Test"
    homeRoute={homeRoute}
    sidebar={{
      getNodes: () => [
        { id: "form", label: "Edit Item", route: { view: "form" } },
        { id: "long", label: "Long Action", route: { view: "long" } },
        { id: "create", label: "New Item", route: { view: "create" } },
      ],
    }}
    header={{
      renderTitle: ({ route }) => route.view === "long" ? "Long Action" : route.view === "create" ? "New Item" : "Edit Item",
    }}
    routes={{
      form: <FormRoute />,
      long: <LongPrimaryRoute />,
      create: <CreateRoute />,
    }}
  />,
);
`);

    await buildWebAppClient({
      entry: pathToFileURL(join(fixture, "main.tsx")),
      outdir: output,
      appName: "Native Header Test",
      title: "Native Header Test",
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
    webview = new Bun.WebView({ width: 390, height: 700, ...(backend ? { backend } : {}) });
    await webview.navigate(`http://127.0.0.1:${server.port}/#/form`);

    async function waitFor<T>(expression: string, timeoutMs = 4_000): Promise<T> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const value = await webview!.evaluate(expression) as T;
        if (value) return value;
        await Bun.sleep(25);
      }
      const debug = await webview!.evaluate(`({
        href: location.href,
        title: document.title,
        snapshots: window.__toolbarSnapshots,
        headerHtml: document.querySelector("header")?.outerHTML ?? null,
        bodyText: document.body?.innerText?.slice(0, 300) ?? null,
      })`);
      throw new Error(`Timed out waiting for condition: ${expression}\nDebug: ${JSON.stringify(debug)}`);
    }

    // 1. Primary fits at 390px: visible in web header, omitted from snapshot.primary, overflow stays in snapshot.menu, no web menu trigger.
    const formState = await waitFor<{
      visible: boolean;
      width: number;
      hasWebMenu: boolean;
      primaryLabels: string[];
      menuLabels: string[];
      headerPaddingX: number;
    }>(`(() => {
      const snap = window.__toolbarSnapshots?.at(-1);
      const header = document.querySelector("header");
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Changes");
      if (!snap || !header || !btn) return null;
      const visible = getComputedStyle(btn).visibility === "visible";
      const width = btn.getBoundingClientRect().width;
      const hasWebMenu = Boolean(document.querySelector('header button[aria-haspopup="menu"]'));
      const hasSidebarToggle = Boolean(header.querySelector('button[aria-label*="sidebar" i]'));
      if (!visible || width <= 0 || hasWebMenu || hasSidebarToggle) return null;
      const style = getComputedStyle(header);
      return {
        visible,
        width,
        hasWebMenu,
        primaryLabels: snap.primary.map((i) => i.label),
        menuLabels: snap.menu.map((i) => i.label),
        headerPaddingX: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight),
      };
    })()`);

    expect(formState.visible).toBe(true);
    expect(formState.width).toBeGreaterThan(0);
    expect(formState.hasWebMenu).toBe(false);
    expect(formState.primaryLabels).toEqual([]);
    expect(formState.menuLabels).toEqual(["Reset"]);

    // Resize to a width where Save Changes fits on its own under native presentation (primaryWidth <= innerWidth / 2)
    // but overflows alongside the web overflow trigger (primaryWidth + menuWidth > innerWidth / 2).
    const boundaryWidth = Math.ceil(formState.width * 2 + formState.headerPaddingX + 20);
    await webview.resize(boundaryWidth, 700);
    const nativeBoundary = await waitFor<{ primaryVisible: boolean; hasWebMenu: boolean; primaryLabels: string[] }>(`(() => {
      const snap = window.__toolbarSnapshots?.at(-1);
      const header = document.querySelector("header");
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Changes");
      if (!snap || !header || !btn) return null;
      const primaryVisible = getComputedStyle(btn).visibility === "visible";
      const hasWebMenu = Boolean(document.querySelector('header button[aria-haspopup="menu"]'));
      if (!primaryVisible || hasWebMenu || snap.primary.length !== 0) return null;
      return { primaryVisible, hasWebMenu, primaryLabels: snap.primary.map((i) => i.label) };
    })()`);
    expect(nativeBoundary).toEqual({ primaryVisible: true, hasWebMenu: false, primaryLabels: [] });

    // Revoking native presentation adds the web overflow trigger, which forces Save Changes into the web overflow menu.
    await webview.evaluate(`window.__setNativeSupported(false)`);
    const fallbackState = await waitFor<{ hasWebMenu: boolean; primaryVisible: boolean }>(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Changes");
      const hasWebMenu = Boolean(document.querySelector('header button[aria-haspopup="menu"]'));
      if (!btn || !hasWebMenu) return null;
      const primaryVisible = getComputedStyle(btn).visibility === "visible";
      if (primaryVisible) return null;
      return { hasWebMenu, primaryVisible };
    })()`);
    expect(fallbackState).toEqual({ hasWebMenu: true, primaryVisible: false });

    // Re-enabling native presentation removes the web overflow trigger and restores Save Changes directly in the web header.
    await webview.evaluate(`window.__setNativeSupported(true)`);
    const restoredNative = await waitFor<{ hasWebMenu: boolean; primaryVisible: boolean }>(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Changes");
      const hasWebMenu = Boolean(document.querySelector('header button[aria-haspopup="menu"]'));
      const hasSidebarToggle = Boolean(document.querySelector('header button[aria-label*="sidebar" i]'));
      if (!btn || hasWebMenu || hasSidebarToggle) return null;
      const primaryVisible = getComputedStyle(btn).visibility === "visible";
      if (!primaryVisible) return null;
      return { hasWebMenu, primaryVisible };
    })()`);
    expect(restoredNative).toEqual({ hasWebMenu: false, primaryVisible: true });

    await webview.resize(390, 700);
    // Clicking the visible header Save Changes button submits the native form.
    await webview.evaluate(`[...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Changes").click()`);
    const afterDirectClick = await webview.evaluate(`window.__submissions`) as Array<{ form: string; value: string }>;
    expect(afterDirectClick).toEqual([{ form: "item-form", value: "initial" }]);

    // 2. Navigate to route whose primary label exceeds half of the 390px header: wait for fallback controls to disappear and
    // verify collapse into snapshot.primary without horizontal overflow or visible header buttons.
    await webview.evaluate(`location.hash = "#/long"`);
    const longCollapsed = await waitFor<{
      buttonVisibility: string;
      visibleHeaderButtons: number;
      hasHorizontalOverflow: boolean;
      scope: string;
      primaryIds: string[];
      primaryLabels: string[];
    }>(`(() => {
      const snap = window.__toolbarSnapshots?.at(-1);
      const header = document.querySelector("header");
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Very Long Configuration Changes");
      if (!snap || !header || !btn) return null;
      if (snap.primary.length !== 1) return null;
      const hasSidebarToggle = Boolean(header.querySelector('button[aria-label*="sidebar" i]'));
      const hasWebMenu = Boolean(header.querySelector('button[aria-haspopup="menu"]'));
      const buttonVisibility = getComputedStyle(btn).visibility;
      if (hasSidebarToggle || hasWebMenu || buttonVisibility !== "hidden") return null;
      const visibleHeaderButtons = [...header.querySelectorAll("button")]
        .filter((el) => getComputedStyle(el).visibility === "visible")
        .length;
      return {
        buttonVisibility,
        visibleHeaderButtons,
        hasHorizontalOverflow: header.scrollWidth > header.clientWidth,
        scope: snap.scope,
        primaryIds: snap.primary.map((i) => i.id),
        primaryLabels: snap.primary.map((i) => i.label),
      };
    })()`);

    expect(longCollapsed.buttonVisibility).toBe("hidden");
    expect(longCollapsed.visibleHeaderButtons).toBe(0);
    expect(longCollapsed.hasHorizontalOverflow).toBe(false);
    expect(longCollapsed.primaryLabels).toEqual(["Save Very Long Configuration Changes"]);

    // Invoking the collapsed primary action through the native bridge submits the form.
    await webview.evaluate(`window.__invokeNative(${JSON.stringify(longCollapsed.primaryIds[0])})`);
    const afterNativeInvoke = await webview.evaluate(`window.__submissions`) as Array<{ form: string; value: string }>;
    expect(afterNativeInvoke).toEqual([
      { form: "item-form", value: "initial" },
      { form: "long-form", value: "long-value" },
    ]);

    // Implicit Enter submission with multiple text fields still depends on the mounted hidden header submitter.
    await webview.evaluate(`document.querySelector('input[aria-label="Long field"]').focus()`);
    await webview.press("Enter");
    const afterEnter = await waitFor<Array<{ form: string; value: string }>>(`window.__submissions.length === 3 ? window.__submissions : null`);
    expect(afterEnter[2]).toEqual({ form: "long-form", value: "long-value" });

    // 3. Slow-host expand handoff: keep web button hidden and outgoing native entry callable until host confirms removal.
    await webview.evaluate(`window.__holdNextUpdates("empty-primary")`);
    await webview.resize(1200, 700);
    await waitFor<boolean>(`window.__pendingUpdateCount() > 0 && window.__toolbarSnapshots.at(-1)?.primary?.length === 0`);

    const duringExpand = await webview.evaluate(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Very Long Configuration Changes");
      return btn ? getComputedStyle(btn).visibility : null;
    })()`);
    expect(duringExpand).toBe("hidden");

    // Outgoing native entry remains callable while removal snapshot is pending.
    await webview.evaluate(`window.__invokeNative(${JSON.stringify(longCollapsed.primaryIds[0])}, ${JSON.stringify(longCollapsed.scope)})`);
    const afterPendingExpandInvoke = await webview.evaluate(`window.__submissions`) as Array<{ form: string; value: string }>;
    expect(afterPendingExpandInvoke).toHaveLength(4);

    // Disabled state is still enforced on the outgoing native entry.
    await webview.evaluate(`window.__setLongDisabled(true)`);
    const disabledError = await webview.evaluate(`window.__invokeNative(${JSON.stringify(longCollapsed.primaryIds[0])}, ${JSON.stringify(longCollapsed.scope)}).then(() => null, (e) => String(e))`);
    expect(String(disabledError)).toContain("disabled");
    await webview.evaluate(`window.__setLongDisabled(false)`);

    // Once the host confirms the expand snapshot, the web button reappears and the removed native entry is rejected.
    await webview.evaluate(`(() => { window.__holdNextUpdates(null); window.__flushPendingUpdates(); })()`);
    const longExpanded = await waitFor<{
      buttonVisibility: string;
      primaryLabels: string[];
    }>(`(() => {
      const snap = window.__toolbarSnapshots?.at(-1);
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Very Long Configuration Changes");
      if (!snap || !btn) return null;
      if (snap.primary.length !== 0) return null;
      const buttonVisibility = getComputedStyle(btn).visibility;
      if (buttonVisibility !== "visible") return null;
      return { buttonVisibility, primaryLabels: snap.primary.map((i) => i.label) };
    })()`);
    expect(longExpanded.buttonVisibility).toBe("visible");
    expect(longExpanded.primaryLabels).toEqual([]);

    const removedError = await webview.evaluate(`window.__invokeNative(${JSON.stringify(longCollapsed.primaryIds[0])}, ${JSON.stringify(longCollapsed.scope)}).then(() => null, (e) => String(e))`);
    expect(String(removedError)).toContain("no longer available");

    // 4. Slow-host shrink handoff: web primary button stays visible until host confirms snapshot.primary.
    await webview.evaluate(`window.__holdNextUpdates("nonempty-primary")`);
    await webview.resize(390, 700);
    await waitFor<boolean>(`window.__pendingUpdateCount() > 0 && window.__toolbarSnapshots.at(-1)?.primary?.length === 1`);
    const duringShrink = await webview.evaluate(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Very Long Configuration Changes");
      return btn ? getComputedStyle(btn).visibility : null;
    })()`);
    expect(duringShrink).toBe("visible");

    await webview.evaluate(`(() => { window.__holdNextUpdates(null); window.__flushPendingUpdates(); })()`);
    await waitFor<boolean>(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Very Long Configuration Changes");
      return Boolean(btn) && getComputedStyle(btn).visibility === "hidden";
    })()`);

    // 5. Switch route to #/create (fits at 390px): no stale collapsed state leaks, and old route's scope is rejected.
    await webview.evaluate(`location.hash = "#/create"`);
    const createState = await waitFor<{
      buttonVisibility: string;
      primaryLabels: string[];
      menuLabels: string[];
    }>(`(() => {
      const snap = window.__toolbarSnapshots?.at(-1);
      const header = document.querySelector("header");
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Create");
      if (!snap || !header || !btn) return null;
      const hasSidebarToggle = Boolean(header.querySelector('button[aria-label*="sidebar" i]'));
      const buttonVisibility = getComputedStyle(btn).visibility;
      if (hasSidebarToggle || buttonVisibility !== "visible" || snap.primary.length !== 0 || snap.menu.length !== 0) return null;
      return {
        buttonVisibility,
        primaryLabels: snap.primary.map((i) => i.label),
        menuLabels: snap.menu.map((i) => i.label),
      };
    })()`);
    expect(createState.buttonVisibility).toBe("visible");
    expect(createState.primaryLabels).toEqual([]);
    expect(createState.menuLabels).toEqual([]);

    const staleScopeError = await webview.evaluate(`window.__invokeNative(${JSON.stringify(longCollapsed.primaryIds[0])}, ${JSON.stringify(longCollapsed.scope)}).then(() => null, (e) => String(e))`);
    expect(String(staleScopeError)).toContain("no longer available");

    await webview.evaluate(`[...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Create").click()`);
    expect(await webview.evaluate(`window.__createdCount`)).toBe(1);
  } finally {
    webview?.close();
    server?.stop(true);
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);
