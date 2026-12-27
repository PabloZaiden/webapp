import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { hasBlockingOverlay } from "./overlay";
import { canFadeScreen } from "./screen-fade";
import type { WebAppRoute } from "./sidebar/types";

type ViewTransitionScopeRef = { readonly current: HTMLElement | null };
export const ROUTE_CHANGE_REQUEST = "wapp:route-change-request";
let approvedHash: string | undefined;

export type RouteChange = { hash: string; onCommit?: () => void };

function requestRouteChange(hash: string, onCommit?: () => void): boolean {
  return window.dispatchEvent(new CustomEvent<RouteChange>(ROUTE_CHANGE_REQUEST, { detail: { hash, onCommit }, cancelable: true }));
}

export function routeMatches(left: WebAppRoute | undefined, right: WebAppRoute): boolean {
  if (!left || left.view !== right.view) return false;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => left[key] === right[key]);
}

export function routeToHash(route: WebAppRoute): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(route).filter((entry) => entry !== "view").sort()) {
    const value = route[key];
    if (value !== undefined) {
      params.set(key, value);
    }
  }
  return `#/${route.view}${params.size ? `?${params.toString()}` : ""}`;
}

export function replaceHashRoute(hash: string, onCommit?: () => void): boolean {
  const normalizedHash = hash.startsWith("#") ? hash : `#${hash}`;
  if (window.location.hash === normalizedHash) {
    return false;
  }
  if (!requestRouteChange(normalizedHash, onCommit)) {
    return false;
  }

  const previousUrl = window.location.href;
  let hashChangeEmitted = false;
  const markHashChangeEmitted = () => {
    hashChangeEmitted = true;
  };
  window.addEventListener("hashchange", markHashChangeEmitted, { once: true });
  const previousApprovedHash = approvedHash;
  approvedHash = normalizedHash;
  try {
    window.history.replaceState(window.history.state, "", normalizedHash);
    window.removeEventListener("hashchange", markHashChangeEmitted);
    if (!hashChangeEmitted) {
      window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: previousUrl, newURL: window.location.href }));
    }
  } finally {
    approvedHash = previousApprovedHash;
    window.removeEventListener("hashchange", markHashChangeEmitted);
  }
  onCommit?.();
  return true;
}

export function replaceWebAppRoute(route: WebAppRoute): boolean {
  return replaceHashRoute(routeToHash(route));
}

export function supportsViewTransitions(): boolean {
  return typeof document !== "undefined"
    && typeof document.startViewTransition === "function";
}

function parseRoute(defaultRoute: WebAppRoute): WebAppRoute {
  const hash = window.location.hash.replace(/^#\/?/, "");
  if (!hash) {
    return defaultRoute;
  }
  const [view = defaultRoute.view, query = ""] = hash.split("?", 2);
  const params = Object.fromEntries(new URLSearchParams(query).entries());
  return { view: view.replace(/^\//, ""), ...params };
}

export function useRoute(defaultRoute: WebAppRoute, transitionScopeRef?: ViewTransitionScopeRef) {
  const [route, setRoute] = useState(() => parseRoute(defaultRoute));
  const committedHash = useRef(window.location.hash);
  const activeTransition = useRef<AbortController | null>(null);
  const currentView = useRef(route.view);
  const commitRoute = useCallback((nextRoute: WebAppRoute) => {
    activeTransition.current?.abort();
    const scope = transitionScopeRef?.current;
    const categoryChange = currentView.current === "settings" && nextRoute.view === "settings";
    const commit = () => {
      currentView.current = nextRoute.view;
      setRoute(nextRoute);
    };
    // A document snapshot would paint over the closing mobile drawer or mounted overlays.
    if (!scope || categoryChange || scope.closest(".sidebar-open") || hasBlockingOverlay() || !canFadeScreen() || !supportsViewTransitions()) {
      commit();
      return;
    }

    const controller = new AbortController();
    activeTransition.current = controller;
    // Capture only the outgoing surface. Keep the destination live, including
    // loading and any data that arrives while the old surface is fading.
    scope.style.viewTransitionName = "wapp-main-content";
    const transition = document.startViewTransition(() => {
      // A skipped transition can still invoke its update callback.
      if (controller.signal.aborted) return;
      scope.style.removeProperty("view-transition-name");
      flushSync(commit);
    });
    // Skipping a superseded snapshot rejects ready even when finished resolves.
    void transition.ready.catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
    });
    const cleanup = () => {
      if (activeTransition.current !== controller) return;
      scope.style.removeProperty("view-transition-name");
      activeTransition.current = null;
    };
    controller.signal.addEventListener("abort", () => {
      transition.skipTransition();
      cleanup();
    }, { once: true });
    void transition.finished.then(cleanup, cleanup);
  }, [transitionScopeRef]);

  useEffect(() => {
    const listener = () => {
      const hash = window.location.hash;
      if (hash === committedHash.current) return;
      if (hash !== approvedHash && !requestRouteChange(hash)) {
        const url = new URL(window.location.href);
        url.hash = committedHash.current;
        window.history.replaceState(window.history.state, "", url);
        return;
      }
      committedHash.current = hash;
      commitRoute(parseRoute(defaultRoute));
    };
    window.addEventListener("hashchange", listener);
    return () => window.removeEventListener("hashchange", listener);
  }, [commitRoute, defaultRoute]);

  useEffect(() => () => activeTransition.current?.abort(), []);

  const navigate = useCallback((next: WebAppRoute, onCommit?: () => void) => {
    return replaceHashRoute(routeToHash(next), onCommit);
  }, []);

  return { route, navigate };
}
