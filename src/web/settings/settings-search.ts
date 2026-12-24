import type { SettingsCategory, SettingsRow, SettingsSection } from "../root-types";

export type SettingsSearchEntry = {
  id?: string;
  title: string;
  description?: string;
  keywords?: readonly string[];
  targetId?: string;
  fallbackTargetId?: string;
};

export type SettingsSearchItem = {
  id: string;
  categoryId: string;
  title: string;
  subtitle?: string;
  description?: string;
  keywords?: readonly string[];
  targetId?: string;
  fallbackTargetId?: string;
};

export type SettingsSearchOptions = {
  items: readonly SettingsSearchItem[];
  placeholder?: string;
  emptyMessage?: string;
  keyboardNavigation?: "combobox" | "native";
};

export type SearchableSettingsCategory = SettingsCategory & {
  keywords?: readonly string[];
  searchItems?: readonly SettingsSearchEntry[];
};

export interface BuildSettingsSearchItemsOptions {
  categories: readonly SearchableSettingsCategory[];
  sections?: readonly SettingsSection[];
  showAppearance?: boolean;
  allowCustomCss?: boolean;
  hasVersion?: boolean;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function mergeKeywords(...lists: (readonly string[] | undefined)[]): string[] | undefined {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const raw of list) {
      if (typeof raw !== "string") continue;
      const value = raw.trim();
      if (!value) continue;
      const key = normalizeSearchText(value);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(value);
    }
  }
  return result.length ? result : undefined;
}

function extractActionLabels(actions: SettingsRow["actions"]): string[] | undefined {
  if (!Array.isArray(actions)) return undefined;
  const labels: string[] = [];
  for (const action of actions) {
    if (
      action
      && typeof action === "object"
      && "label" in action
      && typeof (action as { label?: unknown }).label === "string"
    ) {
      labels.push((action as { label: string }).label);
    }
  }
  return labels.length > 0 ? labels : undefined;
}

function joinSubtitle(categoryTitle: string, sectionTitle?: string): string {
  if (!sectionTitle || normalizeSearchText(sectionTitle) === normalizeSearchText(categoryTitle)) {
    return categoryTitle;
  }
  return `${categoryTitle} › ${sectionTitle}`;
}

export function settingsRowTargetId(sectionId: string, rowId: string): string {
  return `wapp-row:${encodeURIComponent(sectionId)}:${encodeURIComponent(rowId)}`;
}

