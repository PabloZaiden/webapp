import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type RefObject } from "react";
import type { ThemePreference } from "../contracts";
import { isDestructiveActionMenuItem, normalizeActionMenuGroup, partitionActionMenuItems, submitActionMenuForm } from "./action-menu-item";
import type { ActionMenuItem } from "./sidebar/types";
import { useToast } from "./toast";
import { useBlockingOverlay } from "./overlay";

export interface NativeToolbarItem {
  id: string;
  label: string;
  systemImage?: string;
  imageURL?: string;
  templateImageURL?: string;
  group?: string;
  groupLabel?: string;
  quick?: boolean;
  disabled: boolean;
  active: boolean;
  busy: boolean;
  destructive: boolean;
}

export interface NativeToolbarSnapshot {
  version: 1;
  scope: string;
  theme: ThemePreference;
  accent?: string;
  sidebar: NativeToolbarItem[];
  primary: NativeToolbarItem[];
  menu: NativeToolbarItem[];
}

export interface NativeToolbarHost {
  update(snapshot: NativeToolbarSnapshot | null): Promise<boolean>;
  subscribe(listener: () => void): () => void;
  setActionHandler(handler: (scope: string, id: string) => void | Promise<void>): () => void;
  getLayout?(): Promise<NativeToolbarLayout | null>;
}

export interface NativeToolbarLayout {
  width: number;
  height: number;
  safeArea: { top: number; right: number; bottom: number; left: number };
  occlusions: { x: number; y: number; width: number; height: number }[];
}

declare global {
  interface Window {
    webappNativeToolbar?: NativeToolbarHost;
  }
}

export interface NativeToolbarAction extends NativeToolbarItem {
  invoke: () => unknown;
}

let lastPublication: Promise<boolean> | undefined;

function publishToolbar(host: NativeToolbarHost, snapshot: NativeToolbarSnapshot | null): Promise<boolean> {
  const previous = lastPublication;
  const update = async () => {
    try {
      return await host.update(snapshot);
    } catch (error) {
      if (snapshot !== null) {
        try {
          await host.update(null);
        } catch (clearError) {
          throw new AggregateError([error, clearError], `Unable to revoke native controls: ${String(error)}; ${String(clearError)}`);
        }
      }
      throw error;
    }
  };
  // Replacement adapters can address the same native toolbar. Each caller reports its own failure.
  const next = previous ? previous.then(update, update) : Promise.resolve().then(update);
  lastPublication = next;
  return next;
}

export function resolveNativeToolbarImageURL(source: string | undefined): string | undefined {
  const trimmed = source?.trim();
  if (!trimmed) return undefined;
  if (typeof window === "undefined" || !window.location?.href) return trimmed;
  try {
    return new URL(trimmed, window.location.href).href;
  } catch {
    return trimmed;
  }
}

export function nativeMenuAction(item: ActionMenuItem & { loading?: boolean }, id: string): NativeToolbarAction {
  const group = normalizeActionMenuGroup(item.group);
  const groupLabel = normalizeActionMenuGroup(item.groupLabel);
  const templateImageURL = resolveNativeToolbarImageURL(item.templateImageURL);
  return {
    id, label: item.label, systemImage: item.systemImage,
    ...(templateImageURL ? { templateImageURL } : {}),
    ...(group ? { group } : {}),
    ...(groupLabel ? { groupLabel } : {}),
    ...(item.quick ? { quick: true } : {}),
    disabled: item.disabled === true, active: false, busy: item.loading === true,
    destructive: isDestructiveActionMenuItem(item),
    invoke: () => {
      if (item.form !== undefined) submitActionMenuForm(item);
      else return item.onAction();
    },
  };
}

export interface NativeToolbarState {
  active: boolean;
  primaryPresented: boolean;
}

