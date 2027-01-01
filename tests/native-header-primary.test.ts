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

test("header primary actions stay visible when fitting and remain available in native and web menus", async () => {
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
    __holdNextUpdates: (mode: "all" | "long-primary" | null) => void;
    __flushPendingUpdates: () => number;
    __flushNextPendingUpdate: () => boolean;
    __pendingUpdateCount: () => number;
    __setLongDisabled: (value: boolean) => void;
    __setEntityTemplate: (value: string | undefined) => void;
    __submissions: Array<{ form: string; value: string }>;
    __createdCount: number;
    __entityNewChatCount: number;
  }
}

window.__toolbarSnapshots = [];
window.__submissions = [];
window.__createdCount = 0;
window.__entityNewChatCount = 0;

let nativeSupported = true;
let holdMode: "all" | "long-primary" | null = null;
const pendingResolvers: Array<() => void> = [];
let actionHandler: ((scope: string, id: string) => void | Promise<void>) | undefined;
const listeners = new Set<() => void>();

window.webappNativeToolbar = {
  async update(snapshot) {
    window.__toolbarSnapshots.push(snapshot);
    if (snapshot !== null && (holdMode === "all" || (holdMode === "long-primary" && snapshot.primary[0]?.label === "Save Very Long Configuration Changes"))) {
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

window.__flushNextPendingUpdate = () => {
  const next = pendingResolvers.shift();
  if (!next) return false;
  next();
  return true;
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

function EntityRoute() {
  const [templateImageURL, setTemplateImageURL] = useState<string | undefined>("icons/new-chat-template.png");
  window.__setEntityTemplate = setTemplateImageURL;
  useHeaderActions({
    primary: [{ id: "new-chat", label: "New Chat", onAction: () => { window.__entityNewChatCount += 1; } }],
    overflow: [
      { id: "new-chat", label: "New Chat", quick: true, group: "create", groupLabel: "Create", systemImage: "plus.bubble", templateImageURL, onAction: () => { window.__entityNewChatCount += 1; } },
      { id: "new-terminal", label: "New Terminal", quick: true, group: "create", groupLabel: "Create", systemImage: "terminal", onAction: () => {} },
      { id: "edit-entity", label: "Edit", group: "manage", onAction: () => {} },
    ],
  });
  return <Page layout="form"><p>Entity</p></Page>;
}

const homeRoute: WebAppRoute = { view: "form" };

renderWebApp(
  <WebAppRoot
    appName="Native Header Test"
    homeRoute={homeRoute}
    sidebar={{
      topActions: [
        { id: "quick-chat", title: "Quick Chat", systemImage: "bubble.left", templateImageURL: "icons/quick-chat-template.png", onAction: () => {} },
      ],
      getNodes: () => [
        { id: "form", label: "Edit Item", route: { view: "form" } },
        { id: "long", label: "Long Action", route: { view: "long" } },
        { id: "create", label: "New Item", route: { view: "create" } },
        { id: "entity", label: "Workspace", route: { view: "entity" } },
      ],
    }}
    header={{
      renderTitle: ({ route }) => route.view === "long" ? "Long Action" : route.view === "create" ? "New Item" : route.view === "entity" ? "Workspace" : "Edit Item",
    }}
    routes={{
      form: <FormRoute />,
      long: <LongPrimaryRoute />,
      create: <CreateRoute />,
      entity: <EntityRoute />,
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

    // 1. Primary fits at 390px under native presentation: visible in web header AND published in snapshot.primary,
    // overflow stays in snapshot.menu, no web menu trigger.
    const formState = await waitFor<{
      visible: boolean;
      width: number;
      hasWebMenu: boolean;
      primaryIds: string[];
      primaryLabels: string[];
      menuLabels: string[];
      homeItem: { systemImage?: string; imageURL?: string } | null;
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
      if (!visible || width <= 0 || hasWebMenu || hasSidebarToggle || snap.primary.length !== 1) return null;
      const style = getComputedStyle(header);
      const home = snap.sidebar.find((i) => i.id === "sidebar:home") ?? null;
      return {
        visible,
        width,
        hasWebMenu,
        primaryIds: snap.primary.map((i) => i.id),
        primaryLabels: snap.primary.map((i) => i.label),
        menuLabels: snap.menu.map((i) => i.label),
        homeItem: home ? { systemImage: home.systemImage, imageURL: home.imageURL } : null,
        headerPaddingX: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight),
      };
    })()`);

    expect(formState.visible).toBe(true);
    expect(formState.width).toBeGreaterThan(0);
    expect(formState.hasWebMenu).toBe(false);
    expect(formState.primaryLabels).toEqual(["Save Changes"]);
    expect(formState.menuLabels).toEqual(["Reset"]);
    expect(formState.homeItem).toEqual({ systemImage: "house", imageURL: undefined });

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
      if (!primaryVisible || hasWebMenu || snap.primary.length !== 1) return null;
      return { primaryVisible, hasWebMenu, primaryLabels: snap.primary.map((i) => i.label) };
    })()`);
    expect(nativeBoundary).toEqual({ primaryVisible: true, hasWebMenu: false, primaryLabels: ["Save Changes"] });

    // Revoking native presentation restores web sidebar/header chrome, forcing Save Changes into the web overflow menu.
    await webview.evaluate(`window.__setNativeSupported(false)`);
    const fallbackState = await waitFor<{ hasWebMenu: boolean; primaryVisible: boolean; hasSidebarHeader: boolean }>(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Changes");
      const hasWebMenu = Boolean(document.querySelector('header button[aria-haspopup="menu"]'));
      const hasSidebarHeader = Boolean(document.querySelector('#wapp-sidebar .wapp-sidebar-header'));
      if (!btn || !hasWebMenu || !hasSidebarHeader) return null;
      const primaryVisible = getComputedStyle(btn).visibility === "visible";
      if (primaryVisible) return null;
      return { hasWebMenu, primaryVisible, hasSidebarHeader };
    })()`);
    expect(fallbackState).toEqual({ hasWebMenu: true, primaryVisible: false, hasSidebarHeader: true });

    // On desktop web (without native toolbar), Save Changes stays visible in the header AND also appears in the web menu alongside Reset.
    await webview.resize(1200, 700);
    const webWideMenu = await waitFor<{ primaryVisible: boolean; menuItems: string[] }>(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Changes");
      const trigger = document.querySelector('header button[aria-haspopup="menu"]');
      if (!btn || !trigger || getComputedStyle(btn).visibility !== "visible") return null;
      if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
      const menuId = trigger.getAttribute("aria-controls");
      const menu = menuId ? document.getElementById(menuId) : null;
      if (!menu) return null;
      const menuItems = [...menu.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.trim() ?? "");
      return { primaryVisible: true, menuItems };
    })()`);
    expect(webWideMenu).toEqual({ primaryVisible: true, menuItems: ["Save Changes", "Reset"] });

    // Clicking Save Changes inside the web menu submits the native form even while the header button is also visible.
    await webview.evaluate(`(() => {
      const trigger = document.querySelector('header button[aria-haspopup="menu"]');
      const menu = document.getElementById(trigger.getAttribute("aria-controls"));
      [...menu.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.trim() === "Save Changes").click();
    })()`);
    expect(await webview.evaluate(`window.__submissions`)).toEqual([{ form: "item-form", value: "initial" }]);

    // On desktop web, a route with matching primary + overflow IDs keeps quick/group placement without duplicates.
    await webview.evaluate(`location.hash = "#/entity"`);
    const webEntityMenu = await waitFor<{ primaryVisible: boolean; quickItems: string[]; allItems: string[] }>(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "New Chat");
      const trigger = document.querySelector('header button[aria-haspopup="menu"]');
      if (!btn || !trigger || getComputedStyle(btn).visibility !== "visible") return null;
      if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
      const menu = document.getElementById(trigger.getAttribute("aria-controls"));
      if (!menu) return null;
      return {
        primaryVisible: true,
        quickItems: [...menu.querySelectorAll('.wapp-action-menu-quick-item')].map((el) => el.textContent?.trim() ?? ""),
        allItems: [...menu.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.trim() ?? ""),
      };
    })()`);
    expect(webEntityMenu).toEqual({
      primaryVisible: true,
      quickItems: ["New Chat", "New Terminal"],
      allItems: ["New Chat", "New Terminal", "Edit"],
    });

    // On desktop web, a single-primary route with no other overflow actions omits the web menu trigger while primary fits.
    await webview.evaluate(`location.hash = "#/create"`);
    const webSinglePrimary = await waitFor<{ primaryVisible: boolean; hasWebMenu: boolean }>(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Create");
      if (!btn || getComputedStyle(btn).visibility !== "visible") return null;
      return {
        primaryVisible: true,
        hasWebMenu: Boolean(document.querySelector('header button[aria-haspopup="menu"]')),
      };
    })()`);
    expect(webSinglePrimary).toEqual({ primaryVisible: true, hasWebMenu: false });

    // Re-enabling native presentation on #/entity keeps New Chat visible in the web header, preserves quick/group
    // metadata in snapshot.primary, and omits the duplicate from snapshot.menu.
    await webview.evaluate(`(() => { location.hash = "#/entity"; window.__setNativeSupported(true); })()`);
    const nativeEntity = await waitFor<{
      primaryVisible: boolean;
      hasWebMenu: boolean;
      primary: Array<{ label: string; quick?: boolean; group?: string; systemImage?: string; templateImageURL?: string }>;
      sidebarQuickChat: { systemImage?: string; templateImageURL?: string } | null;
      menuLabels: string[];
    }>(`(() => {
      const snap = window.__toolbarSnapshots?.at(-1);
      const header = document.querySelector("header");
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "New Chat");
      if (!snap || !header || !btn) return null;
      const hasWebMenu = Boolean(header.querySelector('button[aria-haspopup="menu"]'));
      const hasSidebarToggle = Boolean(header.querySelector('button[aria-label*="sidebar" i]'));
      if (hasWebMenu || hasSidebarToggle || snap.primary.length !== 1 || snap.primary[0].label !== "New Chat") return null;
      const quickChat = snap.sidebar.find((i) => i.label === "Quick Chat");
      return {
        primaryVisible: getComputedStyle(btn).visibility === "visible",
        hasWebMenu,
        primary: snap.primary.map(({ label, quick, group, systemImage, templateImageURL }) => ({ label, quick, group, systemImage, templateImageURL })),
        sidebarQuickChat: quickChat ? { systemImage: quickChat.systemImage, templateImageURL: quickChat.templateImageURL } : null,
        menuLabels: snap.menu.map((i) => i.label),
      };
    })()`);
    expect(nativeEntity).toEqual({
      primaryVisible: true,
      hasWebMenu: false,
      primary: [{
        label: "New Chat",
        quick: true,
        group: "create",
        systemImage: "plus.bubble",
        templateImageURL: `http://127.0.0.1:${server.port}/icons/new-chat-template.png`,
      }],
      sidebarQuickChat: {
        systemImage: "bubble.left",
        templateImageURL: `http://127.0.0.1:${server.port}/icons/quick-chat-template.png`,
      },
      menuLabels: ["New Terminal", "Edit"],
    });

    // Updating or clearing only templateImageURL on an overflow action must republish the merged primary icon.
    await webview.evaluate(`window.__setEntityTemplate("icons/new-chat-alt.png")`);
    const updatedTemplate = await waitFor<string | null>(`(() => {
      const url = window.__toolbarSnapshots?.at(-1)?.primary?.[0]?.templateImageURL;
      return url && url.endsWith("/icons/new-chat-alt.png") ? url : null;
    })()`);
    expect(updatedTemplate).toBe(`http://127.0.0.1:${server.port}/icons/new-chat-alt.png`);

    await webview.evaluate(`window.__setEntityTemplate(undefined)`);
    const clearedTemplate = await waitFor<{ systemImage?: string; hasTemplate: boolean } | null>(`(() => {
      const primary = window.__toolbarSnapshots?.at(-1)?.primary?.[0];
      if (!primary || "templateImageURL" in primary) return null;
      return { systemImage: primary.systemImage, hasTemplate: "templateImageURL" in primary };
    })()`);
    expect(clearedTemplate).toEqual({ systemImage: "plus.bubble", hasTemplate: false });

    // Back to #/form at 390px under native presentation: both the header button and native bridge submit the form.
    await webview.resize(390, 700);
    await webview.evaluate(`location.hash = "#/form"`);
    const restoredForm = await waitFor<{ scope: string; primaryId: string }>(`(() => {
      const snap = window.__toolbarSnapshots?.at(-1);
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Changes");
      if (!snap || !btn || getComputedStyle(btn).visibility !== "visible") return null;
      if (snap.primary.length !== 1 || snap.primary[0].label !== "Save Changes") return null;
      return { scope: snap.scope, primaryId: snap.primary[0].id };
    })()`);

    await webview.evaluate(`[...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Changes").click()`);
    await webview.evaluate(`window.__invokeNative(${JSON.stringify(restoredForm.primaryId)})`);
    expect(await webview.evaluate(`window.__submissions`)).toEqual([
      { form: "item-form", value: "initial" },
      { form: "item-form", value: "initial" },
      { form: "item-form", value: "initial" },
    ]);

    // 2. Navigate to route whose primary label exceeds half of the 390px header while holding native update:
    // native presentation stays active so web sidebar/header chrome does not flash, while the new route's primary stays visible until accepted.
    await webview.evaluate(`window.__holdNextUpdates("all")`);
    await webview.evaluate(`location.hash = "#/long"`);
    await waitFor<boolean>(`window.__pendingUpdateCount() > 0 && [...document.querySelectorAll('header button')].some((el) => el.textContent?.trim() === "Save Very Long Configuration Changes")`);
    const duringPendingAccept = await webview.evaluate(`(() => {
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Very Long Configuration Changes");
      return {
        buttonVisibility: btn ? getComputedStyle(btn).visibility : null,
        hasWebMenu: Boolean(document.querySelector('header button[aria-haspopup="menu"]')),
        hasSidebarHeader: Boolean(document.querySelector('#wapp-sidebar .wapp-sidebar-header')),
        hasSidebarToggle: Boolean(document.querySelector('header button[aria-label*="sidebar" i]')),
      };
    })()`) as {
      buttonVisibility: string | null;
      hasWebMenu: boolean;
      hasSidebarHeader: boolean;
      hasSidebarToggle: boolean;
    };
    expect(duringPendingAccept).toEqual({
      buttonVisibility: "visible",
      hasWebMenu: false,
      hasSidebarHeader: false,
      hasSidebarToggle: false,
    });

    // While the new route update is pending, confirmed sidebar commands remain callable using the still-displayed
    // scope, while previous-route page actions remain rejected.
    const stalePageActionError = await webview.evaluate(`(async () => {
      try {
        await window.__invokeNative(${JSON.stringify(restoredForm.primaryId)}, ${JSON.stringify(restoredForm.scope)});
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    })()`);
    expect(stalePageActionError).toBe("This toolbar action is no longer available.");
    expect(await webview.evaluate(`document.querySelector('#wapp-sidebar')?.inert`)).toBe(true);
    await webview.evaluate(`window.__invokeNative("sidebar:toggle", ${JSON.stringify(restoredForm.scope)})`);
    expect(await waitFor<boolean>(`document.querySelector('#wapp-sidebar')?.inert === false`)).toBe(true);
    await webview.evaluate(`window.__invokeNative("sidebar:toggle", ${JSON.stringify(restoredForm.scope)})`);
    expect(await waitFor<boolean>(`document.querySelector('#wapp-sidebar')?.inert === true`)).toBe(true);

    await webview.evaluate(`(() => { window.__holdNextUpdates(null); window.__flushPendingUpdates(); })()`);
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
      if (snap.primary.length !== 1 || snap.primary[0]?.disabled) return null;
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
    expect(afterNativeInvoke.at(-1)).toEqual({ form: "long-form", value: "long-value" });

    // Implicit Enter submission with multiple text fields still depends on the mounted hidden header submitter.
    await webview.evaluate(`document.querySelector('input[aria-label="Long field"]').focus()`);
    await webview.press("Enter");
    const afterEnter = await waitFor<Array<{ form: string; value: string }>>(`window.__submissions.length === 5 ? window.__submissions : null`);
    expect(afterEnter[4]).toEqual({ form: "long-form", value: "long-value" });

    // Disabled state is enforced on the native entry.
    await webview.evaluate(`window.__setLongDisabled(true)`);
    await waitFor<boolean>(`window.__toolbarSnapshots.at(-1)?.primary?.[0]?.disabled === true`);
    const disabledError = await webview.evaluate(`window.__invokeNative(${JSON.stringify(longCollapsed.primaryIds[0])}, ${JSON.stringify(longCollapsed.scope)}).then(() => null, (e) => String(e))`);
    expect(String(disabledError)).toContain("disabled");
    await webview.evaluate(`window.__setLongDisabled(false)`);
    await waitFor<boolean>(`window.__toolbarSnapshots.at(-1)?.primary?.[0]?.disabled === false`);

    // 3. Expanding width restores the visible web header button while keeping snapshot.primary populated and callable.
    await webview.resize(1200, 700);
    const longExpanded = await waitFor<{
      buttonVisibility: string;
      primaryLabels: string[];
    }>(`(() => {
      const snap = window.__toolbarSnapshots?.at(-1);
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Save Very Long Configuration Changes");
      if (!snap || !btn) return null;
      const buttonVisibility = getComputedStyle(btn).visibility;
      if (buttonVisibility !== "visible") return null;
      return { buttonVisibility, primaryLabels: snap.primary.map((i) => i.label) };
    })()`);
    expect(longExpanded.buttonVisibility).toBe("visible");
    expect(longExpanded.primaryLabels).toEqual(["Save Very Long Configuration Changes"]);

    await webview.evaluate(`window.__invokeNative(${JSON.stringify(longCollapsed.primaryIds[0])}, ${JSON.stringify(longCollapsed.scope)})`);
    expect((await webview.evaluate(`window.__submissions`) as Array<{ form: string; value: string }>).length).toBe(6);

    // 4. Rapid A (#/long) -> B (#/form) -> C (#/create) navigation at 390px:
    // B's confirmed publication must still update presentedScope after B's route effect is disposed,
    // so B's sidebar commands keep working while C is pending and stale A/B page actions remain rejected.
    await webview.resize(390, 700);
    await waitFor<boolean>(`window.innerWidth === 390 && window.__toolbarSnapshots.at(-1)?.scope === ${JSON.stringify(longCollapsed.scope)} && window.__toolbarSnapshots.at(-1)?.sidebar?.some((i) => i.id === "sidebar:toggle" && i.label === "Show sidebar")`);
    await webview.evaluate(`window.__holdNextUpdates("all")`);
    await webview.evaluate(`location.hash = "#/form"`);
    const rapidBScope = await waitFor<string>(`(() => {
      const snap = window.__toolbarSnapshots.at(-1);
      if (!snap || snap.scope === ${JSON.stringify(longCollapsed.scope)} || window.__pendingUpdateCount() === 0) return null;
      return snap.scope;
    })()`);
    await webview.evaluate(`location.hash = "#/create"`);
    await waitFor<boolean>(`[...document.querySelectorAll('header button')].some((el) => el.textContent?.trim() === "Create")`);

    // Release B's held update(s) until C's update starts and is held.
    for (let step = 0; step < 5; step++) {
      const latestScope = await webview.evaluate(`window.__toolbarSnapshots.at(-1)?.scope`) as string;
      if (latestScope !== rapidBScope && (await webview.evaluate(`window.__pendingUpdateCount()`) as number) > 0) break;
      await webview.evaluate(`window.__flushNextPendingUpdate()`);
      await waitFor<boolean>(`window.__pendingUpdateCount() > 0`);
    }
    const pendingCScope = await waitFor<string>(`(() => {
      const snap = window.__toolbarSnapshots.at(-1);
      if (!snap || snap.scope === ${JSON.stringify(rapidBScope)} || window.__pendingUpdateCount() === 0) return null;
      return snap.scope;
    })()`);
    expect(pendingCScope).not.toBe(rapidBScope);

    const staleASidebarError = await webview.evaluate(`window.__invokeNative("sidebar:toggle", ${JSON.stringify(longCollapsed.scope)}).then(() => null, (e) => e instanceof Error ? e.message : String(e))`);
    expect(staleASidebarError).toBe("This toolbar action is no longer available.");
    const staleBPageError = await webview.evaluate(`window.__invokeNative(${JSON.stringify(restoredForm.primaryId)}, ${JSON.stringify(rapidBScope)}).then(() => null, (e) => e instanceof Error ? e.message : String(e))`);
    expect(staleBPageError).toBe("This toolbar action is no longer available.");

    expect(await webview.evaluate(`document.querySelector('#wapp-sidebar')?.inert`)).toBe(true);
    await webview.evaluate(`window.__invokeNative("sidebar:toggle", ${JSON.stringify(rapidBScope)})`);
    expect(await waitFor<boolean>(`document.querySelector('#wapp-sidebar')?.inert === false`)).toBe(true);
    await webview.evaluate(`window.__invokeNative("sidebar:toggle", ${JSON.stringify(rapidBScope)})`);
    expect(await waitFor<boolean>(`document.querySelector('#wapp-sidebar')?.inert === true`)).toBe(true);

    // Release C (#/create): primary stays visible in web header AND published in snapshot.primary,
    // even with empty overflow, and old route's scope is rejected.
    await webview.evaluate(`(() => { window.__holdNextUpdates(null); window.__flushPendingUpdates(); })()`);
    const createState = await waitFor<{
      buttonVisibility: string;
      primaryIds: string[];
      primaryLabels: string[];
      menuLabels: string[];
    }>(`(() => {
      const snap = window.__toolbarSnapshots?.at(-1);
      const header = document.querySelector("header");
      const btn = [...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Create");
      if (!snap || !header || !btn) return null;
      const hasSidebarToggle = Boolean(header.querySelector('button[aria-label*="sidebar" i]'));
      const buttonVisibility = getComputedStyle(btn).visibility;
      if (hasSidebarToggle || buttonVisibility !== "visible" || snap.primary.length !== 1 || snap.primary[0].label !== "Create" || snap.primary[0].disabled || snap.menu.length !== 0) return null;
      return {
        buttonVisibility,
        primaryIds: snap.primary.map((i) => i.id),
        primaryLabels: snap.primary.map((i) => i.label),
        menuLabels: snap.menu.map((i) => i.label),
      };
    })()`);
    expect(createState.buttonVisibility).toBe("visible");
    expect(createState.primaryLabels).toEqual(["Create"]);
    expect(createState.menuLabels).toEqual([]);

    const staleScopeError = await webview.evaluate(`window.__invokeNative(${JSON.stringify(longCollapsed.primaryIds[0])}, ${JSON.stringify(longCollapsed.scope)}).then(() => null, (e) => String(e))`);
    expect(String(staleScopeError)).toContain("no longer available");

    await webview.evaluate(`[...document.querySelectorAll('header button')].find((el) => el.textContent?.trim() === "Create").click()`);
    await webview.evaluate(`window.__invokeNative(${JSON.stringify(createState.primaryIds[0])})`);
    expect(await webview.evaluate(`window.__createdCount`)).toBe(2);
  } finally {
    webview?.close();
    server?.stop(true);
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);