export function buildSettingsSearchItems({
  categories,
  sections = [],
  showAppearance = false,
  allowCustomCss = false,
  hasVersion = false,
}: BuildSettingsSearchItemsOptions): SettingsSearchItem[] {
  const items: SettingsSearchItem[] = [];
  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const sectionsByCategory = new Map<string, SettingsSection[]>();

  for (const section of sections) {
    const categoryId = section.category?.id ?? "general";
    if (!categoryMap.has(categoryId)) continue;
    const list = sectionsByCategory.get(categoryId);
    if (list) list.push(section);
    else sectionsByCategory.set(categoryId, [section]);
  }

  for (const category of categories) {
    const categorySections = sectionsByCategory.get(category.id) ?? [];
    const categoryTitleNorm = normalizeSearchText(category.title);
    const categoryEntries = category.searchItems ?? [];
    const hasMatchingSectionTitle = categorySections.some(
      (section) => normalizeSearchText(section.title) === categoryTitleNorm,
    );
    const hasMatchingEntryTitle = categoryEntries.some(
      (entry) => normalizeSearchText(entry.title) === categoryTitleNorm,
    );

    if (!hasMatchingSectionTitle && !hasMatchingEntryTitle) {
      items.push({
        id: `category:${category.id}`,
        categoryId: category.id,
        title: category.title,
        keywords: mergeKeywords(category.keywords),
      });
    }

    if (category.id === "appearance" && showAppearance) {
      items.push(
        {
          id: "appearance:color-mode",
          categoryId: "appearance",
          title: "Color mode",
          subtitle: category.title,
          keywords: ["theme", "dark", "light", "system"],
          targetId: "wapp-appearance-color-mode",
        },
        {
          id: "appearance:theme",
          categoryId: "appearance",
          title: "Theme",
          subtitle: category.title,
          keywords: ["palette", "visual", "style", "graphite"],
          targetId: "wapp-appearance-theme",
        },
      );
      if (allowCustomCss) {
        items.push({
          id: "appearance:custom-theme",
          categoryId: "appearance",
          title: "Custom theme",
          subtitle: category.title,
          keywords: ["css", "stylesheet", "edit css", "import css"],
          targetId: "wapp-appearance-custom-css",
        });
      }
      items.push({
        id: "appearance:theme-library",
        categoryId: "appearance",
        title: "Theme library",
        subtitle: category.title,
        keywords: ["export theme", "import theme", "reset", "remove theme"],
        targetId: "wapp-appearance-theme-library",
      });
    }

    for (let index = 0; index < categoryEntries.length; index += 1) {
      const entry = categoryEntries[index]!;
      items.push({
        id: `${category.id}:entry:${entry.id ?? index}`,
        categoryId: category.id,
        title: entry.title,
        subtitle: category.title,
        description: entry.description,
        keywords: mergeKeywords(
          normalizeSearchText(entry.title) === categoryTitleNorm ? category.keywords : undefined,
          entry.keywords,
        ),
        targetId: entry.targetId ?? entry.id,
        fallbackTargetId: entry.fallbackTargetId,
      });
    }

    for (const section of categorySections) {
      const sectionRows = section.rows ?? [];
      const sectionEntries = section.searchItems ?? [];
      const sameTitleAsCategory = normalizeSearchText(section.title) === categoryTitleNorm;
      const sectionKeywords = mergeKeywords(
        sameTitleAsCategory ? category.keywords : undefined,
        section.keywords,
      );

      items.push({
        id: `${category.id}:section:${section.id}`,
        categoryId: category.id,
        title: section.title,
        subtitle: sameTitleAsCategory ? undefined : category.title,
        description: section.description,
        keywords: sectionKeywords,
        targetId: section.id,
      });

      const childSubtitle = joinSubtitle(category.title, section.title);
      for (const row of sectionRows) {
        const actionLabels = extractActionLabels(row.actions);
        items.push({
          id: `${category.id}:section:${section.id}:row:${row.id}`,
          categoryId: category.id,
          title: row.title,
          subtitle: childSubtitle,
          description: row.description,
          keywords: mergeKeywords(row.keywords, actionLabels),
          targetId: settingsRowTargetId(section.id, row.id),
          fallbackTargetId: section.id,
        });
      }

      for (let index = 0; index < sectionEntries.length; index += 1) {
        const entry = sectionEntries[index]!;
        items.push({
          id: `${category.id}:section:${section.id}:entry:${entry.id ?? index}`,
          categoryId: category.id,
          title: entry.title,
          subtitle: childSubtitle,
          description: entry.description,
          keywords: mergeKeywords(entry.keywords),
          targetId: entry.targetId ?? entry.id,
          fallbackTargetId: entry.fallbackTargetId ?? section.id,
        });
      }
    }

    if (
      category.id === "about"
      && hasVersion
      && !categoryEntries.some((entry) => normalizeSearchText(entry.title) === "version")
    ) {
      items.push({
        id: "about:version",
        categoryId: "about",
        title: "Version",
        subtitle: category.title,
        keywords: ["build", "release"],
        targetId: "wapp-about-version",
      });
    }
  }

  return items;
}

function hasWordBoundaryMatch(text: string, token: string): boolean {
  let index = text.indexOf(token);
  while (index !== -1) {
    if (index === 0 || !/[a-z0-9]/.test(text[index - 1]!)) {
      return true;
    }
    index = text.indexOf(token, index + 1);
  }
  return false;
}

export function filterSettingsSearchItems(
  items: readonly SettingsSearchItem[],
  query: string,
  categories?: readonly SettingsCategory[],
): SettingsSearchItem[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const categoryTitles = categories
    ? new Map(categories.map((category) => [category.id, category.title]))
    : undefined;

  const ranked: Array<{ item: SettingsSearchItem; score: number; index: number }> = [];

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    if (categoryTitles && !categoryTitles.has(item.categoryId)) continue;

    const titleNorm = normalizeSearchText(item.title);
    const subtitleNorm = normalizeSearchText(item.subtitle ?? categoryTitles?.get(item.categoryId) ?? "");
    const descriptionNorm = normalizeSearchText(item.description ?? "");
    const keywordsNorm = (item.keywords ?? []).map(normalizeSearchText).filter(Boolean);
    const combined = [titleNorm, subtitleNorm, descriptionNorm, ...keywordsNorm].filter(Boolean).join(" ");

    if (!tokens.every((token) => combined.includes(token))) continue;

    let score = 0;
    if (titleNorm === normalizedQuery) score += 1000;
    else if (titleNorm.startsWith(normalizedQuery)) score += 600;
    else if (titleNorm.includes(normalizedQuery)) score += 400;

    if (keywordsNorm.some((keyword) => keyword === normalizedQuery)) score += 350;
    else if (keywordsNorm.some((keyword) => keyword.startsWith(normalizedQuery))) score += 250;

    for (const token of tokens) {
      if (hasWordBoundaryMatch(titleNorm, token)) score += 120;
      else if (titleNorm.includes(token)) score += 80;
      else if (keywordsNorm.some((keyword) => keyword.includes(token))) score += 60;
      else if (descriptionNorm.includes(token)) score += 30;
      else if (subtitleNorm.includes(token)) score += 20;
    }

    if (item.targetId) score += 5;

    ranked.push({ item, score, index });
  }

  ranked.sort((left, right) => right.score - left.score || left.index - right.index);
  return ranked.map((entry) => entry.item);
}
