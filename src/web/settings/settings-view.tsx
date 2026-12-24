import { useEffect, useMemo, useState, type ReactNode } from "react";
import { clientScopedStorageKey } from "../preferences";
import { FormSection, Page } from "../components";
import type { SettingsCategory, SettingsSection } from "../root-types";
import type { WebAppRoute } from "../sidebar/types";
import { readStorage, writeStorage } from "../storage";
import { useOptionalAppearance } from "../appearance";
import { SettingsSectionContent } from "./settings-section";
import { SettingsLayout } from "./settings-layout";
import { AppearanceSection } from "./appearance-section";
import {
  buildSettingsSearchItems,
  type SettingsSearchEntry,
  type SettingsSearchOptions,
} from "./settings-search";

export type { SettingsAction, SettingsRow, SettingsSection } from "../root-types";
export type SettingsCategoryContent = SettingsCategory & {
  content?: ReactNode;
  afterSections?: ReactNode;
  searchItems?: readonly SettingsSearchEntry[];
};

export interface SettingsViewProps {
  appName?: string;
  version?: string;
  categories?: readonly SettingsCategoryContent[];
  showAppearance?: boolean;
  search?: boolean | Omit<SettingsSearchOptions, "items">;
  customSections: SettingsSection[];
  route: WebAppRoute;
  navigate(route: WebAppRoute): void;
}

/** Pure visual composition: apps decide which sections and actions are present. */
export function SettingsView({
  appName,
  version,
  categories: configured,
  showAppearance,
  search = true,
  customSections,
  route,
  navigate,
}: SettingsViewProps) {
  const appearance = useOptionalAppearance();
  const categories = new Map<string, SettingsCategoryContent>(
    configured?.map(category => [category.id, category]) ?? [["general", { id: "general", title: "General" }]],
  );
  if (showAppearance && !categories.has("appearance")) {
    categories.set("appearance", { id: "appearance", title: "Appearance" });
  }
  for (const { category } of customSections) if (category && !categories.has(category.id)) categories.set(category.id, category);
  if (version && !categories.has("about")) categories.set("about", { id: "about", title: "About" });
  const categoryList = Array.from(categories.values());
  const first = categories.keys().next().value ?? "general";
  const key = clientScopedStorageKey(`webapp.${(appName ?? "app").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.settings.category`);
  const [remembered, setRemembered] = useState(() => {
    const result = readStorage(key);
    return result.ok && result.value !== null && categories.has(result.value) ? result.value : first;
  });
  const requested = route["category"] ?? remembered;
  const selected = categories.has(requested) ? requested : first;
  const category = categories.get(selected);
  useEffect(() => { setRemembered(selected); writeStorage(key, selected); }, [key, selected]);
  const allowCustomCss = Boolean(showAppearance && appearance?.allowCustomCss);
  const searchItems = useMemo(
    () => (search === false ? [] : buildSettingsSearchItems({
      categories: categoryList,
      sections: customSections,
      showAppearance,
      allowCustomCss,
      hasVersion: Boolean(version),
    })),
    [allowCustomCss, categoryList, customSections, search, showAppearance, version],
  );
  const searchOptions = search === false
    ? undefined
    : {
      items: searchItems,
      ...(typeof search === "object" ? search : undefined),
    };
  return <Page layout="full"><SettingsLayout
    categories={categoryList}
    category={selected}
    onCategoryChange={nextCategory => navigate({ view: "settings", category: nextCategory })}
    search={searchOptions}
  >
    <div key={selected}>
      {selected === "appearance" && showAppearance ? <AppearanceSection /> : null}
      {category?.content}
      {customSections.filter(section => (section.category?.id ?? "general") === selected)
        .map(section => <SettingsSectionContent key={section.id} section={section} />)}
      {category?.afterSections}
      {selected === "about" && version ? <FormSection title="Version" settingId="wapp-about-version">{appName} {version}</FormSection> : null}
    </div>
  </SettingsLayout></Page>;
}
