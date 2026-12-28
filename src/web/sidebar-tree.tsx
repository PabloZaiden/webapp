import { useEffect, useState, type ComponentPropsWithoutRef, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { ActionMenu, Badge, ContextMenu, formatStatusLabel, type ContextMenuPosition } from "./components";
import { AnimatedList, Collapsible } from "./motion";
import { routeMatches, routeToHash } from "./routing";
import type { SidebarCollapsedState } from "./sidebar-state";
import type { SidebarItemLayout, SidebarNode, WebAppRoute } from "./sidebar/types";
import { SwipeActions } from "./sidebar/swipe-actions";

type SidebarTreeParentKind = "root" | "section" | "item";

export type SidebarTreeProps = {
  nodes: SidebarNode[];
  route: WebAppRoute;
  navigate: (route: WebAppRoute, reason?: "context") => boolean;
  collapsed: SidebarCollapsedState;
  toggleCollapsed: (id: string, isCollapsed: boolean) => void;
  searchActive: boolean;
  showSection: (id: string | null) => void;
  back?: ReactNode;
  pinned?: boolean;
  level?: number;
  parentKind?: SidebarTreeParentKind;
  openSwipeId?: string | null;
  onOpenSwipeIdChange?: (id: string | null) => void;
};

function sidebarIndentStyle(level: number, parentKind: SidebarTreeParentKind): { marginLeft?: string } | undefined {
  if (level <= 1 || parentKind === "item") {
    return undefined;
  }
  const baseIndentRem = level * 0.375;
  const nestedSectionIndentRem = parentKind === "section" && level > 1 ? 0.875 : 0;
  return { marginLeft: `${baseIndentRem + nestedSectionIndentRem}rem` };
}

export function SidebarTree(props: SidebarTreeProps) {
  const [uncontrolledOpenSwipeId, setUncontrolledOpenSwipeId] = useState<string | null>(null);
  const controlled = props.onOpenSwipeIdChange !== undefined;
  const openSwipeId = controlled ? (props.openSwipeId ?? null) : uncontrolledOpenSwipeId;
  const setOpenSwipeId = controlled ? props.onOpenSwipeIdChange! : setUncontrolledOpenSwipeId;
  const routeKey = routeToHash(props.route);
  useEffect(() => {
    if (!controlled) setUncontrolledOpenSwipeId(null);
  }, [controlled, routeKey, props.searchActive]);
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

export function SidebarItemContent({ node, subtitle = node.subtitle, metadata, titleIcon, badgePrefix }: {
  node: SidebarNode;
  subtitle?: ReactNode;
  metadata?: ReactNode;
  titleIcon?: ReactNode;
  badgePrefix?: ReactNode;
}) {
  const badgeLabel = node.badge ? formatStatusLabel(node.badge) : "";
  const isTextBadge = node.badgeAppearance === "text";
  const badge = node.badge ? <Badge
    variant={node.badgeVariant}
    appearance={isTextBadge ? "text" : "pill"}
    className={`wapp-sidebar-badge${isTextBadge ? " wapp-sidebar-badge-text" : ""}`}
    title={badgeLabel}
    aria-label={badgeLabel}
  >{isTextBadge ? badgeLabel : " "}</Badge> : null;
  const hasBadgePrefix = badgePrefix !== null && badgePrefix !== undefined && typeof badgePrefix !== "boolean" && badgePrefix !== "";
  const trailing = hasBadgePrefix ? (
    <span className="wapp-sidebar-badge-group">
      {badgePrefix}
      {badge}
    </span>
  ) : badge;
  return <>
    <span>
      <strong>{titleIcon && <span className="wapp-sidebar-title-icon">{titleIcon}</span>}{node.title}</strong>
      {subtitle ? <small>{subtitle}</small> : null}
      {metadata ? <span className="wapp-sidebar-item-metadata">{metadata}</span> : null}
    </span>
    {trailing}
  </>;
}

type SidebarTreeLevelProps = SidebarTreeProps & {
  openSwipeId: string | null;
  setOpenSwipeId: (id: string | null) => void;
};

function SidebarTreeLevel({ nodes, route, navigate, collapsed, toggleCollapsed, searchActive, showSection, back, pinned, level = 0, parentKind = "root", openSwipeId, setOpenSwipeId }: SidebarTreeLevelProps) {
  const [contextMenu, setContextMenu] = useState<{ position: ContextMenuPosition; nodeId: string } | null>(null);
  const showsChildren = (node: SidebarNode) => (searchActive || !node.drillDown) && Boolean(node.children?.length);
  const hasToggleGutter = nodes.some((node) => node.type === "item" && showsChildren(node));
  const contextNode = contextMenu ? nodes.find((node) => node.id === contextMenu.nodeId) : undefined;
  const contextActions = contextNode?.contextActions ?? contextNode?.actions ?? [];
  const contextMenuReady = contextNode && (contextNode.drillDown || !contextNode.route || routeMatches(contextNode.route, route)) && contextActions.length > 0;
  return (
    <>
      <AnimatedList className={`wapp-sidebar-tree-level wapp-sidebar-tree-level-${level}`}>
        {nodes.map((node, index) => {
        const backButton = index === 0 ? back : null;
        const hasChildren = showsChildren(node);
        const storedIsCollapsed = collapsed[node.id] ?? node.defaultCollapsed ?? false;
        const fixed = node.type === "section" && (searchActive || !!node.sectionStyle);
        const isCollapsed = fixed || (searchActive && hasChildren) ? false : storedIsCollapsed;
        const toggleAriaLabel = searchActive ? `Toggling unavailable during search for ${node.title}` : `${isCollapsed ? "Expand" : "Collapse"} ${node.title}`;
        const toggleNodeCollapsed = () => {
          if (!searchActive) {
            toggleCollapsed(node.id, storedIsCollapsed);
          }
        };
        if (node.type === "section") {
          return (
            <section className={`wapp-sidebar-section ${level === 0 ? "top" : "nested"}`} data-style={searchActive ? "label" : node.sectionStyle} key={node.id}>
              {(searchActive || node.sectionStyle !== "hidden") && <div className="wapp-sidebar-section-title" style={sidebarIndentStyle(level, parentKind)}>
                {backButton}
                {hasChildren && !fixed ? (
                  <button type="button" aria-expanded={!isCollapsed} aria-label={toggleAriaLabel} onClick={toggleNodeCollapsed}>
                    {node.sectionIcon}{node.title}
                    {node.badge && <small>{node.badge}</small>}
                    <svg className="wapp-svg wapp-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
                  </button>
                ) : (
                  <div className="wapp-sidebar-section-label">
                    {node.sectionIcon}
                    {node.title}
                  </div>
                )}
                {(fixed || !hasChildren) && node.badge ? <small>{node.badge}</small> : null}
                {node.action && "sectionId" in node.action ? (
                  <button type="button" className="wapp-sidebar-action wapp-sidebar-shortcut" title={node.action.title} aria-label={node.action.title}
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
                    {node.action.icon === "+" ? <svg className="wapp-svg" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4v16M4 12h16" /></svg> : node.action.icon}
                    {node.action.label ?? "New"}
                  </button>
                ) : null}
              </div>}
              {hasChildren ? (
                <Collapsible open={!isCollapsed} animateOnMount={false} className="wapp-sidebar-collapsible">
                  <SidebarTreeLevel nodes={node.children ?? []} route={route} navigate={navigate} collapsed={collapsed} toggleCollapsed={toggleCollapsed} searchActive={searchActive} showSection={showSection} pinned={pinned} level={level + 1} parentKind="section" openSwipeId={openSwipeId} setOpenSwipeId={setOpenSwipeId} />
                </Collapsible>
              ) : null}
              {!hasChildren && level === 0 ? <div className={node.emptyIcon ? "wapp-sidebar-complete" : "wapp-sidebar-empty"}>
                {node.emptyIcon}{node.emptyLabel ?? "No items."}
              </div> : null}
            </section>
          );
        }
        const active = routeMatches(node.route, route);
        const actions = node.contextActions ?? node.actions ?? [];
        const activate = (reason?: "context") => {
          if (node.onActivate?.() === false) {
            return false;
          }
          if (node.route && !navigate(node.route, reason)) {
            return false;
          }
          return true;
        };
        const handleContextMenu = (event: ReactMouseEvent<HTMLButtonElement>) => {
          const mayUpdateActions = node.onActivate || (node.route && routeToHash(node.route) !== routeToHash(route));
          if ((node.drillDown ? node.onActivate?.() === false : !activate("context")) || (!actions.length && !mayUpdateActions)) {
            setContextMenu(null);
            return;
          }
          event.preventDefault();
          setContextMenu({ position: { x: event.clientX, y: event.clientY }, nodeId: node.id });
        };
        const customContent = node.render?.({
          node,
          pinned,
          active,
          childrenCollapsed: isCollapsed,
          hasChildren,
          searchActive,
          navigate,
          toggleCollapsed: toggleNodeCollapsed,
          actions,
        });
        const itemContent = customContent ?? <SidebarItemContent node={node} titleIcon={pinned && !node.onActivate ? node.pinIcon : undefined} />;
        const itemButton = (
          <SidebarItemButton itemLayout={node.itemLayout} active={active} onClick={() => activate()} onContextMenu={handleContextMenu}>
            {itemContent}
          </SidebarItemButton>
        );
        return (
          <div className={`wapp-sidebar-item-wrap ${hasToggleGutter && !backButton ? "has-toggle-gutter" : ""}`} key={node.id} style={sidebarIndentStyle(level, parentKind)}>
            {backButton}
            {hasChildren ? <button type="button" className="wapp-tree-toggle" aria-expanded={!isCollapsed} aria-label={toggleAriaLabel} disabled={searchActive} onClick={toggleNodeCollapsed}>
              <svg className="wapp-svg" aria-hidden="true" viewBox="0 0 24 24"><path d={isCollapsed ? "M9 5l7 7-7 7" : "M5 9l7 7 7-7"} /></svg>
            </button> : null}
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
              <Collapsible open={!isCollapsed} animateOnMount={false} className="wapp-sidebar-children">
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
