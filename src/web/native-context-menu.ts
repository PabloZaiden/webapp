import { isDestructiveActionMenuItem, normalizeActionMenuGroup, partitionActionMenuItems, submitActionMenuForm } from "./action-menu-item";
import type { ActionMenuItem } from "./sidebar/types";

export interface NativeContextMenuItem {
  id: string;
  label: string;
  systemImage?: string;
  group?: string;
  groupLabel?: string;
  disabled: boolean;
  destructive: boolean;
}

export interface NativeContextMenuRequest {
  version: 1;
  x: number;
  y: number;
  ariaLabel?: string;
  items: NativeContextMenuItem[];
}

export interface NativeContextMenuHost {
  show(request: NativeContextMenuRequest): Promise<string | null>;
}

declare global {
  interface Window {
    webappNativeContextMenu?: NativeContextMenuHost;
  }
}

export interface PreparedNativeContextMenu {
  request: NativeContextMenuRequest;
  itemsById: Map<string, ActionMenuItem>;
}

function assignNativeContextMenuIds(
  items: readonly ActionMenuItem[],
): Array<{ id: string; item: ActionMenuItem }> {
  const orderedItems = partitionActionMenuItems(items).flat();
  const usedIds = new Set<string>();
  return orderedItems.map((item, index) => {
    const baseId = item.id?.trim() ? item.id.trim() : `action-${index}`;
    let id = baseId;
    let suffix = 1;
    while (usedIds.has(id)) {
      id = `${baseId}:${suffix++}`;
    }
    usedIds.add(id);
    return { id, item };
  });
}

export function prepareNativeContextMenu(
  items: readonly ActionMenuItem[],
  position: { x: number; y: number },
  ariaLabel?: string,
): PreparedNativeContextMenu {
  const entries = assignNativeContextMenuIds(items);
  const itemsById = new Map<string, ActionMenuItem>();
  const nativeItems: NativeContextMenuItem[] = entries.map(({ id, item }) => {
    itemsById.set(id, item);
    const group = normalizeActionMenuGroup(item.group);
    const groupLabel = normalizeActionMenuGroup(item.groupLabel);
    return {
      id,
      label: item.label,
      ...(item.systemImage ? { systemImage: item.systemImage } : {}),
      ...(group ? { group } : {}),
      ...(groupLabel ? { groupLabel } : {}),
      disabled: item.disabled === true,
      destructive: isDestructiveActionMenuItem(item),
    };
  });
  return {
    request: {
      version: 1,
      x: position.x,
      y: position.y,
      ...(ariaLabel ? { ariaLabel } : {}),
      items: nativeItems,
    },
    itemsById,
  };
}

export function resolveNativeContextMenuSelection(
  selectedId: string,
  openedItemsById: ReadonlyMap<string, ActionMenuItem>,
  currentItems: readonly ActionMenuItem[],
): ActionMenuItem | undefined {
  const opened = openedItemsById.get(selectedId);
  if (!opened) return undefined;
  const currentById = new Map(assignNativeContextMenuIds(currentItems).map(({ id, item }) => [id, item]));
  const current = currentById.get(selectedId);
  if (!current || current.disabled) return undefined;
  if (!opened.id?.trim()) {
    if (
      current.label !== opened.label
      || isDestructiveActionMenuItem(current) !== isDestructiveActionMenuItem(opened)
    ) {
      return undefined;
    }
  }
  return current;
}

export function invokeActionMenuItem(item: ActionMenuItem): void {
  if (item.disabled) return;
  if (item.form !== undefined) {
    submitActionMenuForm(item);
    return;
  }
  item.onAction();
}
