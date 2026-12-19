import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { ActionMenu, Button } from "./components";
import type { HeaderPrimaryStore } from "./header-actions";
import type { ActionMenuItem } from "./sidebar/types";

export function HeaderActionBar({ primary, overflow, headerRef, ariaLabel, nativePresentation = false, nativePrimaryPresented = false, onPrimaryCollapsedChange }: {
  primary: HeaderPrimaryStore;
  overflow: ActionMenuItem[];
  headerRef: RefObject<HTMLElement | null>;
  ariaLabel: string;
  nativePresentation?: boolean;
  nativePrimaryPresented?: boolean;
  onPrimaryCollapsedChange?: (collapsed: boolean) => void;
}) {
  const actions = useSyncExternalStore(primary.subscribe, primary.getSnapshot, primary.getSnapshot);
  const primaryRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef(false);
  const restorePrimaryFocusRef = useRef<string | undefined>(undefined);
  const onPrimaryCollapsedChangeRef = useRef(onPrimaryCollapsedChange);
  onPrimaryCollapsedChangeRef.current = onPrimaryCollapsedChange;
  const [collapsed, setCollapsed] = useState(false);
  const effectiveCollapsed = actions.length > 0 && collapsed;
  const hiddenPrimary = nativePresentation ? nativePrimaryPresented : effectiveCollapsed;

  useLayoutEffect(() => {
    onPrimaryCollapsedChangeRef.current?.(effectiveCollapsed);
  }, [effectiveCollapsed]);

  useLayoutEffect(() => () => {
    onPrimaryCollapsedChangeRef.current?.(false);
  }, []);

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
      const menuWidth = !nativePresentation && overflow.length ? (menuRef.current?.getBoundingClientRect().width ?? 0) + 8 : 0;
      const gap = parseFloat(style.columnGap) || 0;
      const auxiliaryWidth = [...header.children]
        .filter((child) => child !== title && child !== content.parentElement)
        .reduce((total, child) => total + child.getBoundingClientRect().width + gap, 0);
      const collapse = content.getBoundingClientRect().width + menuWidth > Math.max(0, width / 2 - auxiliaryWidth);
      if (collapse && content.contains(document.activeElement)) restoreFocusRef.current = true;
      if (!collapse && collapsed) {
        const active = document.activeElement;
        const trigger = menuButtonRef.current;
        const menuId = trigger?.getAttribute("aria-controls");
        const menu = menuId ? document.getElementById(menuId) : null;
        const actionId = active?.getAttribute("data-action-id");
        const isPrimary = actionId && [...content.querySelectorAll<HTMLButtonElement>("button")].some((button) => button.dataset["actionId"] === actionId);
        if (menu?.contains(active) && isPrimary) {
          restorePrimaryFocusRef.current = actionId;
        } else if (!overflow.length && active === trigger) {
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
  }, [actions, collapsed, headerRef, overflow.length, nativePresentation]);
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
  const menuActions = nativePresentation ? [] : [
    ...(hiddenPrimary ? actions.map((action, index) => ({ ...action, id: action.id ?? `${action.label}:${index}`, disabled: action.disabled || action.loading })) : []),
    ...overflow,
  ];
  const buttons = actions.map((action, index) => <Button key={action.id ?? `${action.label}:${index}`} size="sm" variant="primary"
    tone={action.destructive ? "danger" : "neutral"}
    data-action-id={action.id ?? `${action.label}:${index}`}
    type={action.form !== undefined ? "submit" : "button"} form={action.form}
    loading={action.loading} disabled={action.disabled} onClick={action.onAction}>
    {action.icon}{action.label}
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
