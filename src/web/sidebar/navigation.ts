import { useLayoutEffect, useRef, useState } from "react";
import { routeMatches, routeToHash } from "../routing";
import { flattenSidebarItems } from "../sidebar-state";
import type { SidebarNode, SidebarNodeSnapshot, WebAppRoute } from "./types";

type NavigationOptions = {
  snapshot: SidebarNodeSnapshot;
  items: SidebarNode[];
  results?: SidebarNode[];
  route: WebAppRoute;
  navigate: (route: WebAppRoute, onCommit?: () => void) => boolean;
  setSearch: (value: string) => void;
};

export function useSidebarNavigation({ snapshot, items, results, route, navigate, setSearch }: NavigationOptions) {
  const [scopeId, setScopeId] = useState<string | null>(null);
  const [panel, setPanel] = useState<"pins" | "explore" | null>(null);
  const home = snapshot.nodes.filter((node) => !node.destination);
  const destinations = snapshot.nodes.filter((node) => node.destination);
  const details = items.filter((node) => node.drillDown && node.route);
  const detailFor = (target: WebAppRoute) => details.find((node) => routeMatches(node.route, target));
  const currentDetail = detailFor(route)?.id;
  const scope = destinations.find((node) => node.id === scopeId) ?? details.find((node) => node.id === scopeId);
  const lastHomeRoute = useRef<WebAppRoute | null>(null);
  const explicitHomeHash = useRef<string | null>(null);

  function openScope(id: string | null) {
    setSearch("");
    setPanel(null);
    setScopeId(id);
  }
  const reset = () => openScope(null);
  function resetForHome(target: WebAppRoute) {
    explicitHomeHash.current = routeToHash(target);
    reset();
  }

  // Home can itself be a detail. Keep the initial list even if its node loads later.
  useLayoutEffect(() => {
    if (explicitHomeHash.current !== routeToHash(route)) explicitHomeHash.current = null;
  }, [route]);
  // A direct link or navigation from outside the sidebar can also open a detail.
  useLayoutEffect(() => {
    if (currentDetail && !explicitHomeHash.current) {
      setPanel(null);
      setScopeId(currentDetail);
      setSearch("");
    }
  }, [currentDetail, setSearch]);
  useLayoutEffect(() => {
    if (scopeId && !scope && snapshot.ready) setScopeId(null);
    if (!scopeId && !results && !currentDetail) lastHomeRoute.current = route;
  }, [scopeId, scope, snapshot.ready, route, results, currentDetail]);

  function showSection(id: string | null) {
    if (id !== null && !destinations.some((node) => node.id === id)) return false;
    if (id === null) {
      const previous = lastHomeRoute.current;
      // Never return to a removed item or a route that left the home list.
      const target = previous && flattenSidebarItems(home).find((node) => routeMatches(node.route, previous));
      if (previous && target && routeToHash(previous) !== routeToHash(route)) {
        return target.onActivate?.() !== false && navigate(previous, reset);
      }
    }
    openScope(id);
    return true;
  }

  function selectRoute(next: WebAppRoute) {
    const detail = detailFor(next);
    if (detail) openScope(detail.id);
    else setPanel(null);
  }

  const nodes = results ?? (!scope ? home : scope.drillDown
    ? [{ ...scope, children: undefined }, ...scope.children ?? []]
    : [{ ...scope, sectionStyle: "heading" as const }]);
  return {
    nodes, showSection, selectRoute, panel, setPanel, reset, resetForHome,
    detailPinId: scope?.drillDown ? scope.pinId ?? scope.id : undefined,
    searchSummary: results?.length ? home.find((node) => node.sectionStyle === "heading") : undefined,
    explore: destinations.filter((node) => node.destination === "explore"),
    scopeId: scope?.id,
  };
}

export type SidebarNavigation = ReturnType<typeof useSidebarNavigation>;
