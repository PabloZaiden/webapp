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

test("bottom-docked sidebar sections expand, scroll, navigate, and remain searchable in home and drill-down views", async () => {
  const directory = resolve(".cache/tests", `sidebar-docked-${crypto.randomUUID()}`);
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
  useMemo,
  type SidebarNode,
} from "@pablozaiden/webapp/web";

const DONE_ITEMS: SidebarNode[] = Array.from({ length: 16 }, (_, index) => ({
  type: "item",
  id: \`done-\${index + 1}\`,
  title: \`Finished task \${index + 1}\`,
  route: { view: "item", itemId: \`done-\${index + 1}\` },
}));

const WORKSPACE_DONE: SidebarNode[] = [
  {
    type: "item",
    id: "ws-done-1",
    title: "Archived workspace fix",
    route: { view: "item", itemId: "ws-done-1" },
  },
];

const BASE_NODES: SidebarNode[] = [
  {
    type: "section",
    id: "active-work",
    title: "Chats",
    sectionStyle: "hidden",
    emptyLabel: "All caught up",
    children: [],
  },
  {
    type: "section",
    id: "done",
    title: "Done",
    badge: String(DONE_ITEMS.length),
    defaultCollapsed: true,
    dock: "bottom",
    children: DONE_ITEMS,
  },
  {
    type: "section",
    id: "workspaces",
    title: "Workspaces",
    destination: "explore",
    children: [
      {
        type: "item",
        id: "ws-alpha",
        title: "Alpha",
        drillDown: true,
        route: { view: "workspace", workspaceId: "ws-alpha" },
        children: [
          {
            type: "section",
            id: "ws-alpha:chats",
            title: "Chats",
            sectionStyle: "heading",
            emptyLabel: "No active chats",
            children: [],
          },
          {
            type: "section",
            id: "ws-alpha:done",
            title: "Done",
            badge: String(WORKSPACE_DONE.length),
            defaultCollapsed: true,
            dock: "bottom",
            children: WORKSPACE_DONE,
          },
        ],
      },
    ],
  },
];

function filterNodes(nodes: SidebarNode[], search: string): SidebarNode[] {
  const query = search.trim().toLowerCase();
  if (!query) return nodes;
  return nodes.flatMap((section) => {
    const matches = (section.children ?? []).filter((item) =>
      item.type === "item" && item.title.toLowerCase().includes(query),
    );
    return matches.length ? [{ ...section, children: matches }] : [];
  });
}

function App() {
  const routes = useMemo(() => ({
    home: <Page><div data-testid="route-home">Home</div></Page>,
    workspace: (route: { workspaceId?: string }) => (
      <Page><div data-testid="route-workspace">Workspace {route.workspaceId}</div></Page>
    ),
    item: (route: { itemId?: string }) => (
      <Page><div data-testid="route-item">Item {route.itemId}</div></Page>
    ),
  }), []);
  const sidebar = useMemo(() => ({
    search: true,
    homeTitle: "Chats",
    getNodes: ({ search }: { search: string }) => filterNodes(BASE_NODES, search),
  }), []);

  return (
    <WebAppRoot
      appName="Sidebar Docked Test"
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
      appName: "Sidebar Docked Test",
      title: "Sidebar Docked Test",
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
    webview = new Bun.WebView({ width: 1200, height: 700, ...(backend ? { backend } : {}) });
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

    await waitFor(`Boolean(document.querySelector('[data-testid="route-home"]'))`);

    // 1. Initially collapsed: "All caught up" is visible above "Done", "Done" sits above "Explore",
    //    and neither Done nor the footer dock below it renders horizontal separator borders.
    const initial = await webview.evaluate(`(() => {
      const sidebar = document.querySelector("#wapp-sidebar");
      const emptyEl = [...sidebar.querySelectorAll("div")].find((el) => el.textContent?.trim() === "All caught up");
      const doneBtn = sidebar.querySelector('button[aria-label="Expand Done"]');
      const dockedEl = sidebar.querySelector(".wapp-sidebar-docked");
      const dockEl = sidebar.querySelector(".wapp-sidebar-dock");
      const exploreBtn = [...sidebar.querySelectorAll("nav button")].find((el) => el.textContent?.includes("Explore"));
      return {
        emptyTop: emptyEl?.getBoundingClientRect().top ?? -1,
        doneTop: doneBtn?.getBoundingClientRect().top ?? -1,
        doneBottom: doneBtn?.getBoundingClientRect().bottom ?? -1,
        doneExpanded: doneBtn?.getAttribute("aria-expanded"),
        exploreTop: exploreBtn?.getBoundingClientRect().top ?? -1,
        dockedBorderTop: dockedEl ? getComputedStyle(dockedEl).borderTopWidth : null,
        dockBorderTop: dockEl ? getComputedStyle(dockEl).borderTopWidth : null,
      };
    })()`) as {
      emptyTop: number;
      doneTop: number;
      doneBottom: number;
      doneExpanded: string | null;
      exploreTop: number;
      dockedBorderTop: string | null;
      dockBorderTop: string | null;
    };

    expect(initial.doneExpanded).toBe("false");
    expect(initial.emptyTop).toBeGreaterThan(0);
    expect(initial.doneTop).toBeGreaterThan(initial.emptyTop);
    expect(initial.exploreTop).toBeGreaterThanOrEqual(initial.doneBottom);
    expect(initial.dockedBorderTop).toBe("0px");
    expect(initial.dockBorderTop).toBe("0px");

    // 2. Expanding Done reveals items in a bounded scrollable container while keeping "All caught up" visible,
    //    and clicking an item navigates to its route.
    await webview.evaluate(`document.querySelector('#wapp-sidebar button[aria-label="Expand Done"]')?.click()`);
    const expanded = await waitFor<{
      scrollable: boolean;
      scrolledTo: number;
      emptyVisible: boolean;
      itemCount: number;
    }>(`(() => {
      const sidebar = document.querySelector("#wapp-sidebar");
      const doneBtn = sidebar.querySelector('button[aria-label="Collapse Done"]');
      if (!doneBtn || doneBtn.getAttribute("aria-expanded") !== "true") return null;
      const section = doneBtn.closest("section");
      const items = [...section.querySelectorAll('button:not([aria-expanded])')];
      if (items.length !== 16) return null;
      const scroller = items[0].closest("div[class*='inner']") ?? items[0].parentElement;
      if (!scroller || scroller.scrollHeight <= scroller.clientHeight) return null;
      scroller.scrollTop = scroller.scrollHeight;
      const emptyEl = [...sidebar.querySelectorAll("div")].find((el) => el.textContent?.trim() === "All caught up");
      const emptyRect = emptyEl?.getBoundingClientRect();
      return {
        scrollable: scroller.scrollHeight > scroller.clientHeight,
        scrolledTo: scroller.scrollTop,
        emptyVisible: Boolean(emptyRect && emptyRect.height > 0 && emptyRect.bottom <= doneBtn.getBoundingClientRect().top),
        itemCount: items.length,
      };
    })()`);

    expect(expanded.scrollable).toBe(true);
    expect(expanded.scrolledTo).toBeGreaterThan(0);
    expect(expanded.emptyVisible).toBe(true);
    expect(expanded.itemCount).toBe(16);

    await webview.evaluate(`(() => {
      const item = [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.includes("Finished task 16"));
      item?.click();
    })()`);
    await waitFor(`document.querySelector('[data-testid="route-item"]')?.textContent?.trim() === "Item done-16"`);

    // 3. Searching finds completed items directly and allows selecting them even after collapsing Done.
    await webview.evaluate(`document.querySelector('#wapp-sidebar button[aria-label="Collapse Done"]')?.click()`);
    await waitFor(`document.querySelector('#wapp-sidebar button[aria-label="Expand Done"]')?.getAttribute("aria-expanded") === "false"`);

    await webview.evaluate(`(() => {
      const input = document.querySelector('#wapp-sidebar input[type="search"], #wapp-sidebar input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "Finished task 7");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor(`Boolean([...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.includes("Finished task 7")))`);

    await webview.evaluate(`(() => {
      const item = [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.includes("Finished task 7"));
      item?.click();
    })()`);
    await waitFor(`document.querySelector('[data-testid="route-item"]')?.textContent?.trim() === "Item done-7"`);

    // Clear search and verify drill-down scope also supports expanding and selecting its docked Done section.
    await webview.evaluate(`(() => {
      const input = document.querySelector('#wapp-sidebar input[type="search"], #wapp-sidebar input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor(`Boolean(document.querySelector('#wapp-sidebar button[aria-label="Expand Done"]'))`);

    await webview.evaluate(`(() => {
      const exploreBtn = [...document.querySelectorAll("#wapp-sidebar nav button")].find((el) => el.textContent?.includes("Explore"));
      exploreBtn?.click();
    })()`);
    await waitFor(`Boolean([...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.trim() === "Workspaces"))`);
    await webview.evaluate(`(() => {
      const wsDestination = [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.trim() === "Workspaces");
      wsDestination?.click();
    })()`);
    await waitFor(`Boolean([...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.includes("Alpha")))`);
    await webview.evaluate(`(() => {
      const alpha = [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.includes("Alpha"));
      alpha?.click();
    })()`);
    await waitFor(`document.querySelector('[data-testid="route-workspace"]')?.textContent?.trim() === "Workspace ws-alpha"`);

    await waitFor(`Boolean(document.querySelector('#wapp-sidebar button[aria-label="Expand Done"]'))`);
    await webview.evaluate(`document.querySelector('#wapp-sidebar button[aria-label="Expand Done"]')?.click()`);
    await waitFor(`Boolean([...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.includes("Archived workspace fix")))`);
    await webview.evaluate(`(() => {
      const wsDoneItem = [...document.querySelectorAll("#wapp-sidebar button")].find((el) => el.textContent?.includes("Archived workspace fix"));
      wsDoneItem?.click();
    })()`);
    await waitFor(`document.querySelector('[data-testid="route-item"]')?.textContent?.trim() === "Item ws-done-1"`);

    // 4. Switching directly between two scopes that both have a docked Done section must not
    //    stack an exiting Done section or shift the docked Done header vertically.
    await webview.evaluate(`document.querySelector('#wapp-sidebar button[aria-label="Collapse Done"]')?.click()`);
    await waitFor(`document.querySelector('#wapp-sidebar button[aria-label="Expand Done"]')?.getAttribute("aria-expanded") === "false"`);
    await Bun.sleep(400);

    const transition = await webview.evaluate(`new Promise((resolve) => {
      const sidebar = document.querySelector("#wapp-sidebar");
      const beforeBtn = sidebar.querySelector('.wapp-sidebar-docked button[aria-label="Expand Done"]');
      const beforeTop = beforeBtn.getBoundingClientRect().top;
      let maxSections = sidebar.querySelectorAll(".wapp-sidebar-docked section").length;
      let minTop = beforeTop;
      let maxTop = beforeTop;
      const sample = () => {
        const sections = sidebar.querySelectorAll(".wapp-sidebar-docked section");
        if (sections.length > maxSections) maxSections = sections.length;
        const btn = sidebar.querySelector('.wapp-sidebar-docked button[aria-label="Expand Done"]');
        if (btn) {
          const top = btn.getBoundingClientRect().top;
          if (top < minTop) minTop = top;
          if (top > maxTop) maxTop = top;
        }
      };
      sidebar.querySelector('button[aria-label="Back to Chats"]')?.click();
      const start = performance.now();
      const tick = () => {
        sample();
        if (performance.now() - start < 220) {
          requestAnimationFrame(tick);
        } else {
          const badge = sidebar.querySelector('.wapp-sidebar-docked button[aria-label="Expand Done"] small')?.textContent?.trim() ?? null;
          resolve({ beforeTop, minTop, maxTop, maxSections, badge });
        }
      };
      requestAnimationFrame(tick);
    })`) as {
      beforeTop: number;
      minTop: number;
      maxTop: number;
      maxSections: number;
      badge: string | null;
    };

    expect(transition.badge).toBe("16");
    expect(transition.maxSections).toBe(1);
    expect(Math.abs(transition.minTop - transition.beforeTop)).toBeLessThan(1);
    expect(Math.abs(transition.maxTop - transition.beforeTop)).toBeLessThan(1);
  } finally {
    webview?.close();
    server?.stop(true);
    rmSync(directory, { recursive: true, force: true });
  }
}, 20_000);
