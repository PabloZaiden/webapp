import type { ReactNode } from "react";
import type { SidebarPin } from "../../contracts/sidebar-pins";

export type { SidebarPin } from "../../contracts/sidebar-pins";

export interface SidebarPinProvider {
  load(signal: AbortSignal): Promise<SidebarPin[]>;
  add(pin: SidebarPin, signal: AbortSignal): Promise<void>;
  remove(id: string, signal: AbortSignal): Promise<void>;
  /** Notify on external changes; consumers reload the authoritative collection. */
  subscribe?(invalidate: () => void): () => void;
}

export type BadgeVariant =
  | "default"
  | "success"
  | "warning"
  | "error"
  | "info"
  | "disabled"
  | "idle"
  | "planning"
  | "running"
  | "completed"
  | "stopped"
  | "failed"
  | "merged"
  | "pushed"
  | "deleted"
  | "plan_ready";

export type BadgeAppearance = "pill" | "text";
export type SidebarBadgeAppearance = "dot" | "text";
export type SidebarItemLayout = "default" | "subtitle-above-title";

export interface WebAppRoute {
  view: string;
  [key: string]: string | undefined;
}

export interface SidebarAction {
  id: string;
  title: string;
  label?: string;
  icon?: ReactNode;
  systemImage?: string;
  templateImageURL?: string;
  disabled?: boolean;
  active?: boolean;
  busy?: boolean;
  route?: WebAppRoute;
  onAction?: () => void;
}

export interface SidebarSectionAction {
  title: string;
  sectionId: string;
  icon: ReactNode;
}

export type ActionMenuItem = {
  id?: string;
  label: string;
  icon?: ReactNode;
  systemImage?: string;
  templateImageURL?: string;
  group?: string;
  groupLabel?: string;
  quick?: boolean;
  disabled?: boolean;
  destructive?: boolean;
} & (
  | { onAction: () => void; form?: never }
  | { form: string; onAction?: never }
);

export type SidebarItemRenderContext = {
  node: SidebarNode;
  pinned?: boolean;
  active: boolean;
  childrenCollapsed: boolean;
  hasChildren: boolean;
  searchActive: boolean;
  navigate: (route: WebAppRoute) => void;
  toggleCollapsed: () => void;
  actions: ActionMenuItem[];
};

export type SidebarItemRenderer = (context: SidebarItemRenderContext) => ReactNode;

export interface SidebarNode {
  type: "section" | "item";
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  badgeVariant?: BadgeVariant;
  badgeAppearance?: SidebarBadgeAppearance;
  itemLayout?: SidebarItemLayout;
  render?: SidebarItemRenderer;
  route?: WebAppRoute;
  /** Synchronously gates the framework-owned row button; returning false prevents navigation. */
  onActivate?: () => boolean;
  action?: SidebarAction | SidebarSectionAction;
  /** Top-level sections outside the initial list. Shortcuts open through a section action. */
  destination?: "explore" | "shortcut";
  /** Fixed heading, group label or title only shown during search. */
  sectionStyle?: "heading" | "label" | "hidden";
  /** Pin a collapsible section to the bottom of the sidebar body, above the footer dock. Ignored during search and on destinations. */
  dock?: "bottom";
  sectionIcon?: ReactNode;
  separated?: boolean;
  /** Route-backed item whose children replace the list when selected. */
  drillDown?: boolean;
  emptyLabel?: string;
  emptyIcon?: ReactNode;
  actions?: ActionMenuItem[];
  /** Overrides sidebar context-menu and renderer actions; title-bar actions continue to use `actions`. */
  contextActions?: ActionMenuItem[];
  /** Opt-in left-swipe actions; callbacks target this node without activating its route. */
  swipeActions?: ActionMenuItem[];
  pinnable?: boolean;
  pinId?: string;
  /** Compact shortcut artwork. Pins without it remain in the full pinned list. */
  pinIcon?: ReactNode;
  pinGroup?: string;
  pinGroupIcon?: ReactNode;
  /** Show before other shortcuts without changing saved order. */
  pinPriority?: boolean;
  /** Suppress the shortcut without changing the saved pin. */
  hidePin?: boolean;
  defaultCollapsed?: boolean;
  children?: SidebarNode[];
}

export interface SidebarNodeSnapshot {
  nodes: SidebarNode[];
  ready: boolean;
}

export interface SidebarBuildContext {
  search: string;
}
