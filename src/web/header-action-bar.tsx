import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { ActionMenu, Button } from "./components";
import type { HeaderPrimaryStore } from "./header-actions";
import type { HeaderPrimaryAction } from "./root-types";
import type { ActionMenuItem } from "./sidebar/types";

function mergePrimaryMenuItem(
  overflowItem: ActionMenuItem | undefined,
  action: HeaderPrimaryAction,
  id: string,
): ActionMenuItem {
  if (!overflowItem) {
    return { ...action, id, disabled: action.disabled || action.loading };
  }
  return {
    ...action,
    id,
    icon: action.icon ?? overflowItem.icon,
    systemImage: action.systemImage ?? overflowItem.systemImage,
    templateImageURL: action.templateImageURL ?? overflowItem.templateImageURL,
    group: action.group ?? overflowItem.group,
    groupLabel: action.groupLabel ?? overflowItem.groupLabel,
    quick: action.quick ?? overflowItem.quick,
    disabled: action.disabled || action.loading,
  };
}

export function HeaderActionBar({ primary, overflow, headerRef, ariaLabel, nativePresentation = false, nativePrimaryPresented = false }: {
  primary: HeaderPrimaryStore;
  overflow: ActionMenuItem[];
  headerRef: RefObject<HTMLElement | null>;
  ariaLabel: string;
  nativePresentation?: boolean;
  nativePrimaryPresented?: boolean;
}) {
  const actions = useSyncExternalStore(primary.subscribe, primary.getSnapshot, primary.getSnapshot);
  const primaryRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef(false);
  const restorePrimaryFocusRef = useRef<string | undefined>(undefined);
  const [collapsed, setCollapsed] = useState(false);

  const primaryById = new Map<string, HeaderPrimaryAction>();
  const primaryIds = actions.map((action, index) => {
    const id = action.id ?? `${action.label}:${index}`;
    if (!primaryById.has(id)) primaryById.set(id, action);
    return id;
  });
  const hasOtherOverflow = overflow.some((item) => !item.id || !primaryById.has(item.id));

  const effectiveCollapsed = actions.length > 0 && collapsed;
  const hiddenPrimary = nativePresentation ? effectiveCollapsed && nativePrimaryPresented : effectiveCollapsed;

  useLayoutEffect(() => {
    const header = headerRef.current;
    const content = primaryRef.current;
    if (!header || !content || !actions.length) {
      setCollapsed(false);
      return;
    }
    const title = header.querySelector(".wapp-main-header-title");
    function measure() {
      if (!header || !content) return;
      const style = getComputedStyle(header);
      const width = header.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const menuWidth = !nativePresentation && hasOtherOverflow ? (menuRef.current?.getBoundingClientRect().width ?? 0) + 8 : 0;
      const gap = parseFloat(style.columnGap) || 0;
      const auxiliaryWidth = [...header.children]
        .filter((child) => child !== title && child !== content.parentElement)
        .reduce((total, child) => total + child.getBoundingClientRect().width + gap, 0);
      const collapse = content.getBoundingClientRect().width + menuWidth > Math.max(0, width / 2 - auxiliaryWidth);
      if (collapse && content.contains(document.activeElement)) restoreFocusRef.current = true;
      if (!collapse && collapsed && !hasOtherOverflow) {
        const active = document.activeElement;
        const trigger = menuButtonRef.current;
        const menuId = trigger?.getAttribute("aria-controls");
        const menu = menuId ? document.getElementById(menuId) : null;
        const actionId = active?.getAttribute("data-action-id");
        const isPrimary = actionId && [...content.querySelectorAll<HTMLButtonElement>("button")].some((button) => button.dataset["actionId"] === actionId);
        if (menu?.contains(active) && isPrimary) {
          restorePrimaryFocusRef.current = actionId;
        } else if (active === trigger) {
          restorePrimaryFocusRef.current = "";
        }
      }
      setCollapsed(collapse);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(content);
    if (title) observer.observe(title);
    measure();
    return () => observer.disconnect();
  }, [actions, collapsed, hasOtherOverflow, headerRef, nativePresentation]);
  useLayoutEffect(() => {
    if (hiddenPrimary && (restoreFocusRef.current || primaryRef.current?.contains(document.activeElement))) {
      (menuButtonRef.current ?? headerRef.current?.querySelector<HTMLElement>("h1"))?.focus();
      restoreFocusRef.current = false;
    }
    if (!hiddenPrimary && restorePrimaryFocusRef.current !== undefined) {
      const buttons = [...(primaryRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
      const target = buttons.find((button) => button.dataset["actionId"] === restorePrimaryFocusRef.current) ?? buttons[0] ?? primaryRef.current;
      target?.focus();
      restorePrimaryFocusRef.current = undefined;
    }
  }, [hiddenPrimary, headerRef]);
  if (nativePresentation ? !actions.length : !actions.length && !overflow.length) return null;
  const matchedPrimaryIds = new Set<string>();
  const mergedOverflow = overflow.map((item) => {
    if (!item.id) return item;
    const primaryMatch = primaryById.get(item.id);
    if (!primaryMatch) return item;
    matchedPrimaryIds.add(item.id);
    return mergePrimaryMenuItem(item, primaryMatch, item.id);
  });
  const extraPrimaryItems = actions.flatMap((action, index) => {
    const id = primaryIds[index]!;
    if (matchedPrimaryIds.has(id)) return [];
    return [mergePrimaryMenuItem(undefined, action, id)];
  });
  const menuActions = nativePresentation || (!hiddenPrimary && !hasOtherOverflow)
    ? []
    : [...extraPrimaryItems, ...mergedOverflow];
  const buttons = actions.map((action, index) => <Button key={action.id ?? `${action.label}:${index}`} size="sm" variant="primary"
    icon={action.icon}
    tone={action.destructive ? "danger" : "neutral"}
    data-action-id={action.id ?? `${action.label}:${index}`}
    type={action.form !== undefined ? "submit" : "button"} form={action.form}
    loading={action.loading} disabled={action.disabled} onClick={action.onAction}>
    {action.label}
  </Button>);
  const collapsedOnly = nativePresentation && hiddenPrimary;
  return <div className={`wapp-main-header-actions wapp-route-fade${collapsedOnly ? " wapp-main-header-actions-collapsed-only" : ""}`}>
    <div ref={primaryRef} tabIndex={-1} className={`wapp-header-primary${hiddenPrimary ? " wapp-header-primary-collapsed" : ""}`} aria-hidden={hiddenPrimary || undefined}>
      {buttons}
    </div>
    {menuActions.length ? <div ref={menuRef}><ActionMenu
      items={menuActions} ariaLabel={ariaLabel} buttonRef={menuButtonRef}
      trigger={<svg aria-hidden="true" viewBox="0 0 24 24" className="wapp-svg">
        <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
      </svg>}
    /></div> : null}
  </div>;
}
