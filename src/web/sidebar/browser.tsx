import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { OverflowIcon } from "../components";
import { isTopmostOverlayElement, MenuOwner, ownedMenus } from "../overlay";
import { routeMatches } from "../routing";
import { SidebarTree, type SidebarTreeProps } from "../sidebar-tree";
import type { SidebarNavigation } from "./navigation";
import type { SidebarAction, SidebarNode } from "./types";

export interface SidebarBrowserProps {
  sidebarNavigation: SidebarNavigation;
  sidebarHomeTitle?: string;
  sidebarFooterAction?: SidebarAction;
  pins: SidebarNode[];
  pinTitle: string;
}

type BrowserProps = SidebarBrowserProps & Omit<SidebarTreeProps, "showSection"> & {
  search: string;
  runAction: (action: SidebarAction) => void;
  bottom: ReactNode;
  status?: ReactNode;
  visible: boolean;
};

function groupPins(pins: SidebarNode[]): SidebarNode[] {
  if (!pins.some((pin) => pin.pinGroup)) return pins;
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
    id: `pins:${title}`, type: "section", sectionStyle: "label", title, children,
  }));
}

function Chevron() {
  return <svg className="wapp-svg wapp-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>;
}

export function SidebarBrowser({
  sidebarNavigation: navigation, sidebarHomeTitle = "Home", sidebarFooterAction: action,
  pins, pinTitle, search, runAction, bottom, status, visible, ...tree
}: BrowserProps) {
  const { panel, setPanel, showSection, searchSummary } = navigation;
  const scroll = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const pinTrigger = useRef<HTMLButtonElement>(null);
  const exploreTrigger = useRef<HTMLButtonElement>(null);
  const homeScroll = useRef(0);
  const scopeScroll = useRef(0);
  const scope = navigation.scopeId;
  const home = !scope && !tree.searchActive;
  const shortcuts = pins.filter((node) => node.pinIcon != null && !node.onActivate).slice(0, 7);
  const explore = navigation.explore;
  const menu = panel === "explore" ? explore : pins;
  const hasFooter = explore.length > 0 || action;

  useLayoutEffect(() => setPanel(null), [search, scope, visible, setPanel]);
  useLayoutEffect(() => {
    if (panel && !menu.length) setPanel(null);
  }, [panel, menu.length, setPanel]);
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
    {pins.length > 0 && <nav className="wapp-pin-shelf" aria-label={pinTitle}>
      <div>{pinTitle}<span>{pins.length}</span></div>
      <div>
        {shortcuts.map((node) => (
          <button key={node.id} type="button" title={node.title} aria-label={node.title}
            aria-current={routeMatches(node.route, tree.route) ? "page" : undefined}
            onClick={() => node.route && tree.navigate(node.route)}>
            {node.pinIcon}
          </button>
        ))}
        <button ref={pinTrigger} type="button" title={`All ${pinTitle.toLowerCase()}`} aria-label={`All ${pinTitle.toLowerCase()}`}
          aria-expanded={panel === "pins"} onClick={() => setPanel(panel === "pins" ? null : "pins")}>
          <OverflowIcon />
        </button>
      </div>
    </nav>}
    <div className="wapp-sidebar-body">
      {scope && !tree.searchActive && (
        <button type="button" className="wapp-sidebar-back" onClick={() => showSection(null)}>
          <Chevron />Back to {sidebarHomeTitle}
        </button>
      )}
      <div ref={scroll} className="wapp-sidebar-scroll" tabIndex={-1} onScroll={(event) => {
        if (home) homeScroll.current = event.currentTarget.scrollTop;
        else if (!tree.searchActive) scopeScroll.current = event.currentTarget.scrollTop;
      }}>
        {status}
        {tree.searchActive && !tree.nodes.length ? (
          <div className="wapp-sidebar-empty">No results</div>
        ) : <MenuOwner.Provider value={scroll}>
          <SidebarTree {...tree} key={tree.searchActive ? "search" : `section:${scope ?? ""}`} showSection={showSection} />
        </MenuOwner.Provider>}
        {searchSummary && <button type="button" className="wapp-sidebar-summary" onClick={() => showSection(null)}>
          {searchSummary.sectionIcon}{searchSummary.title}<span>{searchSummary.badge}</span>
        </button>}
      </div>
      {bottom}
      {panel && <div ref={popover} tabIndex={-1} role="region" aria-label={panel === "pins" ? pinTitle : "Explore"}
        className={`wapp-sidebar-popover wapp-sidebar-${panel}`}>
        {panel === "explore" ? <nav className="wapp-explore-list" aria-label="Explore">
          {explore.map((node) => <button type="button" key={node.id} className={node.separated ? "separated" : undefined}
            onClick={() => showSection(node.id)}>
            {node.sectionIcon}{node.title}<Chevron />
          </button>)}
        </nav> : <MenuOwner.Provider value={popover}>
          <SidebarTree {...tree} nodes={groupPins(pins)} searchActive={false} showSection={showSection} />
        </MenuOwner.Provider>}
      </div>}
    </div>
    {hasFooter && <nav className="wapp-sidebar-dock" aria-label="Sidebar actions">
      {explore.length > 0 && <button ref={exploreTrigger} type="button" aria-expanded={panel === "explore"}
        onClick={() => setPanel(panel === "explore" ? null : "explore")}>
        <svg className="wapp-svg" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 5h7l2 3h9v12H3Z" /></svg>
        Explore<Chevron />
      </button>}
      {action && <button type="button" disabled={action.disabled || action.busy} aria-busy={action.busy || undefined}
        title={action.title} onClick={() => runAction(action)}>
        {action.icon === "+" ? <svg className="wapp-svg" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v16M4 12h16" /></svg> : action.icon}{action.label ?? action.title}
      </button>}
    </nav>}
  </>;
}
