import { describe, expect, test } from "bun:test";
import { getActionMenuSectionLabel, partitionActionMenuItems, splitQuickActionMenuItems } from "../src/web/action-menu-item";
import {
  invokeActionMenuItem,
  prepareNativeContextMenu,
  resolveNativeContextMenuSelection,
} from "../src/web/native-context-menu";
import { nativeMenuAction } from "../src/web/native-toolbar";
import type { ActionMenuItem } from "../src/web/sidebar/types";

const noop = () => {};

describe("action menu grouping and native context menu preparation", () => {
  test("partitions items by contiguous group and moves destructive items into the final section", () => {
    const items: ActionMenuItem[] = [
      { id: "delete", label: "Delete", destructive: true, onAction: noop },
      { id: "plan", label: "Plan", group: "inspect", onAction: noop },
      { id: "diff", label: "Diff", group: " inspect ", onAction: noop },
      { id: "workspace", label: "Go to workspace", group: "navigate", onAction: noop },
      { id: "rename", label: "Rename", group: "manage", onAction: noop },
      { id: "pin", label: "Pin to sidebar", group: "manage", onAction: noop },
      { id: "purge", label: "Purge runs", destructive: true, onAction: noop },
    ];

    const sections = partitionActionMenuItems(items);
    expect(sections.map((section) => section.map((item) => item.id))).toEqual([
      ["plan", "diff"],
      ["workspace"],
      ["rename", "pin"],
      ["delete", "purge"],
    ]);
  });

  test("keeps ungrouped non-destructive items in one section and separates destructive items", () => {
    const items: ActionMenuItem[] = [
      { id: "a", label: "Open", onAction: noop },
      { id: "b", label: "Rename", group: "   ", onAction: noop },
      { id: "c", label: "Delete permanently", onAction: noop },
    ];

    const sections = partitionActionMenuItems(items);
    expect(sections.map((section) => section.map((item) => item.id))).toEqual([
      ["a", "b"],
      ["c"],
    ]);
  });

  test("prepares native context menu request with stable unique IDs and normalized groups", () => {
    const items: ActionMenuItem[] = [
      { id: "delete", label: "Delete", systemImage: "trash", destructive: true, onAction: noop },
      { id: "open", label: "Open", systemImage: "doc", group: "inspect", onAction: noop },
      { id: "open", label: "Open copy", group: "inspect", disabled: true, onAction: noop },
      { label: "Fallback", group: "manage", onAction: noop },
    ];

    const prepared = prepareNativeContextMenu(items, { x: 120, y: 240 }, "Sidebar item actions");
    expect(prepared.request).toEqual({
      version: 1,
      x: 120,
      y: 240,
      ariaLabel: "Sidebar item actions",
      items: [
        { id: "open", label: "Open", systemImage: "doc", group: "inspect", disabled: false, destructive: false },
        { id: "open:1", label: "Open copy", group: "inspect", disabled: true, destructive: false },
        { id: "action-2", label: "Fallback", group: "manage", disabled: false, destructive: false },
        { id: "delete", label: "Delete", systemImage: "trash", disabled: false, destructive: true },
      ],
    });
    expect(prepared.itemsById.get("open")?.label).toBe("Open");
    expect(prepared.itemsById.get("open:1")?.label).toBe("Open copy");
    expect(prepared.itemsById.get("action-2")?.label).toBe("Fallback");
    expect(prepared.itemsById.get("delete")?.label).toBe("Delete");
  });

  test("preserves normalized group and groupLabel on nativeMenuAction and resolves section labels", () => {
    const action = nativeMenuAction(
      { id: "rename", label: "Rename", systemImage: "pencil", group: " manage ", groupLabel: " Manage ", onAction: noop },
      "page.menu.rename",
    );
    expect(action.group).toBe("manage");
    expect(action.groupLabel).toBe("Manage");
    expect(action.destructive).toBe(false);

    expect(getActionMenuSectionLabel([
      { id: "a", label: "A" },
      { id: "b", label: "B", groupLabel: " Manage " },
    ])).toBe("Manage");
    expect(getActionMenuSectionLabel([
      { id: "delete", label: "Delete", groupLabel: "Danger", destructive: true },
    ])).toBeUndefined();
  });

  test("merges non-contiguous items sharing a group key and splits quick action rows when 2+ items qualify", () => {
    const items: ActionMenuItem[] = [
      { id: "nav", label: "Go to workspace", group: "navigate", onAction: noop },
      { id: "rename", label: "Rename", group: "manage", onAction: noop },
      { id: "activity", label: "Activity", group: "inspect", quick: true, onAction: noop },
      { id: "plan", label: "Plan", group: "inspect", onAction: noop },
      { id: "pin", label: "Pin to sidebar", group: "manage", onAction: noop },
      { id: "delete", label: "Delete", destructive: true, quick: true, onAction: noop },
    ];

    const split = splitQuickActionMenuItems(items);
    expect(split.quick.map((item) => item.id)).toEqual(["activity", "delete"]);
    expect(partitionActionMenuItems(split.rest).map((s) => s.map((i) => i.id))).toEqual([
      ["nav"],
      ["rename", "pin"],
      ["plan"],
    ]);

    const singleQuick = splitQuickActionMenuItems([
      { id: "only", label: "Only", quick: true, onAction: noop },
      { id: "other", label: "Other", onAction: noop },
    ]);
    expect(singleQuick.quick).toEqual([]);
    expect(singleQuick.rest.map((item) => item.id)).toEqual(["only", "other"]);

    const quickNative = nativeMenuAction(
      {
        id: "delete",
        label: "Delete",
        systemImage: "trash",
        templateImageURL: "/icons/custom-delete.png",
        quick: true,
        destructive: true,
        onAction: noop,
      },
      "menu:delete:0",
    );
    expect(quickNative.quick).toBe(true);
    expect(quickNative.destructive).toBe(true);
    expect(quickNative.systemImage).toBe("trash");
    expect(quickNative.templateImageURL).toBe("/icons/custom-delete.png");

    const blankTemplate = nativeMenuAction(
      { id: "plain", label: "Plain", systemImage: "star", templateImageURL: "   ", onAction: noop },
      "menu:plain:1",
    );
    expect(blankTemplate.templateImageURL).toBeUndefined();
  });

  test("revalidates pending native menu selection against current actions", () => {
    const calls: string[] = [];
    const opened: ActionMenuItem[] = [
      { id: "mark-done", label: "Mark as Done", onAction: () => calls.push("stale-done") },
      { label: "Fallback", onAction: () => calls.push("stale-fallback") },
    ];
    const prepared = prepareNativeContextMenu(opened, { x: 10, y: 20 });

    // Replaced callback runs the current callback, not the stale one
    const updatedCallback: ActionMenuItem[] = [
      { id: "mark-done", label: "Mark as Done", onAction: () => calls.push("fresh-done") },
    ];
    const resolvedFresh = resolveNativeContextMenuSelection("mark-done", prepared.itemsById, updatedCallback);
    expect(resolvedFresh).toBeDefined();
    if (resolvedFresh) invokeActionMenuItem(resolvedFresh);
    expect(calls).toEqual(["fresh-done"]);

    // Disabled or removed action is skipped
    const disabled: ActionMenuItem[] = [
      { id: "mark-done", label: "Mark as Done", disabled: true, onAction: () => calls.push("disabled-done") },
    ];
    expect(resolveNativeContextMenuSelection("mark-done", prepared.itemsById, disabled)).toBeUndefined();
    expect(resolveNativeContextMenuSelection("mark-done", prepared.itemsById, [])).toBeUndefined();

    // Unnamed positional item does not match a different shifted item
    const shifted: ActionMenuItem[] = [
      { id: "mark-done", label: "Mark as Done", onAction: noop },
      { label: "Different action", onAction: () => calls.push("wrong") },
    ];
    expect(resolveNativeContextMenuSelection("action-1", prepared.itemsById, shifted)).toBeUndefined();
  });
});
