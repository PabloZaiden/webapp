import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { IconButton } from "./components";
import { useHeaderActionsSnapshot } from "./header-actions";
import { HeaderNotifications } from "./header-notifications";
import { HeaderActionBar } from "./header-action-bar";
import { useInertElement, useOverlayLifecycle } from "./overlay";
import { SidebarTree } from "./sidebar-tree";
import { MainContentOverlay } from "./main-content-overlay";
import { routeToHash } from "./routing";
import type { SidebarCollapsedState } from "./sidebar-state";
import type { ActionMenuItem, SidebarAction, SidebarNode, SidebarTab, WebAppRoute } from "./sidebar/types";
import { nativeMenuAction, useNativeToolbar } from "./native-toolbar";
import { useNativeHeaderLayout } from "./native-header-layout";
import { useTheme } from "./theme";
import { RecoverableImage } from "./image-recovery";
import type { HeaderPrimaryAction } from "./root-types";

const EMPTY_PRIMARY_ACTIONS: HeaderPrimaryAction[] = [];
const EMPTY_PRIMARY_SOURCE = {
  subscribe: () => () => {},
  getSnapshot: () => EMPTY_PRIMARY_ACTIONS,
};

function isSidebarShortcutEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable || target.closest("[contenteditable=''], [contenteditable='true']")) {
    return true;
  }
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement;
}

function Icon({ name }: { name: "settings" | "sidebar" | "plus" | "home" | "search" | "bolt" | "chat" | "code" | "refresh" }) {
  const common = { "aria-hidden": true, viewBox: "0 0 24 24", className: "wapp-svg" };
  if (name === "settings") return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.65 1.65 0 0 0 15 19.4a1.65 1.65 0 0 0-1 .6 1.65 1.65 0 0 0-.33 1.82V22a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-.6-1 1.65 1.65 0 0 0-1.82-.33H2a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-.6 1.65 1.65 0 0 0 .33-1.82V2a2 2 0 1 1 4 0v.09A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.14.33.34.64.6 1 .26.36.61.6 1 .6H22a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-2.51.4Z" /></svg>;
  if (name === "sidebar") return <svg {...common}><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M10 5v14" /></svg>;
  if (name === "plus") return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
  if (name === "bolt") return <svg {...common}><path d="m13 2-8 12h7l-1 8 8-12h-7l1-8Z" /></svg>;
  if (name === "chat") return <svg {...common}><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z" /><path d="M8 9h8M8 13h5" /></svg>;
  if (name === "code") return <svg {...common}><path d="M8 8 4 12l4 4M16 8l4 4-4 4M14 4l-4 16" /></svg>;
  if (name === "refresh") return <svg {...common}><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16M3 21v-5h5M3 12A9 9 0 0 1 18.5 5.7L21 8M21 3v5h-5" /></svg>;
  return <svg {...common}><path d="M4 10.5 12 4l8 6.5V20H5v-7h14" /></svg>;
}

function ActionIcon({ icon }: { icon?: ReactNode }) {
  if (icon === "+") return <Icon name="plus" />;
  if (icon === "↯") return <Icon name="bolt" />;
  if (icon === "chat") return <Icon name="chat" />;
  if (icon === "code") return <Icon name="code" />;
  if (!icon) return <Icon name="bolt" />;
  return <>{icon}</>;
}

function sidebarTabInitial(title: string): string {
  return Array.from(title.trim())[0]?.toUpperCase() ?? "?";
}

function normalizeAppIconSource(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (typeof URL !== "undefined" && value instanceof URL) {
    return value.href;
  }
  return undefined;
}

