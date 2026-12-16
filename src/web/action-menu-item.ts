import type { ActionMenuItem } from "./sidebar/types";

export function isDestructiveActionMenuItem(item: Pick<ActionMenuItem, "id" | "label" | "destructive">): boolean {
  return item.destructive === true || item.id?.toLowerCase().includes("delete") === true || item.label.toLowerCase().includes("delete");
}

export function normalizeActionMenuGroup(group: string | undefined): string | undefined {
  const trimmed = group?.trim();
  return trimmed ? trimmed : undefined;
}

export function getActionMenuSectionLabel(
  section: readonly Pick<ActionMenuItem, "id" | "label" | "destructive" | "groupLabel">[],
): string | undefined {
  if (section.length === 0 || section.some((item) => isDestructiveActionMenuItem(item))) {
    return undefined;
  }
  for (const item of section) {
    const label = normalizeActionMenuGroup(item.groupLabel);
    if (label) return label;
  }
  return undefined;
}

export function partitionActionMenuItems<T extends Pick<ActionMenuItem, "id" | "label" | "destructive" | "group">>(
  items: readonly T[],
): T[][] {
  const nonDestructive = items.filter((item) => !isDestructiveActionMenuItem(item));
  const destructive = items.filter((item) => isDestructiveActionMenuItem(item));
  const sections: T[][] = [];
  let currentGroup: string | undefined;
  for (const item of nonDestructive) {
    const group = normalizeActionMenuGroup(item.group);
    if (sections.length === 0 || group !== currentGroup) {
      sections.push([item]);
      currentGroup = group;
    } else {
      sections[sections.length - 1]!.push(item);
    }
  }
  if (destructive.length > 0) {
    sections.push(destructive);
  }
  return sections;
}

export function submitActionMenuForm(item: ActionMenuItem, submitter?: HTMLButtonElement): void {
  if (item.form === undefined) throw new Error("This action does not submit a form.");
  const form = submitter?.form ?? document.getElementById(item.form);
  if (!(form instanceof HTMLFormElement)) throw new Error(`Action form is not mounted: ${item.form}`);
  const button = submitter ?? document.createElement("button");
  if (!submitter) {
    button.type = "submit";
    button.hidden = true;
    button.textContent = item.label;
    if (item.id !== undefined) button.dataset["actionId"] = item.id;
    form.appendChild(button);
  }
  try {
    form.requestSubmit(button);
  } finally {
    if (!submitter) button.remove();
  }
}
