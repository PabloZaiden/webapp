import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FocusPreservingButton } from "../components/focus-preserving-button";
import { isTopmostOverlayElement, MenuOwner, ownedMenus } from "../overlay";
import { routeMatches, routeToHash } from "../routing";
import { SidebarTree, type SidebarTreeProps } from "../sidebar-tree";
import type { SidebarNavigation } from "./navigation";
import type { SidebarAction, SidebarNode } from "./types";

export interface SidebarBrowserProps {
  sidebarNavigation: SidebarNavigation;
  sidebarHomeTitle?: string;
  sidebarFooterAction?: SidebarAction;
  pins: SidebarNode[];
  pinTitle: string;
  pinEditor?: {
    items: SidebarNode[];
    ids: Set<string>;
    ready: boolean;
    pin: (node: SidebarNode) => void;
    unpin: (id: string) => void;
  };
}

type BrowserProps = SidebarBrowserProps & Omit<SidebarTreeProps, "showSection"> & {
  search: string;
  searchField: ReactNode;
  runAction: (action: SidebarAction) => void;
  bottom: ReactNode;
  status?: ReactNode;
  visible: boolean;
};

function groupPins(pins: SidebarNode[]): SidebarNode[] {
  const groups = new Map<string, SidebarNode[]>();
  const other = pins.filter((pin) => !pin.pinGroup);
  if (other.length) groups.set("Other pins", other);
  for (const pin of pins) {
    const title = pin.pinGroup;
    if (!title) continue;
    const group = groups.get(title) ?? [];
    group.push(pin);
    groups.set(title, group);
  }
  return Array.from(groups, ([title, children]) => ({
    id: `pins:${title}`, type: "section", sectionStyle: "heading", title, children,
    sectionIcon: children[0]?.pinGroupIcon,
  }));
}

function PinIcon({ filled }: { filled: boolean }) {
  return <svg className="wapp-svg" aria-hidden="true" viewBox="0 0 24 24">
    <path fill={filled ? "currentColor" : "none"} d="M14 3 21 10l-3.5.5-4.4 4.4-.6 4.6-8-8 4.6-.6 4.4-4.4Z M8.5 15.5 3 21" />
  </svg>;
}

function PinPanel({ pins, pinTitle, pinEditor, children }: Pick<SidebarBrowserProps, "pins" | "pinTitle" | "pinEditor"> & { children: ReactNode }) {
  const [editing, setEditing] = useState(!pins.length);
  // Different branches can expose the same destination under separate pin IDs.
  const choices = new Map<string, SidebarNode>();
  if (pinEditor) {
    for (const item of pinEditor.items) {
      if (item.hidePin || item.onActivate || !item.route) continue;
      const key = routeToHash(item.route);
      if (!choices.has(key) || pinEditor.ids.has(item.pinId ?? item.id)) choices.set(key, item);
    }
  }
  const items = [...choices.values()];
  const edit = editing && pinEditor && items.length > 0;
  return <>
    <div className="wapp-sidebar-section-title">
      <div className="wapp-sidebar-section-label"><PinIcon filled={false} />{edit ? "Edit pins" : pinTitle}</div>
      {items.length > 0 && <button type="button" className="wapp-sidebar-action"
        onClick={() => setEditing(!edit)}>{edit ? "Done" : "Edit"}</button>}
    </div>
    {edit ? groupPins(items).map((group) => <section key={group.id}>
      {group.children?.[0]?.pinGroup && <div className="wapp-sidebar-section-title">
        <div className="wapp-sidebar-section-label">{group.sectionIcon}{group.title}</div>
      </div>}
      {group.children?.map((item) => {
        const id = item.pinId ?? item.id;
        const pinned = pinEditor.ids.has(id);
        return <button key={id} type="button" className="wapp-sidebar-item wapp-pin-choice"
          aria-pressed={pinned} disabled={!pinEditor.ready}
          onClick={() => pinned ? pinEditor.unpin(id) : pinEditor.pin(item)}>
          {item.pinIcon}
          <span><strong>{item.title}</strong>{item.subtitle && <small>{item.subtitle}</small>}</span>
          <PinIcon filled={pinned} />
        </button>;
      })}
    </section>) : pins.length ? children : <div className="wapp-sidebar-empty">No pins</div>}
  </>;
}

function Chevron() {
  return <svg className="wapp-svg wapp-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>;
}

