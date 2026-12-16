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

export function prepareNativeContextMenu(
  items: readonly ActionMenuItem[],
  position: { x: number; y: number },
  ariaLabel?: string,
): PreparedNativeContextMenu {
  const orderedItems = partitionActionMenuItems(items).flat();
  const itemsById = new Map<string, ActionMenuItem>();
  const usedIds = new Set<string>();
  const nativeItems: NativeContextMenuItem[] = orderedItems.map((item, index) => {
    const baseId = item.id?.trim() ? item.id.trim() : `action-${index}`;
    let id = baseId;
    let suffix = 1;
    while (usedIds.has(id)) {
      id = `${baseId}:${suffix++}`;
    }
    usedIds.add(id);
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

export function invokeActionMenuItem(item: ActionMenuItem): void {
  if (item.disabled) return;
  if (item.form !== undefined) {
    submitActionMenuForm(item);
    return;
  }
  item.onAction();
}