export interface AppShellProps {
  appName: string;
  appIcon?: string | URL;
  homeRoute: WebAppRoute;
  topActions: SidebarAction[];
  sidebarBottomContent?: ReactNode;
  sidebarStatus?: ReactNode;
  mainOverlay?: ReactNode;
  nodes: SidebarNode[];
  route: WebAppRoute;
  navigate: (route: WebAppRoute) => boolean;
  sidebarSearchEnabled: boolean;
  sidebarTabs: SidebarTab[];
  activeSidebarTab?: string;
  onSidebarTabChange: (id: string) => void;
  search: string;
  onSearchChange: (search: string) => void;
  sidebarSearchId: string;
  sidebarSearchInputRef: RefObject<HTMLInputElement | null>;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  sidebarCollapsed: boolean;
  toggleSidebarCollapsed: () => void;
  isMobile: boolean;
  collapsed: SidebarCollapsedState;
  toggleCollapsed: (id: string, isCollapsed: boolean) => void;
  searchActive: boolean;
  effectiveVersion: string;
  headerTitle: ReactNode;
  headerActionLabel: string;
  routeKey: string;
  nativeRouteTransitions?: boolean;
  routeTransitionScopeRef: RefObject<HTMLDivElement | null>;
  view: ReactNode;
}

export function AppShell({
  appName,
  appIcon,
  homeRoute,
  topActions,
  sidebarBottomContent,
  sidebarStatus,
  mainOverlay,
  nodes,
  route,
  navigate,
  sidebarSearchEnabled,
  sidebarTabs,
  activeSidebarTab,
  onSidebarTabChange,
  search,
  onSearchChange,
  sidebarSearchId,
  sidebarSearchInputRef,
  sidebarOpen,
  setSidebarOpen,
  sidebarCollapsed,
  toggleSidebarCollapsed,
  isMobile,
  collapsed,
  toggleCollapsed,
  searchActive,
  effectiveVersion,
  headerTitle,
  headerActionLabel,
  routeKey,
  nativeRouteTransitions = false,
  routeTransitionScopeRef,
  view,
}: AppShellProps) {
  const { primary: primaryHeaderActions, overflow: headerActions = [] } = useHeaderActionsSnapshot();
  const nativePrimarySource = typeof window !== "undefined" && window.webappNativeToolbar
    ? primaryHeaderActions : EMPTY_PRIMARY_SOURCE;
  const primaryActions = useSyncExternalStore(nativePrimarySource.subscribe, nativePrimarySource.getSnapshot, nativePrimarySource.getSnapshot);
  const { preference: theme } = useTheme();
  const mainHeaderRef = useRef<HTMLElement>(null);
  useEffect(() => {
    function handleSidebarShortcut(event: KeyboardEvent) {
      if (
        event.key.toLowerCase() !== "b"
        || event.altKey
        || event.shiftKey
        || event.ctrlKey === event.metaKey
        || event.isComposing
        || event.repeat
        || isSidebarShortcutEditableTarget(event.target)
      ) {
        return;
      }

      event.preventDefault();
      if (!isMobile) {
        toggleSidebarCollapsed();
      }
    }

    document.addEventListener("keydown", handleSidebarShortcut);
    return () => document.removeEventListener("keydown", handleSidebarShortcut);
  }, [isMobile, toggleSidebarCollapsed]);

  const sidebarToggleLabel = sidebarCollapsed ? "Show sidebar" : "Collapse sidebar";
  const appIconSource = normalizeAppIconSource(appIcon);
  const hasAppIcon = Boolean(appIconSource);
  const sidebarTabRefs = useRef(new Map<string, HTMLButtonElement>());
  const closeSidebar = () => setSidebarOpen(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarScrollRef = useRef<HTMLDivElement>(null);
  const activateSidebarTab = (id: string) => {
    sidebarScrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
    onSidebarTabChange(id);
  };
  const nativeLayout = useNativeHeaderLayout(mainHeaderRef, sidebarRef);
  const drawerLayerRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const headerTitleRef = useRef<HTMLHeadingElement>(null);
  const routeViewKey = route.view === "settings" ? "#/settings" : routeKey;
  const suppressNextContentClickRef = useRef(false);
  const drawerOpen = isMobile && sidebarOpen;
  useInertElement(sidebarRef, !drawerOpen && (isMobile || sidebarCollapsed));
  const drawerOverlay = useOverlayLifecycle({
    open: drawerOpen,
    surfaceRef: sidebarRef,
    layerRef: drawerLayerRef,
    initialFocusRef: sidebarRef,
    onEscape: closeSidebar,
    onBackdrop: closeSidebar,
    inertTargets: [mainRef.current],
  });
  const drawerLayerZIndex = drawerOverlay.zIndex ?? 80;
  const navigateFromSidebar = (nextRoute: WebAppRoute) => {
    const selected = routeToHash(nextRoute) === routeToHash(route) || navigate(nextRoute);
    if (selected) {
      closeSidebar();
    }
    return selected;
  };
  const runSidebarHeaderAction = (action: SidebarAction) => {
    if (action.disabled || action.busy) {
      return;
    }
    if (action.onAction) {
      action.onAction();
    } else if (action.route) {
      navigateFromSidebar(action.route);
      return;
    }
    closeSidebar();
  };
  const navigateHome = () => navigateFromSidebar(homeRoute);
  const nativeAppIcon = appIconSource && typeof window !== "undefined" && window.webappNativeToolbar
    ? new URL(appIconSource, window.location.href).href : undefined;
  const overflowById = new Map<string, ActionMenuItem>();
  for (const action of headerActions) {
    if (action.id && !overflowById.has(action.id)) overflowById.set(action.id, action);
  }
  const primaryActionIds = new Set<string>();
  const nativePrimaryActions = primaryActions.map((action, index) => {
    if (action.id) primaryActionIds.add(action.id);
    const overflowMatch = action.id ? overflowById.get(action.id) : undefined;
    const merged: HeaderPrimaryAction = overflowMatch
      ? {
          ...action,
          icon: action.icon ?? overflowMatch.icon,
          systemImage: action.systemImage ?? overflowMatch.systemImage,
          group: action.group ?? overflowMatch.group,
          groupLabel: action.groupLabel ?? overflowMatch.groupLabel,
          quick: action.quick ?? overflowMatch.quick,
        }
      : action;
    return nativeMenuAction(merged, `primary:${action.id ?? action.label}:${index}`);
  });
  const nativeOverflowActions = headerActions
    .filter((action) => !action.id || !primaryActionIds.has(action.id))
    .map((action, index) => nativeMenuAction(action, `menu:${action.id ?? action.label}:${index}`));
  const nativeToolbar = useNativeToolbar(routeKey, theme, {
    sidebarRef,
    sidebar: [
      {
        id: "sidebar:home", label: appName, imageURL: nativeAppIcon,
        systemImage: nativeAppIcon ? undefined : "house",
        disabled: false, active: routeToHash(route) === routeToHash(homeRoute), busy: false, destructive: false,
        invoke: navigateHome,
      },
      ...topActions.map((action, index) => ({
        id: `app:${action.id}:${index}`, label: action.title, systemImage: action.systemImage,
        disabled: action.disabled === true, active: action.active === true,
        busy: action.busy === true, destructive: false,
        invoke: () => runSidebarHeaderAction(action),
      })),
      {
        id: "sidebar:settings", label: "Open settings", systemImage: "gearshape",
        disabled: false, active: route.view === "settings", busy: false, destructive: false,
        invoke: () => navigateFromSidebar({ view: "settings" }),
      },
      {
        id: "sidebar:toggle", label: isMobile ? sidebarOpen ? "Hide sidebar" : "Show sidebar" : sidebarToggleLabel,
        systemImage: "sidebar.left", disabled: false,
        active: isMobile ? sidebarOpen : !sidebarCollapsed, busy: false, destructive: false,
        invoke: () => isMobile ? setSidebarOpen(!sidebarOpen) : toggleSidebarCollapsed(),
      },
    ],
    primary: nativePrimaryActions,
    menu: nativeOverflowActions,
  });
  const handleSidebarTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, tabId: string) => {
    const currentIndex = sidebarTabs.findIndex((tab) => tab.id === tabId);
    if (currentIndex < 0 || sidebarTabs.length < 2) {
      return;
    }

    let nextIndex = currentIndex;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % sidebarTabs.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (currentIndex - 1 + sidebarTabs.length) % sidebarTabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = sidebarTabs.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    const nextTab = sidebarTabs[nextIndex];
    if (nextTab) {
      activateSidebarTab(nextTab.id);
      sidebarTabRefs.current.get(nextTab.id)?.focus();
    }
  };

  return (
    <main
      className={`wapp-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""} ${sidebarOpen ? "sidebar-open" : ""} ${nativeRouteTransitions ? "wapp-native-route-transitions" : ""}`.trim()}
      onPointerDownCapture={() => {
        if (suppressNextContentClickRef.current) {
          suppressNextContentClickRef.current = false;
        }
      }}
      onClickCapture={(event) => {
        if (!suppressNextContentClickRef.current) {
          return;
        }
        suppressNextContentClickRef.current = false;
        if (event.detail !== 0) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <div
        className={`wapp-mobile-drawer-stack${drawerOverlay.mounted ? " wapp-mobile-drawer-stack-mounted" : ""}`}
        style={drawerOverlay.mounted ? { zIndex: drawerLayerZIndex } : undefined}
      >
        {drawerOverlay.mounted ? (
          <div
            ref={drawerLayerRef}
            className={`wapp-mobile-drawer-layer wapp-motion-${drawerOverlay.state}`}
            role="presentation"
            aria-hidden={drawerOpen ? undefined : true}
          >
            <button
              type="button"
              className="wapp-mobile-backdrop"
              tabIndex={drawerOverlay.state === "exit" ? -1 : 0}
              aria-label="Close sidebar"
              aria-hidden={drawerOverlay.state === "exit" ? true : undefined}
              onPointerDown={(event) => {
                suppressNextContentClickRef.current = true;
                drawerOverlay.onBackdropPointerDown(event);
              }}
              onClick={drawerOverlay.onBackdropClick}
            />
          </div>
        ) : null}
        <aside
          ref={sidebarRef}
          id="wapp-sidebar"
          tabIndex={-1}
          style={nativeLayout.sidebar}
          className={`wapp-sidebar${sidebarTabs.length ? " wapp-sidebar-with-tabs" : ""}`}
        >
        {!nativeToolbar.active ? <div className="wapp-sidebar-header">
          <button
            type="button"
            className={`wapp-brand ${hasAppIcon ? "wapp-brand-with-icon" : "wapp-icon-button wapp-sidebar-top-button"}`}
            aria-label={appName}
            title={appName}
            onClick={navigateHome}
          >
            {appIconSource ? <RecoverableImage src={appIconSource} alt="" /> : <Icon name="home" />}
          </button>
          <div className="wapp-sidebar-actions">
            {topActions.length ? (
              <div className="wapp-sidebar-app-actions">
                {topActions.map((action) => (
                  <IconButton
                    key={action.id}
                    className="wapp-sidebar-top-button"
                    title={action.title}
                    aria-label={action.title}
                    disabled={action.disabled || action.busy}
                    active={action.active}
                    aria-pressed={action.active}
                    aria-busy={action.busy || undefined}
                    onClick={() => runSidebarHeaderAction(action)}
                  >
                    <ActionIcon icon={action.icon} />
                  </IconButton>
                ))}
              </div>
            ) : null}
            <div className="wapp-sidebar-fixed-actions">
              <IconButton className="wapp-sidebar-top-button" title="Settings" aria-label="Open settings" active={route.view === "settings"} onClick={() => navigateFromSidebar({ view: "settings" })}><Icon name="settings" /></IconButton>
              {!isMobile ? <IconButton className="wapp-sidebar-top-button" title={sidebarToggleLabel} aria-label={sidebarToggleLabel} aria-expanded={!sidebarCollapsed} aria-controls="wapp-sidebar" onClick={toggleSidebarCollapsed}><Icon name="sidebar" /></IconButton> : null}
            </div>
          </div>
        </div> : null}
        <div ref={sidebarScrollRef} className="wapp-sidebar-scroll">
          {sidebarSearchEnabled ? (
            <div className="wapp-search">
              <label className="sr-only" htmlFor={sidebarSearchId}>Search</label>
              <div className={`wapp-search-input-wrap${search.length > 0 ? " wapp-search-input-wrap--clearable" : ""}`}>
                <input id={sidebarSearchId} ref={sidebarSearchInputRef} value={search} onInput={(event) => onSearchChange(event.currentTarget.value)} placeholder="Search" />
                {search.length > 0 ? (
                  <button
                    type="button"
                    className="wapp-search-clear"
                    aria-label="Clear search"
                    onClick={() => {
                      onSearchChange("");
                      sidebarSearchInputRef.current?.focus();
                    }}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          {sidebarStatus}
          <SidebarTree nodes={nodes} route={route} navigate={navigateFromSidebar} collapsed={collapsed} toggleCollapsed={toggleCollapsed} searchActive={searchActive} />
        </div>
        {sidebarBottomContent != null && sidebarBottomContent !== false ? (
          <div className="wapp-sidebar-bottom-content">{sidebarBottomContent}</div>
        ) : null}
        <div className="wapp-sidebar-footer">v{effectiveVersion}<button type="button" aria-label="Reload" onClick={() => window.location.reload()}><Icon name="refresh" /></button></div>
        {sidebarTabs.length ? (
          <nav className="wapp-sidebar-tabs" aria-label="Sidebar sections">
            <div className={`wapp-sidebar-tabs-list${sidebarTabs.length > 5 ? " scrollable" : ""}`} role="tablist">
              {sidebarTabs.map((tab) => {
                const generatedIcon = tab.icon === undefined;
                const icon = generatedIcon ? sidebarTabInitial(tab.title) : tab.icon;
                const hasIcon = icon !== null && icon !== undefined && icon !== false && icon !== "";
                const visibleLabel = tab.label ?? (hasIcon ? undefined : tab.title);
                const isActive = activeSidebarTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-label={tab.title}
                    aria-selected={isActive}
                    tabIndex={isActive ? 0 : -1}
                    className={`wapp-sidebar-tab${isActive ? " active" : ""}`}
                    title={tab.title}
                    ref={(element) => {
                      if (element) {
                        sidebarTabRefs.current.set(tab.id, element);
                      } else {
                        sidebarTabRefs.current.delete(tab.id);
                      }
                    }}
                    onClick={() => activateSidebarTab(tab.id)}
                    onKeyDown={(event) => handleSidebarTabKeyDown(event, tab.id)}
                  >
                    {hasIcon ? <span className={`wapp-sidebar-tab-icon${generatedIcon ? " initial" : ""}`} aria-hidden="true">{icon}</span> : null}
                    {visibleLabel ? <span className="wapp-sidebar-tab-label">{visibleLabel}</span> : null}
                  </button>
                );
              })}
            </div>
          </nav>
        ) : null}
        </aside>
      </div>
      <section ref={mainRef} className="wapp-main">
        <header ref={mainHeaderRef} className="wapp-main-header" style={nativeLayout.header}>
          <div className="wapp-main-header-title">
            {!nativeToolbar.active && isMobile ? <IconButton className="wapp-sidebar-top-button" style={!drawerOpen && drawerOverlay.mounted ? { zIndex: drawerLayerZIndex } : undefined} aria-label="Show sidebar" title="Show sidebar" aria-expanded={sidebarOpen} aria-controls="wapp-sidebar" onClick={() => setSidebarOpen(true)}><Icon name="sidebar" /></IconButton> : !nativeToolbar.active && sidebarCollapsed ? <IconButton className="wapp-sidebar-top-button" aria-label={sidebarToggleLabel} title={sidebarToggleLabel} aria-expanded={!sidebarCollapsed} aria-controls="wapp-sidebar" onClick={toggleSidebarCollapsed}><Icon name="sidebar" /></IconButton> : null}
            <h1 ref={headerTitleRef} tabIndex={-1} key={routeViewKey} className="wapp-route-fade">{headerTitle}</h1>
          </div>
          <HeaderNotifications focusFallbackRef={headerTitleRef} />
          <HeaderActionBar key={routeKey} primary={primaryHeaderActions} overflow={headerActions} headerRef={mainHeaderRef} ariaLabel={`Actions for ${headerActionLabel}`} nativePresentation={nativeToolbar.active} nativePrimaryPresented={nativeToolbar.primaryPresented} />
        </header>
        <div ref={routeTransitionScopeRef} className="wapp-main-content">
          <div key={routeViewKey} className="wapp-route-view">
            {view}
          </div>
        </div>
        {mainOverlay != null ? <MainContentOverlay mainRef={mainRef}>{mainOverlay}</MainContentOverlay> : null}
      </section>
    </main>
  );
}
