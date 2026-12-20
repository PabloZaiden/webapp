import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createAppearanceCatalog, SAFE_THEME_PARAMETER, type AppearanceCatalogOptions, type AppearancePreference, type AppearanceTheme } from "../contracts";
import { clientScopedStorageKey, getWebAppPreferenceAdapter } from "./preferences";
import { useLiveQuery } from "./realtime/useLiveQuery";
import { useWebAppRuntime } from "./runtime";
import { readStorage, writeStorage } from "./storage";
import { ThemeStyles } from "./theme-style";

export interface WebAppAppearanceAdapter {
  load(signal: AbortSignal): Promise<AppearancePreference>;
  save(value: AppearancePreference, signal: AbortSignal): Promise<void>;
  subscribe?(invalidate: () => void): () => void;
}

export interface WebAppAppearanceOptions extends AppearanceCatalogOptions {
  adapter?: WebAppAppearanceAdapter;
  storageKey?: string;
  fileBrand?: string;
}

interface AppearanceState {
  saved: AppearancePreference;
  draft: AppearancePreference;
  dirty: boolean;
  themes: readonly AppearanceTheme[];
  selected: AppearanceTheme;
  defaultThemeId: string;
  allowCustomCss: boolean;
  fileBrand: string;
  safeTheme: boolean;
  resumeThemes(): void;
  pending: boolean;
  error?: Error;
  preview(value: AppearancePreference | undefined): void;
  save(value: AppearancePreference): Promise<void>;
  retry(): Promise<void>;
}

const AppearanceContext = createContext<AppearanceState | null>(null);

function isSafeTheme() {
  return typeof location !== "undefined" && new URLSearchParams(location.search).get(SAFE_THEME_PARAMETER) === "1";
}

export function AppearanceProvider({ options, children }: { options?: WebAppAppearanceOptions; children: ReactNode }) {
  const { themes, defaultThemeId, allowCustomCss = false, adapter, fileBrand = "Webapp" } = options ?? {};
  const { ready } = useWebAppRuntime();
  const key = clientScopedStorageKey(options?.storageKey ?? "webapp.appearance");
  const catalog = useMemo(() => createAppearanceCatalog({ themes, defaultThemeId, allowCustomCss }), [themes, defaultThemeId, allowCustomCss]);
  const { schema, defaultPreference } = catalog;
  const [preview, setPreview] = useState<AppearancePreference>();
  const [safeTheme] = useState(isSafeTheme);
  const query = useLiveQuery<AppearancePreference>({
    deps: [catalog, adapter, key],
    enabled: !adapter || ready,
    async load(signal) {
      if (adapter) return schema.parse(await adapter.load(signal));
      const result = readStorage(key);
      if (!result.ok) throw result.error;
      return result.value === null ? defaultPreference : schema.parse(JSON.parse(result.value));
    },
  });
  const retry = query.refresh;
  useEffect(() => {
    const invalidate = () => { void retry(); };
    if (adapter) return ready ? adapter.subscribe?.(invalidate) : undefined;
    return getWebAppPreferenceAdapter().subscribe?.(key, invalidate);
  }, [adapter, key, ready, retry]);
  useEffect(() => setPreview(undefined), [catalog, adapter, key]);

  const saved = query.data ?? defaultPreference;
  const draft = preview ?? saved;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  useEffect(() => { if (preview && !dirty) setPreview(undefined); }, [preview, dirty]);
  const gallery = catalog.list(draft);
  const selected = gallery.find(theme => theme.id === draft.selected);
  if (!selected) throw new Error("The selected theme is not available.");
  const theme = safeTheme ? undefined : selected;

  return <AppearanceContext.Provider value={{
    saved, draft, dirty, selected, themes: gallery, defaultThemeId: defaultPreference.selected,
    allowCustomCss, fileBrand, safeTheme, preview: setPreview, pending: query.loading, error: query.error, retry,
    resumeThemes() {
      const url = new URL(location.href);
      url.searchParams.delete(SAFE_THEME_PARAMETER);
      location.replace(url.href);
    },
    async save(value) {
      const next = schema.parse(value);
      await query.mutate(async signal => {
        if (adapter) {
          await adapter.save(next, signal);
        } else {
          const result = writeStorage(key, JSON.stringify(next));
          if (!result.ok) throw result.error;
        }
        return next;
      }, (_, result) => result);
      setPreview(undefined);
    },
  }}>
    <ThemeStyles theme={theme?.style} css={theme?.css} />
    {children}
  </AppearanceContext.Provider>;
}

export function useOptionalAppearance() {
  return useContext(AppearanceContext);
}

export function useAppearance() {
  const state = useContext(AppearanceContext);
  if (!state) throw new Error("useAppearance requires AppearanceProvider or WebAppRoot.");
  return state;
}
