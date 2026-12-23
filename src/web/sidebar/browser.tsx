import { useLayoutEffect, useRef, type ReactNode } from "react";
import { OverflowIcon } from "../components";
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

export function SidebarBrowser({
  sidebarNavigation: navigation, sidebarHomeTitle = "Home", sidebarFooterAction: action,
  pins, pinTitle, search, runAction, bottom, status, visible, ...tree
}: BrowserProps) {
  const { panel, setPanel, showSection } = navigation;
  const scroll = useRef<HTMLDivElement>(null);
  const focusList = useRef(false);
  const homeScroll = useRef(0);
  const scopeScroll = useRef(0);
  const scope = navigation.scopeId;
  const home = !scope && !tree.searchActive && !panel;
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
    scroll.current.scrollTop = home ? homeScroll.current : panel || tree.searchActive ? 0 : scopeScroll.current;
    if (focusList.current) {
      scroll.current.focus({ preventScroll: true });
      focusList.current = false;
    }
  }, [home, panel, scope, search, tree.searchActive]);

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
        <button type="button" title={`All ${pinTitle.toLowerCase()}`} aria-label={`All ${pinTitle.toLowerCase()}`}
          aria-expanded={panel === "pins"} onClick={(event) => {
            focusList.current = event.detail === 0;
            setPanel(panel === "pins" ? null : "pins");
          }}>
          <OverflowIcon />
        </button>
      </div>
    </nav>}
    {panel || (scope && !tree.searchActive) ? (
      <button type="button" className="wapp-sidebar-back" onClick={() => panel ? setPanel(null) : showSection(null)}>
        {panel ? "‹ Back" : `‹ Back to ${sidebarHomeTitle}`}
      </button>
    ) : null}
    <div ref={scroll} className="wapp-sidebar-scroll" tabIndex={-1} onScroll={(event) => {
      if (home) homeScroll.current = event.currentTarget.scrollTop;
      else if (!panel && !tree.searchActive) scopeScroll.current = event.currentTarget.scrollTop;
    }}>
      {status}
      {panel === "explore" ? <nav className="wapp-explore-list" aria-label="Explore">
        {explore.map((node) => <button type="button" key={node.id} onClick={() => showSection(node.id)}>
          {node.title}<span aria-hidden="true">›</span>
        </button>)}
      </nav> : panel === "pins" ? (
        <SidebarTree {...tree} key="pins" nodes={pins} searchActive={false} showSection={showSection} />
      ) : tree.searchActive && !tree.nodes.length ? (
        <div className="wapp-sidebar-empty">No results</div>
      ) : <SidebarTree {...tree} key={tree.searchActive ? "search" : `section:${scope ?? ""}`} showSection={showSection} />}
    </div>
    {bottom}
    {hasFooter && <nav className="wapp-sidebar-dock" aria-label="Sidebar actions">
      {explore.length > 0 && <button type="button" aria-expanded={panel === "explore"}
        onClick={(event) => {
          focusList.current = event.detail === 0;
          setPanel(panel === "explore" ? null : "explore");
        }}>
        <svg className="wapp-svg" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 5h7l2 3h9v12H3Z" /></svg>
        Explore
      </button>}
      {action && <button type="button" disabled={action.disabled || action.busy} aria-busy={action.busy || undefined}
        title={action.title} onClick={() => runAction(action)}>
        {action.icon === "+" ? <span aria-hidden="true">+</span> : action.icon}{action.label ?? action.title}
      </button>}
    </nav>}
  </>;
}
