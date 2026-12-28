import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SidebarBrowser, splitDockedSidebarNodes } from "../src/web/sidebar/browser";
import type { SidebarNavigation } from "../src/web/sidebar/navigation";
import type { SidebarNode } from "../src/web/sidebar/types";

function createNavigation(nodes: SidebarNode[], scopeId?: string): SidebarNavigation {
  return {
    nodes,
    showSection: () => true,
    selectRoute: () => {},
    panel: null,
    setPanel: () => {},
    reset: () => {},
    resetForHome: () => {},
    detailPinId: undefined,
    searchSummary: undefined,
    explore: [{ type: "section", id: "workspaces", title: "Workspaces", destination: "explore", children: [] }],
    scopeId,
  };
}

describe("sidebar bottom-docked sections", () => {
  const activeSection: SidebarNode = {
    type: "section",
    id: "active-work",
    title: "Chats",
    sectionStyle: "hidden",
    emptyLabel: "All caught up",
    children: [],
  };
  const doneSection: SidebarNode = {
    type: "section",
    id: "done",
    title: "Done",
    badge: "2",
    defaultCollapsed: true,
    dock: "bottom",
    children: [
      { type: "item", id: "chat-1", title: "Finished chat", route: { view: "chat", chatId: "chat-1" } },
    ],
  };

  test("splits bottom-docked non-destination sections only when search is inactive", () => {
    const exploreDocked: SidebarNode = {
      type: "section",
      id: "explore-only",
      title: "Explore only",
      destination: "explore",
      dock: "bottom",
      children: [],
    };
    const itemWithDock: SidebarNode = {
      type: "item",
      id: "item-1",
      title: "Item",
      dock: "bottom",
    };

    const split = splitDockedSidebarNodes([activeSection, itemWithDock, doneSection, exploreDocked], false);
    expect(split.scrollNodes.map((node) => node.id)).toEqual(["active-work", "item-1", "explore-only"]);
    expect(split.dockedNodes.map((node) => node.id)).toEqual(["done"]);

    const searching = splitDockedSidebarNodes([activeSection, doneSection], true);
    expect(searching.scrollNodes.map((node) => node.id)).toEqual(["active-work", "done"]);
    expect(searching.dockedNodes).toEqual([]);
  });

  test("renders docked sections in .wapp-sidebar-docked while preserving the scroll empty state", () => {
    const nodes = [activeSection, doneSection];
    const html = renderToStaticMarkup(
      <SidebarBrowser
        sidebarNavigation={createNavigation(nodes)}
        pins={[]}
        pinTitle="Pinned"
        nodes={nodes}
        route={{ view: "home" }}
        navigate={() => true}
        collapsed={{}}
        toggleCollapsed={() => {}}
        searchActive={false}
        search=""
        searchField={null}
        runAction={() => {}}
        bottom={null}
        visible={true}
      />,
    );

    const scrollIndex = html.indexOf('class="wapp-sidebar-scroll"');
    const emptyIndex = html.indexOf("All caught up");
    const dockedIndex = html.indexOf('class="wapp-sidebar-docked"');
    const doneIndex = html.indexOf(">Done<");
    const dockFooterIndex = html.indexOf('class="wapp-sidebar-dock"');

    expect(scrollIndex).toBeGreaterThan(-1);
    expect(emptyIndex).toBeGreaterThan(scrollIndex);
    expect(dockedIndex).toBeGreaterThan(emptyIndex);
    expect(doneIndex).toBeGreaterThan(dockedIndex);
    expect(dockFooterIndex).toBeGreaterThan(doneIndex);
  });

  test("renders docked sections inside .wapp-sidebar-scroll during search and omits .wapp-sidebar-docked", () => {
    const nodes = [doneSection];
    const html = renderToStaticMarkup(
      <SidebarBrowser
        sidebarNavigation={createNavigation(nodes)}
        pins={[]}
        pinTitle="Pinned"
        nodes={nodes}
        route={{ view: "home" }}
        navigate={() => true}
        collapsed={{}}
        toggleCollapsed={() => {}}
        searchActive={true}
        search="Finished"
        searchField={null}
        runAction={() => {}}
        bottom={null}
        visible={true}
      />,
    );

    expect(html).not.toContain('class="wapp-sidebar-docked"');
    expect(html).toContain("Finished chat");
  });

  test("omits .wapp-sidebar-docked when no section is docked", () => {
    const nodes = [activeSection];
    const html = renderToStaticMarkup(
      <SidebarBrowser
        sidebarNavigation={createNavigation(nodes)}
        pins={[]}
        pinTitle="Pinned"
        nodes={nodes}
        route={{ view: "home" }}
        navigate={() => true}
        collapsed={{}}
        toggleCollapsed={() => {}}
        searchActive={false}
        search=""
        searchField={null}
        runAction={() => {}}
        bottom={null}
        visible={true}
      />,
    );

    expect(html).not.toContain('class="wapp-sidebar-docked"');
    expect(html).toContain("All caught up");
  });
});