export function splitDockedSidebarNodes(nodes: SidebarNode[], searchActive: boolean): {
  scrollNodes: SidebarNode[];
  dockedNodes: SidebarNode[];
} {
  if (searchActive) {
    return { scrollNodes: nodes, dockedNodes: [] };
  }
  const scrollNodes: SidebarNode[] = [];
  const dockedNodes: SidebarNode[] = [];
  for (const node of nodes) {
    if (node.type === "section" && node.dock === "bottom" && !node.destination) {
      dockedNodes.push(node);
    } else {
      scrollNodes.push(node);
    }
  }
  return { scrollNodes, dockedNodes };
}

export function SidebarBrowser({
  sidebarNavigation: navigation, sidebarHomeTitle = "Home", sidebarFooterAction: action,
  pins, pinTitle, pinEditor, search, searchField, runAction, bottom, status, visible, ...tree
}: BrowserProps) {
  const { panel, setPanel, showSection, searchSummary } = navigation;
  const scroll = useRef<HTMLDivElement>(null);
  const docked = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const pinTrigger = useRef<HTMLButtonElement>(null);
  const exploreTrigger = useRef<HTMLButtonElement>(null);
  const homeScroll = useRef(0);
  const scopeScroll = useRef(0);
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const scope = navigation.scopeId;
  const routeKey = routeToHash(tree.route);
  const home = !scope && !tree.searchActive;
  const { scrollNodes, dockedNodes } = splitDockedSidebarNodes(tree.nodes, tree.searchActive);
  const shortcuts = pins.filter((node) => node.pinIcon != null && !node.onActivate)
    .sort((a, b) => Number(!!b.pinPriority) - Number(!!a.pinPriority)).slice(0, 6);
  const overflow = pins.length - shortcuts.length;
  const pinLabel = pins.length ? `All ${pinTitle.toLowerCase()}` : "Add pins";
  const explore = navigation.explore;
  const hasFooter = explore.length > 0 || action;

  useEffect(() => setOpenSwipeId(null), [routeKey, tree.searchActive, scope]);
  useLayoutEffect(() => setPanel(null), [search, scope, visible, setPanel]);
  useLayoutEffect(() => {
    if ((panel === "explore" && !explore.length) || (panel === "pins" && !pinEditor)) setPanel(null);
  }, [panel, explore.length, pinEditor, setPanel]);
  useLayoutEffect(() => { scopeScroll.current = 0; }, [scope]);
  useLayoutEffect(() => {
    if (!scroll.current) return;
    scroll.current.scrollTop = home ? homeScroll.current : tree.searchActive ? 0 : scopeScroll.current;
  }, [home, scope, search, tree.searchActive]);

  // Keep the popup within the drawer's focus boundary. Row menus portal to the body.
  useEffect(() => {
    if (!panel || !popover.current) return;
    const surface = popover.current;
    const trigger = panel === "pins" ? pinTrigger.current : exploreTrigger.current;
    surface.focus({ preventScroll: true });
    function dismiss(event: Event) {
      const target = event.target;
      if (!(target instanceof Element) || surface.contains(target) || trigger?.contains(target)
        || ownedMenus(surface).some((menu) => menu.contains(target))) return;
      setPanel(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || isTopmostOverlayElement(surface) === false
        || ownedMenus(surface).length) return;
      event.preventDefault();
      setPanel(null);
      trigger?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [panel, setPanel]);

  return <>
    {(searchField || pinEditor) && <div className={`wapp-sidebar-tools${shortcuts.length ? " has-shortcuts" : ""}`}>
      {searchField}
      {pinEditor && <nav className="wapp-pin-shelf" aria-label={pinTitle}>
        {shortcuts.length > 0 && <div className="wapp-pin-shortcuts">
          {shortcuts.map((node) => {
            const openDetail = navigation.detailPinId === (node.pinId ?? node.id);
            const current = routeMatches(node.route, tree.route) && (!node.drillDown || openDetail);
            return <button key={node.id} type="button" title={node.title} aria-label={node.title}
              aria-current={current ? "page" : undefined}
              onClick={() => {
                if (!node.route) return;
                if (openDetail) navigation.reset();
                else tree.navigate(node.route);
              }}>
              {node.pinIcon}
            </button>;
          })}
        </div>}
        <FocusPreservingButton ref={pinTrigger} className={`wapp-pin-trigger${pins.length ? " filled" : ""}`} title={pinLabel} aria-label={pinLabel}
          aria-expanded={panel === "pins"} onClick={(event) => {
            if (panel === "pins" && popover.current?.contains(document.activeElement)) {
              event.currentTarget.focus({ preventScroll: true });
            }
            setPanel(panel === "pins" ? null : "pins");
          }}>
          <PinIcon filled={!!pins.length} />
          {overflow > 0 && <span>+{overflow}</span>}
        </FocusPreservingButton>
      </nav>}
    </div>}
    <div className="wapp-sidebar-body">
      <div ref={scroll} className="wapp-sidebar-scroll" tabIndex={-1} onScroll={(event) => {
        if (home) homeScroll.current = event.currentTarget.scrollTop;
        else if (!tree.searchActive) scopeScroll.current = event.currentTarget.scrollTop;
      }}>
        {panel !== "pins" && status}
        <div className={`wapp-sidebar-page${home ? " is-home" : ""}`} key={tree.searchActive ? "search" : `section:${scope ?? ""}`}>
          {tree.searchActive && !tree.nodes.length ? (
            <div className="wapp-sidebar-empty">No results</div>
          ) : <MenuOwner.Provider value={scroll}>
            <SidebarTree {...tree} nodes={scrollNodes} openSwipeId={openSwipeId} onOpenSwipeIdChange={setOpenSwipeId} showSection={showSection}
              back={scope && !tree.searchActive && <button type="button" className="wapp-sidebar-back"
                aria-label={`Back to ${sidebarHomeTitle}`} onClick={() => showSection(null)}><Chevron /></button>} />
          </MenuOwner.Provider>}
          {searchSummary && <button type="button" className="wapp-sidebar-summary" onClick={() => showSection(null)}>
            {searchSummary.sectionIcon}{searchSummary.title}<span>{searchSummary.badge}</span>
          </button>}
        </div>
      </div>
      {dockedNodes.length > 0 && <div ref={docked} className="wapp-sidebar-docked">
        <MenuOwner.Provider value={docked}>
          <SidebarTree key={`section:${scope ?? ""}`} {...tree} nodes={dockedNodes} openSwipeId={openSwipeId} onOpenSwipeIdChange={setOpenSwipeId} showSection={showSection} />
        </MenuOwner.Provider>
      </div>}
      {bottom}
      {panel && <div key={panel} ref={popover} tabIndex={-1} role="region" aria-label={panel === "pins" ? pinTitle : "Explore"}
        className={`wapp-sidebar-popover wapp-sidebar-${panel}`}>
        {panel === "explore" ? <nav className="wapp-explore-list" aria-label="Explore">
          {explore.map((node) => <button type="button" key={node.id} className={node.separated ? "separated" : undefined}
            onClick={() => showSection(node.id)}>
            {node.sectionIcon}{node.title}<Chevron />
          </button>)}
        </nav> : <MenuOwner.Provider value={popover}>
          {status}
          <PinPanel pins={pins} pinTitle={pinTitle} pinEditor={pinEditor}>
            <SidebarTree {...tree} nodes={pins.some((pin) => pin.pinGroup) ? groupPins(pins) : pins}
              pinned searchActive={false} showSection={showSection} />
          </PinPanel>
        </MenuOwner.Provider>}
      </div>}
    </div>
    {hasFooter && <nav className="wapp-sidebar-dock" aria-label="Sidebar actions">
      {explore.length > 0 && <button ref={exploreTrigger} type="button" aria-expanded={panel === "explore"}
        onClick={() => setPanel(panel === "explore" ? null : "explore")}>
        <svg className="wapp-svg" aria-hidden="true" viewBox="0 0 24 24"><path d="M2 6Q2 4 4 4H9L12 7H20Q22 7 22 9V18Q22 20 20 20H4Q2 20 2 18Z" /></svg>
        <span>Explore</span><Chevron />
      </button>}
      {action && <button type="button" disabled={action.disabled || action.busy} aria-busy={action.busy || undefined}
        title={action.title} onClick={() => runAction(action)}>
        {action.icon === "+" ? <svg className="wapp-svg" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v16M4 12h16" /></svg> : action.icon}<span>{action.label ?? action.title}</span>
      </button>}
    </nav>}
  </>;
}