export function useNativeToolbar(routeKey: string, theme: ThemePreference, actions: {
  accent?: string;
  sidebar: NativeToolbarAction[];
  primary: NativeToolbarAction[];
  menu: NativeToolbarAction[];
  sidebarRef: RefObject<HTMLElement | null>;
}): NativeToolbarState {
  const host = typeof window === "undefined" ? undefined : window.webappNativeToolbar;
  const scope = useMemo(() => host ? crypto.randomUUID() : "", [host, routeKey]);
  const { error: notifyError } = useToast();
  const [presented, setPresented] = useState<{
    host: NativeToolbarHost;
    scope: string;
    primaryIds: ReadonlySet<string>;
  }>();
  const [, refreshHost] = useReducer((version: number) => version + 1, 0);
  const blocked = useBlockingOverlay(actions.sidebarRef);
  const pageBlocked = useBlockingOverlay();
  const block = (items: NativeToolbarAction[], disabled: boolean) => items.map((item) => ({
    ...item, disabled: item.disabled || disabled,
  }));
  const sidebar = block(actions.sidebar, blocked);
  const primary = block(actions.primary, pageBlocked);
  const menu = block(actions.menu, pageBlocked);
  const active = host !== undefined && presented?.host === host;
  const primaryPresented = active
    && presented.scope === scope
    && primary.length > 0
    && primary.every((item) => presented.primaryIds.has(item.id));
  const registry = useRef<{
    scope: string;
    presentedScope: string | undefined;
    sidebarItems: Map<string, NativeToolbarAction>;
    pageItems: Map<string, NativeToolbarAction>;
  }>({
    scope,
    presentedScope: presented?.scope,
    sidebarItems: new Map(),
    pageItems: new Map(),
  });
  registry.current = {
    scope,
    presentedScope: active ? presented?.scope : undefined,
    sidebarItems: new Map(sidebar.map((item) => [item.id, item])),
    pageItems: new Map([...primary, ...menu].map((item) => [item.id, item])),
  };
  const describe = (items: NativeToolbarAction[]): NativeToolbarItem[] => items.map(({ invoke, ...item }) => item);
  const snapshot: NativeToolbarSnapshot = {
    version: 1, scope, theme, accent: actions.accent,
    sidebar: describe(sidebar), primary: describe(primary),
    menu: describe(partitionActionMenuItems(menu).flat()),
  };
  const currentSnapshot = useRef(snapshot);
  currentSnapshot.current = snapshot;
  const serialized = JSON.stringify(snapshot);

  const activeHost = useRef<NativeToolbarHost | undefined>(undefined);
  const publishSeq = useRef(0);
  const appliedSeq = useRef(0);

  const publishCurrent = useCallback(() => {
    if (!host) return;
    if (window.webappNativeToolbar !== host) {
      refreshHost();
      return;
    }
    const seq = ++publishSeq.current;
    const published = currentSnapshot.current;
    void publishToolbar(host, published).then((supported) => {
      if (activeHost.current !== host || window.webappNativeToolbar !== host || seq < appliedSeq.current) return;
      appliedSeq.current = seq;
      setPresented(supported ? {
        host,
        scope: published.scope,
        primaryIds: new Set(published.primary.map((item) => item.id)),
      } : undefined);
    }).catch((error: unknown) => {
      if (activeHost.current !== host || window.webappNativeToolbar !== host || seq < appliedSeq.current) return;
      appliedSeq.current = seq;
      setPresented(undefined);
      notifyError(`Unable to present the native toolbar: ${String(error)}`);
    });
  }, [host, notifyError]);

  useEffect(() => {
    if (!host) return;
    activeHost.current = host;
    const removeHandler = host.setActionHandler(async (requestedScope, id) => {
      const current = registry.current;
      const item = requestedScope === current.scope
        ? (current.sidebarItems.get(id) ?? current.pageItems.get(id))
        : requestedScope === current.presentedScope
          ? current.sidebarItems.get(id)
          : undefined;
      if (!item) throw new Error("This toolbar action is no longer available.");
      if (item.disabled || item.busy) throw new Error("This toolbar action is disabled.");
      await item.invoke();
    });
    const unsubscribe = host.subscribe(publishCurrent);
    return () => {
      if (activeHost.current === host) activeHost.current = undefined;
      appliedSeq.current = ++publishSeq.current;
      setPresented(undefined);
      unsubscribe();
      removeHandler();
      void publishToolbar(host, null).catch((error: unknown) => notifyError(`Unable to clear the native toolbar: ${String(error)}`));
    };
  }, [host, notifyError, publishCurrent]);

  useEffect(() => {
    publishCurrent();
  }, [publishCurrent, serialized]);

  return { active, primaryPresented };
}
