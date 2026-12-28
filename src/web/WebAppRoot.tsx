import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type ForwardedRef, type ReactNode } from "react";
import { AppShell } from "./app-shell";
import { getWebAppClientVersion } from "./api-client";
import { Button, EmptyState, ErrorState, Panel } from "./components";
import { useMobileBreakpoint, useMobileSidebarSwipe, useMobileViewportHeight } from "./mobile-hooks";
import { routeMatches, routeToHash, useRoute } from "./routing";
import { flattenSidebarItems, useSidebarCollapsedState, useSidebarDesktopCollapsedState, useSidebarPins } from "./sidebar-state";
import { useSidebarNavigation } from "./sidebar/navigation";
import { SettingsView } from "./settings/settings-view";
import type { HeaderContext, WebAppRootController, WebAppRootProps } from "./root-types";
import type { ActionMenuItem, SidebarNode, SidebarNodeSnapshot } from "./sidebar/types";
import { HeaderActionsProvider } from "./header-actions";
import { ThemeProvider } from "./theme";
import { AppearanceProvider } from "./appearance";
import { UnsavedChangesProvider } from "./unsaved-changes";
import { setLogLevel } from "./logger";
import { refreshWebAppRuntime, useWebAppRuntime, type WebAppRuntimeSnapshot } from "./runtime";

export { replaceHashRoute, replaceWebAppRoute, routeToHash } from "./routing";
export type {
  HeaderActionSet,
  HeaderContext,
  SettingsAction,
  SettingsRow,
  SettingsRowContentPlacement,
  SettingsSection,
  WebAppRootController,
  WebAppRootProps,
} from "./root-types";

function sidebarNodeKey(node: SidebarNode): string {
  return node.pinId ?? node.id;
}

