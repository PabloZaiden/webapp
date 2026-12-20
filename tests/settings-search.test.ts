import { describe, expect, test } from "bun:test";
import {
  buildSettingsSearchItems,
  filterSettingsSearchItems,
  type SearchableSettingsCategory,
  type SettingsSearchItem,
} from "../src/web/settings/settings-search";
import type { SettingsRow, SettingsSection } from "../src/web/root-types";

describe("settings search indexing and filtering", () => {
  test("indexes categories, sections, rows, action labels, custom entries, and built-in sections without duplicating matching category titles", () => {
    const categories: SearchableSettingsCategory[] = [
      { id: "general", title: "General" },
      { id: "appearance", title: "Appearance" },
      {
        id: "integrations",
        title: "Agents & integrations",
        searchItems: [
          { id: "webhook", title: "Webhook URL", keywords: ["listen", "alerts"], targetId: "webhook-url" },
        ],
      },
      { id: "voice", title: "Voice", keywords: ["audio", "speech"] },
      { id: "about", title: "About" },
    ];

    const sections: SettingsSection[] = [
      {
        id: "quick-chat",
        title: "Quick Chat",
        category: { id: "general", title: "General" },
        rows: [
          {
            id: "quick-chat-worktree",
            title: "Use worktrees",
            description: "Create isolated git worktrees",
            keywords: ["branch"],
            actions: [{ id: "reset", label: "Reset defaults", onAction: () => {} }],
          },
        ],
      },
      {
        id: "voice",
        title: "Voice",
        category: { id: "voice", title: "Voice" },
        searchItems: [
          { title: "Transcription model", keywords: ["whisper"], targetId: "voice-transcription" },
        ],
      },
    ];

    const items = buildSettingsSearchItems({
      categories,
      sections,
      showAppearance: true,
      allowCustomCss: true,
      hasVersion: true,
    });

    // Voice category title matches the Voice section title, so only one Voice entry is emitted with merged keywords.
    const voiceTitleItems = items.filter((item) => item.title === "Voice");
    expect(voiceTitleItems).toHaveLength(1);
    expect(voiceTitleItems[0]).toMatchObject({
      categoryId: "voice",
      targetId: "voice",
      keywords: ["audio", "speech"],
    });

    expect(items.find((item) => item.targetId === "wapp-row:quick-chat:quick-chat-worktree")).toMatchObject({
      categoryId: "general",
      title: "Use worktrees",
      subtitle: "General › Quick Chat",
      fallbackTargetId: "quick-chat",
      keywords: ["branch", "Reset defaults"],
    });

    expect(items.find((item) => item.targetId === "webhook-url")).toMatchObject({
      categoryId: "integrations",
      title: "Webhook URL",
      subtitle: "Agents & integrations",
    });

    expect(items.find((item) => item.targetId === "voice-transcription")).toMatchObject({
      categoryId: "voice",
      subtitle: "Voice",
      fallbackTargetId: "voice",
    });

    expect(items.some((item) => item.targetId === "wapp-appearance-color-mode")).toBe(true);
    expect(items.some((item) => item.targetId === "wapp-appearance-custom-css")).toBe(true);
    expect(items.some((item) => item.targetId === "wapp-about-version")).toBe(true);
  });

  test("omits custom CSS entry when allowCustomCss is disabled and ignores sections for hidden categories", () => {
    const items = buildSettingsSearchItems({
      categories: [{ id: "appearance", title: "Appearance" }],
      sections: [
        { id: "admin-only", title: "Admin only", category: { id: "admin", title: "Admin" } },
      ],
      showAppearance: true,
      allowCustomCss: false,
      hasVersion: false,
    });

    expect(items.some((item) => item.targetId === "wapp-appearance-custom-css")).toBe(false);
    expect(items.some((item) => item.categoryId === "admin")).toBe(false);
  });

  test("namespaces row targets by section so colliding row IDs stay distinct", () => {
    const items = buildSettingsSearchItems({
      categories: [{ id: "general", title: "General" }],
      sections: [
        {
          id: "section-a",
          title: "Alpha",
          rows: [{ id: "enabled", title: "Enable alpha" }],
        },
        {
          id: "section-b",
          title: "Beta",
          rows: [{ id: "enabled", title: "Enable beta" }],
        },
      ],
    });

    expect(items.find((item) => item.title === "Enable alpha")?.targetId).toBe("wapp-row:section-a:enabled");
    expect(items.find((item) => item.title === "Enable beta")?.targetId).toBe("wapp-row:section-b:enabled");
  });

  test("ignores non-descriptor ReactNode arrays in row actions", () => {
    const items = buildSettingsSearchItems({
      categories: [{ id: "general", title: "General" }],
      sections: [
        {
          id: "section-a",
          title: "Alpha",
          rows: [
            {
              id: "custom-actions",
              title: "Custom actions",
              actions: [null, "text", { type: "button", props: {} }] as unknown as SettingsRow["actions"],
            },
          ],
        },
      ],
    });

    expect(items.find((item) => item.title === "Custom actions")).toMatchObject({
      targetId: "wapp-row:section-a:custom-actions",
      keywords: undefined,
    });
  });

  test("matches case/accent-insensitively across tokens and ranks title matches ahead of keyword and description matches", () => {
    const items: SettingsSearchItem[] = [
      {
        id: "desc-match",
        categoryId: "general",
        title: "Editor preferences",
        description: "Configure café theme behavior",
        targetId: "editor",
      },
      {
        id: "keyword-match",
        categoryId: "appearance",
        title: "Color mode",
        keywords: ["theme", "dark"],
        targetId: "color-mode",
      },
      {
        id: "title-contains",
        categoryId: "appearance",
        title: "Custom theme",
        targetId: "custom-theme",
      },
      {
        id: "title-exact",
        categoryId: "appearance",
        title: "Theme",
        targetId: "theme",
      },
    ];

    const themeResults = filterSettingsSearchItems(items, "  THEME ");
    expect(themeResults.map((item) => item.id)).toEqual([
      "title-exact",
      "title-contains",
      "keyword-match",
      "desc-match",
    ]);

    const accentResults = filterSettingsSearchItems(items, "cafe editor");
    expect(accentResults.map((item) => item.id)).toEqual(["desc-match"]);

    expect(filterSettingsSearchItems(items, "   ")).toEqual([]);
    expect(filterSettingsSearchItems(items, "theme", [{ id: "general", title: "General" }]).map((item) => item.id)).toEqual([
      "desc-match",
    ]);
  });
});
