import { z } from "zod";
import { DEFAULT_APPEARANCE_THEME_ID, WEBAPP_THEMES, type AppearanceTheme } from "./appearance-themes";
import { themeStyleSchema } from "./theme-style";

export const CUSTOM_THEME_ID = "custom";
export const SAFE_THEME_PARAMETER = "safe-theme";
const themeIdentity = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(60).refine(
    (name) => !/[\u0000-\u001f\u007f*]/.test(name),
    "Theme names cannot contain control characters or asterisks.",
  ),
});
export const CustomThemeSchema = z.union([
  themeIdentity.extend({ css: z.string() }),
  themeIdentity.extend({ style: themeStyleSchema }),
]);
const preferenceShape = z.strictObject({
  selected: z.string(),
  customThemes: z.array(CustomThemeSchema).max(20, "Keep at most 20 custom themes."),
  customCss: z.string().optional(),
});
export type AppearancePreference = z.infer<typeof preferenceShape>;
export const DEFAULT_APPEARANCE: AppearancePreference = { selected: DEFAULT_APPEARANCE_THEME_ID, customThemes: [] };

export interface AppearanceCatalogOptions {
  themes?: readonly AppearanceTheme[];
  defaultThemeId?: string;
  allowCustomCss?: boolean;
}

export function createAppearanceCatalog({
  themes = WEBAPP_THEMES,
  defaultThemeId = DEFAULT_APPEARANCE_THEME_ID,
  allowCustomCss = false,
}: AppearanceCatalogOptions = {}) {
  const builtInIds = new Set<string>();
  for (const theme of themes) {
    if (!theme.id || theme.id === CUSTOM_THEME_ID || builtInIds.has(theme.id) || z.uuid().safeParse(theme.id).success) {
      throw new Error("Built-in themes require unique, non-reserved IDs.");
    }
    if (theme.css !== undefined && (!allowCustomCss || theme.style !== undefined)) {
      throw new Error("A CSS theme requires explicit CSS customization and cannot also supply tokens.");
    }
    if (theme.style) themeStyleSchema.parse(theme.style);
    builtInIds.add(theme.id);
  }
  if (!builtInIds.has(defaultThemeId)) throw new Error("The default theme must be a built-in theme.");
  const schema = preferenceShape.superRefine((value, context) => {
    const ids = new Set<string>(builtInIds);
    if (allowCustomCss) ids.add(CUSTOM_THEME_ID);
    if (!allowCustomCss && value.customCss !== undefined) {
      context.addIssue({ code: "custom", path: ["customCss"], message: "Custom CSS is not enabled." });
    }
    for (const [index, theme] of value.customThemes.entries()) {
      if (ids.has(theme.id)) context.addIssue({ code: "custom", path: ["customThemes", index, "id"], message: "Theme IDs must be unique." });
      if (!allowCustomCss && "css" in theme) {
        context.addIssue({ code: "custom", path: ["customThemes", index, "css"], message: "Custom CSS is not enabled." });
      }
      ids.add(theme.id);
    }
    if (!ids.has(value.selected)) context.addIssue({ code: "custom", path: ["selected"], message: "Choose an available theme." });
  });
  return {
    schema,
    defaultPreference: { selected: defaultThemeId, customThemes: [] } satisfies AppearancePreference,
    list(preference: AppearancePreference): readonly AppearanceTheme[] {
      return [...themes, ...(allowCustomCss ? [{ id: CUSTOM_THEME_ID, name: "Custom", css: preference.customCss ?? "" }] : []), ...preference.customThemes];
    },
  };
}
