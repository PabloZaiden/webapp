import { useEffect, useState, type ComponentPropsWithoutRef, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { ActionMenu, Badge, ContextMenu, formatStatusLabel, type ContextMenuPosition } from "./components";
import { AnimatedList, Collapsible } from "./motion";
import { routeToHash } from "./routing";
import type { SidebarCollapsedState } from "./sidebar-state";
import type { SidebarItemLayout, SidebarNode, WebAppRoute } from "./sidebar/types";
import { SwipeActions } from "./sidebar/swipe-actions";

type SidebarTreeParentKind = "root" | "section" | "item";

export type SidebarTreeProps = {
  nodes: SidebarNode[];
  route: WebAppRoute;
  navigate: (route: WebAppRoute) => boolean;
  collapsed: SidebarCollapsedState;
  toggleCollapsed: (id: string, isCollapsed: boolean) => void;
  searchActive: boolean;
  showSection: (id: string) => void;
  level?: number;
  parentKind?: SidebarTreeParentKind;
};

function isNodeActive(node: SidebarNode, route: WebAppRoute): boolean {
  return node.route?.view === route.view && Object.entries(node.route).every(([key, value]) => key === "view" || route[key] === value);
}

function sidebarIndentStyle(level: number, parentKind: SidebarTreeParentKind): { marginLeft?: string } | undefined {
  if (level <= 0 || parentKind === "item") {
    return undefined;
  }
  const baseIndentRem = level * 0.375;
  const nestedSectionIndentRem = parentKind === "section" && level > 1 ? 0.875 : 0;
  return { marginLeft: `${baseIndentRem + nestedSectionIndentRem}rem` };
}

export function SidebarTree(props: SidebarTreeProps) {
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const routeKey = routeToHash(props.route);
  useEffect(() => setOpenSwipeId(null), [routeKey, props.searchActive]);
  return <SidebarTreeLevel {...props} openSwipeId={openSwipeId} setOpenSwipeId={setOpenSwipeId} />;
}

export function SidebarItemButton({ itemLayout, active, className, ...props }:
  Omit<ComponentPropsWithoutRef<"button">, "type"> & {
    itemLayout?: SidebarItemLayout;
    active?: boolean;
  }) {
  const classes = [
    "wapp-sidebar-item",
    active ? "active" : "",
    itemLayout === "subtitle-above-title" ? "wapp-sidebar-item-subtitle-above-title" : "",
    className,
  ].filter(Boolean).join(" ");
  return <button aria-current={active ? "page" : undefined} {...props} type="button" className={classes} />;
}

export function SidebarItemContent({ node, subtitle = node.subtitle, metadata }: {
  node: SidebarNode;
  subtitle?: ReactNode;
  metadata?: ReactNode;
}) {
  const badgeLabel = node.badge ? formatStatusLabel(node.badge) : "";
  const isTextBadge = node.badgeAppearance === "text";
  return <>
    <span>
      <strong>{node.title}</strong>
      {subtitle ? <small>{subtitle}</small> : null}
      {metadata ? <span className="wapp-sidebar-item-metadata">{metadata}</span> : null}
    </span>
    {node.badge ? <Badge
      variant={node.badgeVariant}
      appearance={isTextBadge ? "text" : "pill"}
      className={`wapp-sidebar-badge${isTextBadge ? " wapp-sidebar-badge-text" : ""}`}
      title={badgeLabel}
      aria-label={badgeLabel}
    >{isTextBadge ? badgeLabel : " "}</Badge> : null}
  </>;
}

type SidebarTreeLevelProps = SidebarTreeProps & {
  openSwipeId: string | null;
  setOpenSwipeId: (id: string | null) => void;
};

function SidebarTreeLevel({ nodes, route, navigate, collapsed, toggleCollapsed, searchActive, showSection, level = 0, parentKind = "root", openSwipeId, setOpenSwipeId }: SidebarTreeLevelProps) {
  const [contextMenu, setContextMenu] = useState<{ position: ContextMenuPosition; nodeId: string } | null>(null);
  const hasToggleGutter = nodes.some((node) => node.type === "item" && !node.drillDown && Boolean(node.children?.length));
  const contextNode = contextMenu ? nodes.find((node) => node.id === contextMenu.nodeId) : undefined;
  const contextActions = contextNode?.contextActions ?? contextNode?.actions ?? [];
  const contextMenuReady = contextNode && (contextNode.drillDown || !contextNode.route || isNodeActive(contextNode, route)) && contextActions.length > 0;
  return (
    <>
      <AnimatedList className={`wapp-sidebar-tree-level wapp-sidebar-tree-level-${level}`}>
        {nodes.map((node) => {
        const hasChildren = !node.drillDown && Boolean(node.children?.length);
        const storedIsCollapsed = collapsed[node.id] ?? node.defaultCollapsed ?? false;
        const isCollapsed = searchActive && hasChildren ? false : storedIsCollapsed;
        const toggleAriaLabel = searchActive ? `Toggling unavailable during search for ${node.title}` : `${isCollapsed ? "Expand" : "Collapse"} ${node.title}`;
        const toggleNodeCollapsed = () => {
          if (!searchActive) {
            toggleCollapsed(node.id, storedIsCollapsed);
          }
        };
        if (node.type === "section") {
          return (
            <section className={`wapp-sidebar-section ${level === 0 ? "top" : "nested"}`} key={node.id}>
              <div className="wapp-sidebar-section-title" style={sidebarIndentStyle(level, parentKind)}>
                {hasChildren ? (
                  <button type="button" aria-expanded={!isCollapsed} aria-label={toggleAriaLabel} disabled={searchActive} onClick={toggleNodeCollapsed}>
                    <span>{isCollapsed ? "▶" : "▼"}</span>{node.title}
                  </button>
                ) : (
                  <div className="wapp-sidebar-section-label">{node.title}</div>
                )}
                {node.badge ? <small>{node.badge}</small> : null}
                {node.action && "sectionId" in node.action ? (
                  <button type="button" className="wapp-sidebar-action" title={node.action.title} aria-label={node.action.title}
                    onClick={() => { if (node.action && "sectionId" in node.action) showSection(node.action.sectionId); }}>
                    {node.action.icon}
                  </button>
                ) : node.action ? (
                  <button
                    type="button"
                    className={`wapp-sidebar-action${node.action.active ? " active" : ""}`}
                    title={node.action.title}
                    aria-label={node.action.title}
                    disabled={node.action.disabled || node.action.busy}
                    aria-pressed={node.action.active}
                    aria-busy={node.action.busy || undefined}
                    onClick={node.action.onAction ?? (() => node.action && "route" in node.action && node.action.route && navigate(node.action.route))}
                  >
                    {node.action.label ?? "New"}
                  </button>
                ) : null}
              </div>
              {hasChildren ? (
                <Collapsible open={!isCollapsed} className="wapp-sidebar-collapsible">
                  <SidebarTreeLevel nodes={node.children ?? []} route={route} navigate={navigate} collapsed={collapsed} toggleCollapsed={toggleCollapsed} searchActive={searchActive} showSection={showSection} level={level + 1} parentKind="section" openSwipeId={openSwipeId} setOpenSwipeId={setOpenSwipeId} />
                </Collapsible>
              ) : null}
              {!hasChildren && level === 0 ? <div className="wapp-sidebar-empty">{node.emptyLabel ?? "No items."}</div> : null}
            </section>
          );
        }
        const active = isNodeActive(node, route);
        const actions = node.contextActions ?? node.actions ?? [];
        const activate = () => {
          if (node.onActivate?.() === false) {
            return false;
          }
          if (node.route && !navigate(node.route)) {
            return false;
          }
          return true;
        };
        const handleContextMenu = (event: ReactMouseEvent<HTMLButtonElement>) => {
          const mayUpdateActions = node.onActivate || (node.route && routeToHash(node.route) !== routeToHash(route));
          if ((node.drillDown ? node.onActivate?.() === false : !activate()) || (!actions.length && !mayUpdateActions)) {
            setContextMenu(null);
            return;
          }
          event.preventDefault();
          setContextMenu({ position: { x: event.clientX, y: event.clientY }, nodeId: node.id });
        };
        const customContent = node.render?.({
          node,
          active,
          childrenCollapsed: isCollapsed,
          hasChildren,
          searchActive,
          navigate,
          toggleCollapsed: toggleNodeCollapsed,
          actions,
        });
        const itemContent = customContent ?? <SidebarItemContent node={node} />;
        const itemButton = (
          <SidebarItemButton itemLayout={node.itemLayout} active={active} onClick={activate} onContextMenu={handleContextMenu}>
            {itemContent}
          </SidebarItemButton>
        );
        return (
          <div className={`wapp-sidebar-item-wrap ${hasToggleGutter ? "has-toggle-gutter" : ""}`} key={node.id} style={sidebarIndentStyle(level, parentKind)}>
            {hasChildren ? <button type="button" className="wapp-tree-toggle" aria-expanded={!isCollapsed} aria-label={toggleAriaLabel} disabled={searchActive} onClick={toggleNodeCollapsed}>{isCollapsed ? "▶" : "▼"}</button> : null}
            {node.swipeActions?.length ? (
              <SwipeActions title={node.title} actions={node.swipeActions} open={openSwipeId === node.id} onOpenChange={(open) => setOpenSwipeId(open ? node.id : null)}>
                {itemButton}
              </SwipeActions>
            ) : node.drillDown && !node.onActivate && actions.length ? (
              <div className="wapp-sidebar-detail">
                {itemButton}
                <ActionMenu ariaLabel={`Actions for ${node.title}`} items={actions} triggerVariant="ghost" triggerSize="compact" />
              </div>
            ) : itemButton}
            {hasChildren ? (
              <Collapsible open={!isCollapsed} className="wapp-sidebar-children">
                <SidebarTreeLevel nodes={node.children ?? []} route={route} navigate={navigate} collapsed={collapsed} toggleCollapsed={toggleCollapsed} searchActive={searchActive} showSection={showSection} level={level + 1} parentKind="item" openSwipeId={openSwipeId} setOpenSwipeId={setOpenSwipeId} />
              </Collapsible>
            ) : null}
          </div>
        );
        })}
      </AnimatedList>
      <ContextMenu items={contextActions} position={contextMenuReady ? contextMenu?.position ?? null : null} ariaLabel={contextNode ? `Actions for ${contextNode.title}` : "Actions"} onClose={() => setContextMenu(null)} />
    </>
  );
}
