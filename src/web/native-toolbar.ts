import { useEffect, useMemo, useReducer, useRef, useState, type RefObject } from "react";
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

export function nativeMenuAction(item: ActionMenuItem & { loading?: boolean }, id: string): NativeToolbarAction {
  const group = normalizeActionMenuGroup(item.group);
  const groupLabel = normalizeActionMenuGroup(item.groupLabel);
  return {
    id, label: item.label, systemImage: item.systemImage,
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
  sidebar: NativeToolbarAction[];
  primary: NativeToolbarAction[];
  presentPrimary: boolean;
  menu: NativeToolbarAction[];
  sidebarRef: RefObject<HTMLElement | null>;
}): NativeToolbarState {
  const host = typeof window === "undefined" ? undefined : window.webappNativeToolbar;
  const scope = useMemo(() => host ? crypto.randomUUID() : "", [host, routeKey]);
  const { error: notifyError } = useToast();
  const [presented, setPresented] = useState<{ scope: string; primaryIds: ReadonlySet<string> }>();
  const [, refreshHost] = useReducer((version: number) => version + 1, 0);
  const blocked = useBlockingOverlay(actions.sidebarRef);
  const pageBlocked = useBlockingOverlay();
  const block = (items: NativeToolbarAction[], disabled: boolean) => items.map((item) => ({
    ...item, disabled: item.disabled || disabled,
  }));
  const sidebar = block(actions.sidebar, blocked);
  const primary = block(actions.primary, pageBlocked);
  const menu = block(actions.menu, pageBlocked);
  const active = host !== undefined && presented?.scope === scope;
  const primaryPresented = active && presented.primaryIds.size > 0;
  const publishedPrimary = actions.presentPrimary ? primary : [];
  const callablePrimary = actions.presentPrimary
    ? primary
    : (active ? primary.filter((item) => presented.primaryIds.has(item.id)) : []);
  const registry = useRef({ scope, items: new Map<string, NativeToolbarAction>() });
  registry.current = {
    scope,
    items: new Map([...sidebar, ...callablePrimary, ...menu].map((item) => [item.id, item])),
  };
  const describe = (items: NativeToolbarAction[]): NativeToolbarItem[] => items.map(({ invoke, ...item }) => item);
  const snapshot: NativeToolbarSnapshot = {
    version: 1, scope, theme,
    sidebar: describe(sidebar), primary: describe(publishedPrimary),
    menu: describe(partitionActionMenuItems(menu).flat()),
  };
  const currentSnapshot = useRef(snapshot);
  currentSnapshot.current = snapshot;
  const serialized = JSON.stringify(snapshot);

  useEffect(() => {
    if (!host) return;
    const removeHandler = host.setActionHandler(async (scope, id) => {
      const current = registry.current;
      const item = current.items.get(id);
      if (scope !== current.scope || !item) throw new Error("This toolbar action is no longer available.");
      if (item.disabled || item.busy) throw new Error("This toolbar action is disabled.");
      await item.invoke();
    });
    return () => {
      removeHandler();
      void publishToolbar(host, null).catch((error: unknown) => notifyError(`Unable to clear the native toolbar: ${String(error)}`));
    };
  }, [host, notifyError]);

  useEffect(() => {
    if (!host) return;
    let disposed = false;
    let generation = 0;
    const publish = () => {
      if (window.webappNativeToolbar !== host) {
        refreshHost();
        return;
      }
      const request = ++generation;
      const published = currentSnapshot.current;
      void publishToolbar(host, published).then((supported) => {
        if (!disposed && request === generation) {
          setPresented(supported ? {
            scope: published.scope,
            primaryIds: new Set(published.primary.map((item) => item.id)),
          } : undefined);
        }
      }).catch((error: unknown) => {
        if (!disposed && request === generation) {
          setPresented(undefined);
          notifyError(`Unable to present the native toolbar: ${String(error)}`);
        }
      });
    };
    const unsubscribe = host.subscribe(publish);
    publish();
    return () => { disposed = true; unsubscribe(); };
  }, [host, serialized, notifyError]);

  return { active, primaryPresented };
}