function uniqueSidebarItems(nodes: SidebarNode[]): SidebarNode[] {
  const itemsById = new Map<string, SidebarNode>();
  for (const node of flattenSidebarItems(nodes)) {
    const key = sidebarNodeKey(node);
    if (!itemsById.has(key)) {
      itemsById.set(key, node);
    }
  }
  return [...itemsById.values()];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSidebarNodeSnapshot(value: unknown): value is SidebarNodeSnapshot {
  return isRecord(value)
    && Array.isArray(value["nodes"])
    && typeof value["ready"] === "boolean";
}

function normalizeSidebarNodeSnapshot(value: SidebarNode[] | SidebarNodeSnapshot): SidebarNodeSnapshot {
  if (Array.isArray(value)) {
    return { nodes: value, ready: true };
  }
  if (isSidebarNodeSnapshot(value)) {
    return value;
  }
  throw new TypeError("sidebar.getNodes must return SidebarNode[] or { nodes, ready }.");
}

function WebAppRootContent({
  appName,
  appIcon,
  homeRoute,
  appearance,
  sidebar,
  routes,
  mainOverlay,
  mainFooter,
  header,
  onRouteChange,
  settings,
  version,
  runtime,
  loading,
  error,
  refresh,
  controllerRef,
}: WebAppRootProps & {
  runtime: WebAppRuntimeSnapshot;
  loading: boolean;
  error?: Error;
  refresh: () => Promise<void>;
  controllerRef: ForwardedRef<WebAppRootController>;
}) {
  const isMobile = useMobileBreakpoint();
  useMobileViewportHeight(isMobile);
  const routeTransitionScopeRef = useRef<HTMLDivElement>(null);
  const { route, selectedRoute, navigate } = useRoute(homeRoute, routeTransitionScopeRef);
  const sidebarSearchEnabled = sidebar.search !== false;
  const [search, setSearch] = useState("");
  const sidebarSearchId = useId();
  const sidebarSearchInputRef = useRef<HTMLInputElement>(null);
  const [sidebarSearchFocusRequested, setSidebarSearchFocusRequested] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const {
    collapsed: sidebarCollapsed,
    setCollapsed: setDesktopSidebarCollapsed,
    toggleCollapsed: toggleDesktopSidebarCollapsed,
  } = useSidebarDesktopCollapsedState(appName);
  const sidebarOpen = isMobile && mobileSidebarOpen;
  const sidebarTreeState = useSidebarCollapsedState(appName);
  const setSidebarOpen = useCallback((open: boolean) => {
    if (isMobile) {
      setMobileSidebarOpen(open);
    }
  }, [isMobile]);
  useMobileSidebarSwipe(isMobile, sidebarOpen, setSidebarOpen);
  const openSidebar = useCallback(() => {
    if (isMobile) {
      setMobileSidebarOpen(true);
    } else {
      setDesktopSidebarCollapsed(false);
    }
  }, [isMobile, setDesktopSidebarCollapsed]);
  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [isMobile]);
  const focusSidebarSearch = useCallback(() => {
    if (!sidebarSearchEnabled) {
      return;
    }
    setSidebarSearchFocusRequested(true);
    openSidebar();
  }, [openSidebar, sidebarSearchEnabled]);
  const toggleSidebarCollapsed = useCallback(() => {
    if (!isMobile) {
      toggleDesktopSidebarCollapsed();
    }
  }, [isMobile, toggleDesktopSidebarCollapsed]);
  const normalizedSidebarSearch = sidebarSearchEnabled ? search.trim() : "";
  const sidebarSearchActive = normalizedSidebarSearch.length > 0;
  const pinningEnabled = sidebar.pinning !== false;
  const baseSnapshot = useMemo(
    () => normalizeSidebarNodeSnapshot(sidebar.getNodes({ search: "" })),
    [sidebar],
  );
  const filteredSnapshot = useMemo(
    () => normalizedSidebarSearch ? normalizeSidebarNodeSnapshot(sidebar.getNodes({ search: normalizedSidebarSearch })) : baseSnapshot,
    [baseSnapshot, normalizedSidebarSearch, sidebar],
  );
  const allBaseItems = useMemo(() => uniqueSidebarItems(baseSnapshot.nodes), [baseSnapshot]);
  const allPinnableItems = useMemo(
    () => allBaseItems.filter((node) => node.pinnable && node.route),
    [allBaseItems],
  );
  const frameworkReady = runtime.ready && !loading && !error;
  const pinningSnapshotReady = pinningEnabled
    && frameworkReady
    && baseSnapshot.ready;
  const sidebarPins = useSidebarPins(
    appName,
    sidebar.pinning ? sidebar.pinning.storageKey : undefined,
    { enabled: pinningEnabled && frameworkReady, ready: pinningSnapshotReady, nodes: allPinnableItems, provider: sidebar.pinning ? sidebar.pinning.provider : undefined },
  );
  const { ready: sidebarPinsReady, pinIds: sidebarPinIds, pin: pinSidebarNode, unpin: unpinSidebarNode } = sidebarPins;
  const pinningActionFor = useCallback((node: SidebarNode, snapshotReady = pinningSnapshotReady): ActionMenuItem | undefined => {
    if (!snapshotReady || !sidebarPinsReady || !pinningEnabled || !node.pinnable || !node.route) return undefined;
    const id = node.pinId ?? node.id;
    const pinned = sidebarPinIds.has(id);
    if (node.hidePin && !pinned) return undefined;
    return pinned
      ? { id: "unpin", label: "Unpin from sidebar", systemImage: "pin.slash", group: "manage", groupLabel: "Manage", onAction: () => unpinSidebarNode(id) }
      : { id: "pin", label: "Pin to sidebar", systemImage: "pin", group: "manage", groupLabel: "Manage", onAction: () => pinSidebarNode(node) };
  }, [pinSidebarNode, pinningEnabled, pinningSnapshotReady, sidebarPinIds, sidebarPinsReady, unpinSidebarNode]);
  const addPinningAction = useCallback((node: SidebarNode, snapshotReady: boolean): SidebarNode => {
    const pinAction = pinningActionFor(node, snapshotReady);
    if (!pinAction) return node;
    const appendPinningAction = (actions: ActionMenuItem[]) => [
      ...actions.filter((action) => action.id !== "pin" && action.id !== "unpin"),
      pinAction,
    ];
    return {
      ...node,
      actions: appendPinningAction(node.actions ?? []),
      ...(node.contextActions !== undefined ? { contextActions: appendPinningAction(node.contextActions) } : {}),
    };
  }, [pinningActionFor]);
  const augmentPinningActions = useCallback((inputNodes: SidebarNode[], snapshotReady: boolean): SidebarNode[] => inputNodes.map((node) => {
    const children = node.children ? augmentPinningActions(node.children, snapshotReady) : undefined;
    return addPinningAction({
      ...node,
      ...(children ? { children } : {}),
    }, snapshotReady);
  }), [addPinningAction]);
  const pins = useMemo(() => {
    if (!pinningEnabled || !sidebarPins.pins.length) return [];
    const sources = new Map(allPinnableItems.map((node) => [sidebarNodeKey(node), node]));
    return sidebarPins.pins.flatMap(({ id }) => {
      const source = sources.get(id);
      return source && !source.hidePin
        ? [{ ...addPinningAction(source, pinningSnapshotReady), id: `pinned:${id}`, pinId: id, children: undefined }]
        : [];
    });
  }, [addPinningAction, allPinnableItems, pinningEnabled, pinningSnapshotReady, sidebarPins.pins]);
  const navigation = useSidebarNavigation({
    snapshot: baseSnapshot, items: allBaseItems, route: selectedRoute, navigate, setSearch,
    results: sidebarSearchActive ? filteredSnapshot.nodes : undefined,
  });
  const nodes = augmentPinningActions(navigation.nodes, pinningSnapshotReady && filteredSnapshot.ready);

  useEffect(() => {
    onRouteChange?.(route);
  }, [onRouteChange, route]);

  useEffect(() => {
    if (!sidebarSearchFocusRequested) {
      return;
    }
    if (!sidebarSearchEnabled || error) {
      setSidebarSearchFocusRequested(false);
      return;
    }
    if (!frameworkReady) {
      return;
    }
    const input = sidebarSearchInputRef.current;
    if (!input) {
      return;
    }
    input.focus();
    setSidebarSearchFocusRequested(false);
  }, [
    frameworkReady,
    error,
    sidebarCollapsed,
    sidebarOpen,
    sidebarSearchEnabled,
    sidebarSearchFocusRequested,
  ]);

  useImperativeHandle(controllerRef, () => ({
    sidebar: {
      open: openSidebar,
      close: () => setSidebarOpen(false),
      focusSearch: focusSidebarSearch,
      showSection: navigation.showSection,
    },
  }), [focusSidebarSearch, openSidebar, navigation.showSection, setSidebarOpen]);

  const effectiveVersion = getWebAppClientVersion() ?? version ?? "";
  // Keep the mounted route view referentially stable while only selectedRoute
  // updates for immediate sidebar paint.
  const view = useMemo<ReactNode>(() => {
    if (error || !runtime.ready) return null;
    if (route.view === "settings" && !routes["settings"]) {
      return <SettingsView appName={appName} version={effectiveVersion} showAppearance={appearance !== false}
        search={settings?.search} customSections={settings?.sections ?? []} route={route} navigate={navigate} />;
    }
    const registeredView = routes[route.view];
    return typeof registeredView === "function"
      ? registeredView(route)
      : registeredView ?? <EmptyState title="Not found" description={`No view registered for ${route.view}.`} />;
  }, [appName, appearance, effectiveVersion, error, navigate, route, routes, runtime.ready, settings?.search, settings?.sections]);

  const defaultTitle = route.view === "settings" ? "Settings" : route.view === homeRoute.view ? appName : route.view.replace(/-/g, " ");
  const headerContext = useMemo<HeaderContext>(() => ({ route, defaultTitle }), [route, defaultTitle]);
  const activeSidebarNode = useMemo(
    () => allBaseItems.find((node) => routeMatches(node.route, route)),
    [allBaseItems, route],
  );
  const headerActions = useMemo(() => {
    if (error || !runtime.ready) return { primary: undefined, overflow: [] as ActionMenuItem[] };
    const activeSidebarActions = activeSidebarNode ? addPinningAction(activeSidebarNode, pinningSnapshotReady).actions ?? [] : [];
    const configuredHeaderActions = header?.getHeaderActions?.(headerContext) ?? {};
    return {
      primary: configuredHeaderActions.primary,
      overflow: [
        ...(configuredHeaderActions.overflow ?? []),
        ...(header?.getActions?.(headerContext) ?? []),
        ...activeSidebarActions,
      ],
    };
  }, [activeSidebarNode, addPinningAction, error, header, headerContext, pinningSnapshotReady, runtime.ready]);
  const headerTitle = useMemo(
    () => error || !runtime.ready ? defaultTitle : header?.renderTitle?.(headerContext) ?? defaultTitle,
    [defaultTitle, error, header, headerContext, runtime.ready],
  );

  if (error) {
    return <main className="wapp-auth-screen"><Panel title="Unable to load app" description={error.message} actions={<>
      <Button onClick={() => void refresh()}>Retry</Button>
    </>} /></main>;
  }
  if (!runtime.ready) {
    return <main className="wapp-auth-screen">Loading...</main>;
  }
  const headerActionLabel = typeof headerTitle === "string" ? headerTitle : defaultTitle;
  const routeKey = routeToHash(route);
  const routeViewKey = route.view === "settings" ? "#/settings" : routeKey;

  return (
    <HeaderActionsProvider base={headerActions}>
      <AppShell
        appName={appName}
        appIcon={appIcon}
        homeRoute={homeRoute}
        topActions={sidebar.topActions ?? []}
        sidebarBottomContent={sidebar.bottomContent}
        sidebarFooter={sidebar.footer}
        sidebarStatus={pinningEnabled ? sidebarPins.error
          ? <ErrorState title="Pins unavailable" description={sidebarPins.error.message}
              action={<Button onClick={() => void sidebarPins.retry()}>Retry</Button>} />
          : sidebarPins.loading ? <p role="status">Loading pins...</p> : undefined : undefined}
        mainOverlay={mainOverlay}
        mainFooter={mainFooter}
        nodes={nodes}
        route={selectedRoute}
        navigate={navigate}
        sidebarSearchEnabled={sidebarSearchEnabled}
        sidebarNavigation={navigation}
        sidebarHomeTitle={sidebar.homeTitle}
        sidebarFooterAction={sidebar.footerAction}
        pins={pins}
        pinEditor={pinningEnabled && (sidebar.pinning || allPinnableItems.length) ? {
          items: allPinnableItems,
          ready: sidebarPins.ready,
          ids: sidebarPins.pinIds,
          pin: sidebarPins.pin,
          unpin: sidebarPins.unpin,
        } : undefined}
        pinTitle={sidebar.pinning ? sidebar.pinning.sectionTitle ?? "Pinned" : "Pinned"}
        focusSearch={focusSidebarSearch}
        search={search}
        onSearchChange={setSearch}
        sidebarSearchId={sidebarSearchId}
        sidebarSearchInputRef={sidebarSearchInputRef}
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        sidebarCollapsed={sidebarCollapsed}
        toggleSidebarCollapsed={toggleSidebarCollapsed}
        isMobile={isMobile}
        collapsed={sidebarTreeState.collapsed}
        toggleCollapsed={sidebarTreeState.toggleCollapsed}
        searchActive={sidebarSearchActive}
        effectiveVersion={effectiveVersion}
        headerTitle={headerTitle}
        headerActionLabel={headerActionLabel}
        routeKey={routeKey}
        routeViewKey={routeViewKey}
        routeTransitionScopeRef={routeTransitionScopeRef}
        view={view}
      />
    </HeaderActionsProvider>
  );
}

function WebAppRootWithConfig({
  controllerRef,
  ...props
}: WebAppRootProps & {
  controllerRef: ForwardedRef<WebAppRootController>;
}) {
  const runtime = useWebAppRuntime();
  const logLevel = runtime.logLevel;

  useEffect(() => {
    if (logLevel) {
      setLogLevel(logLevel);
    }
  }, [logLevel]);

  const content = <WebAppRootContent {...props} runtime={runtime} loading={!runtime.ready} error={runtime.error} refresh={refreshWebAppRuntime} controllerRef={controllerRef} />;
  return (
    <ThemeProvider key={`${runtime.scope}:${runtime.generation}`} adapter={props.theme}>
      {props.appearance === false ? content : <AppearanceProvider options={props.appearance}>{content}</AppearanceProvider>}
    </ThemeProvider>
  );
}

export const WebAppRoot = forwardRef<WebAppRootController, WebAppRootProps>(function WebAppRoot(props, controllerRef) {
  return (
    <UnsavedChangesProvider>
      <WebAppRootWithConfig {...props} controllerRef={controllerRef} />
    </UnsavedChangesProvider>
  );
});
