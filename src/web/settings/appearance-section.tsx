import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { CUSTOM_THEME_ID, CustomThemeSchema, type AppearancePreference, type AppearanceTheme } from "../../contracts";
import { Button, ConfirmDialog, ErrorState, FormSection, Modal, TextAreaField, TextField } from "../components";
import { isThemePreference, useTheme } from "../theme";
import { useAsyncOperation } from "../async-operation";
import { useAppearance } from "../appearance";
import { editableThemeCss, readThemeFile, themeFileContents } from "../theme-file";
import { downloadGeneratedFile } from "../download";
import { SettingsFieldRow } from "./settings-section";

function ThemePreview({ theme, dark }: { theme: AppearanceTheme; dark: boolean }) {
  if (theme.css !== undefined) {
    return <span className="wapp-theme-preview wapp-theme-preview-css" aria-hidden="true">{"</>"}</span>;
  }
  const colors = dark ? theme.style?.dark : theme.style?.light;
  const surface = colors?.["--wapp-surface"] ?? (dark ? "#171717" : "#ffffff");
  const muted = colors?.["--wapp-muted"] ?? (dark ? "#a3a3a3" : "#4b5563");
  const sidebarOutline = colors?.["--wapp-sidebar-outline-width"];
  const sidebarRadius = colors?.["--wapp-sidebar-radius"];
  return <span className="wapp-theme-preview" aria-hidden="true" style={{
    background: colors?.["--wapp-content-bg"] ?? (dark ? "#0d0d0d" : "#f9fafb"),
    borderRadius: colors?.["--wapp-panel-radius"] ?? "12px",
    color: colors?.["--wapp-text"] ?? (dark ? "#f5f5f5" : "#111827"),
  }}>
    <span className="wapp-theme-preview-sidebar" style={{
      background: colors?.["--wapp-sidebar-bg"] ?? surface,
      borderRadius: sidebarRadius ? `0 ${sidebarRadius} ${sidebarRadius} 0` : undefined,
      border: sidebarOutline ? `${sidebarOutline} solid ${colors?.["--wapp-border-soft"] ?? muted}` : undefined,
      borderLeftWidth: sidebarOutline ? 0 : undefined,
    }}>
      <i style={{ background: colors?.["--wapp-primary"] ?? muted }} />
      <i style={{ background: colors?.["--wapp-sidebar-active-bg"] ?? muted }} />
      <i style={{ background: muted }} /><i style={{ background: muted }} />
    </span>
    <span className="wapp-theme-preview-content">
      <i style={{ background: muted }} />
      <span style={{
        background: surface,
        border: `${colors?.["--wapp-panel-border-width"] ?? "1px"} solid ${colors?.["--wapp-border"] ?? muted}`,
        borderRadius: colors?.["--wapp-control-radius"] ?? "4px",
      }}>
        <i style={{ background: muted }} /><i style={{ background: muted }} />
      </span>
      <i style={{ background: colors?.["--wapp-primary"] ?? muted }} />
    </span>
  </span>;
}

export function AppearanceSection() {
  const themeId = useId();
  const [errorMessage, setError] = useState<string>();
  const { preference, resolvedTheme, savePreference, loading, error, retry } = useTheme();
  const { pending: saving, start, finish, isCurrent } = useAsyncOperation({ abortOnUnmount: false });
  const writing = useAsyncOperation({ abortOnUnmount: false });
  const importing = useAsyncOperation();
  const appearance = useAppearance();
  const { saved: savedAppearance, draft, safeTheme, preview, save: saveAppearance, pending, selected, dirty, defaultThemeId, allowCustomCss, fileBrand } = appearance;
  const [editor, setEditor] = useState<string>();
  const [themeName, setThemeName] = useState<string>();
  const [nameError, setNameError] = useState<string>();
  const [removeOpen, setRemoveOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const themeGroupId = useId();
  const nameFormId = useId();
  const isCustom = selected.id === CUSTOM_THEME_ID;
  const isNamed = draft.customThemes.some(({ id }) => id === selected.id);
  const disabled = pending || saving || writing.pending || importing.pending || Boolean(appearance.error);

  useEffect(() => () => preview(undefined), [preview]);

  function previewAppearance(value: AppearancePreference) {
    setError(undefined);
    preview(value);
  }

  function previewCustom(css: string) {
    previewAppearance({ ...draft, selected: CUSTOM_THEME_ID, customCss: css });
  }

  async function applyAppearance() {
    const token = writing.start();
    if (!token) return;
    setError(undefined);
    try {
      await saveAppearance(draft);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      writing.finish(token);
    }
  }

  async function saveNamedTheme(name: string) {
    if (disabled || dirty || savedAppearance.selected !== CUSTOM_THEME_ID) return;
    setNameError(undefined);
    const result = CustomThemeSchema.safeParse({ id: crypto.randomUUID(), name, css: savedAppearance.customCss ?? "" });
    if (!result.success) {
      setNameError(result.error.issues.map((issue) => issue.message).join(" "));
      return;
    }
    const token = writing.start();
    if (!token) return;
    try {
      await saveAppearance({ ...savedAppearance, customThemes: [...savedAppearance.customThemes, result.data] });
      setThemeName(undefined);
    } catch (error) {
      setNameError(error instanceof Error ? error.message : String(error));
    } finally {
      writing.finish(token);
    }
  }

  async function importTheme(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const token = importing.start();
    if (!token) return;
    setError(undefined);
    try {
      const imported = await readThemeFile(file);
      if (!importing.isCurrent(token)) return;
      if (allowCustomCss) {
        previewCustom(editableThemeCss({ ...imported, id: CUSTOM_THEME_ID, name: "Custom" }));
      } else {
        if (!imported.style) throw new Error("Choose a theme containing only supported color, radius, and border tokens.");
        if (draft.customThemes.length >= 20) throw new Error("Keep at most 20 custom themes.");
        const theme = CustomThemeSchema.parse({
          id: crypto.randomUUID(),
          name: imported.name || file.name.replace(/(?:\.[\w-]+-theme)?\.css$/i, "").slice(0, 60),
          style: imported.style,
        });
        previewAppearance({ ...draft, selected: theme.id, customThemes: [...draft.customThemes, theme] });
      }
    } catch (error) {
      if (importing.isCurrent(token)) setError(error instanceof Error ? error.message : String(error));
    } finally {
      importing.finish(token);
    }
  }

  function exportTheme() {
    setError(undefined);
    try {
      const filename = selected.name.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "theme";
      downloadGeneratedFile(new Blob([themeFileContents(selected, fileBrand)], { type: "text/css" }), `${filename}.${fileBrand.toLowerCase()}-theme.css`);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  }
  async function updateTheme(value: string) {
    if (!isThemePreference(value)) {
      setError("Invalid theme");
      return;
    }
    const token = start();
    if (!token) return;
    setError(undefined);
    try {
      await savePreference(value);
    } catch (error) {
      if (isCurrent(token)) setError(error instanceof Error ? error.message : String(error));
    } finally {
      finish(token);
    }
  }

  return <FormSection title="Appearance">
    {errorMessage ? <ErrorState description={errorMessage} /> : null}
    {safeTheme ? <SettingsFieldRow title="Theme safe mode" actions={
      <Button type="button" disabled={dirty || pending || writing.pending || importing.pending} onClick={appearance.resumeThemes}>Resume themes</Button>
    } /> : null}
    <SettingsFieldRow
      settingId="wapp-appearance-color-mode"
      title="Color mode"
      content={<div className="wapp-mode-picker" role="radiogroup" aria-label="Color mode">
        {(["system", "light", "dark"] as const).map((mode) => <label key={mode}>
          <input type="radio" name={themeId} value={mode} checked={preference === mode}
            disabled={loading || disabled} onChange={() => void updateTheme(mode)} />
          {mode === "system" ? "System" : mode === "light" ? "Light" : "Dark"}
        </label>)}
      </div>}
    />
    {error ? <ErrorState description={error.message} action={<Button type="button" disabled={loading} onClick={() => void retry()}>Retry</Button>} /> : null}
    {appearance.error ? <ErrorState description={appearance.error.message} action={<Button type="button" disabled={pending} onClick={() => void appearance.retry()}>Retry</Button>} /> : null}
    <fieldset className="wapp-theme-picker" disabled={disabled} data-wapp-setting-id="wapp-appearance-theme">
      <legend>Theme</legend>
      <div className="wapp-theme-gallery">
        {appearance.themes.map((theme) => <label key={theme.id} className="wapp-theme-choice">
          <input type="radio" name={themeGroupId} value={theme.id} checked={draft.selected === theme.id}
            onChange={() => previewAppearance({ ...draft, selected: theme.id })} />
          <ThemePreview theme={theme} dark={resolvedTheme === "dark"} />
          <span>{theme.name}</span>
        </label>)}
      </div>
    </fieldset>
    {dirty ? <SettingsFieldRow
      title={safeTheme ? `Unapplied theme: ${selected.name}` : `Previewing ${selected.name}`}
      actions={<>
        <Button type="button" disabled={disabled} onClick={() => void applyAppearance()}>Apply theme</Button>
        <Button type="button" disabled={disabled} onClick={() => { preview(undefined); setError(undefined); }}>Cancel preview</Button>
      </>}
    /> : null}
    {allowCustomCss ? <SettingsFieldRow
      settingId="wapp-appearance-custom-css"
      title="Custom theme"
      actions={<>
        <Button type="button" disabled={disabled} onClick={() => setEditor(editableThemeCss(selected))}>
          {isCustom ? "Edit CSS" : "Edit as Custom"}
        </Button>
        <Button type="button" disabled={disabled} onClick={() => fileInput.current?.click()}>Import CSS</Button>
        {isCustom ? <Button type="button" disabled={disabled || dirty} onClick={() => {
          setNameError(undefined);
          setThemeName("");
        }}>Save as…</Button> : null}
      </>}
    /> : null}
    <SettingsFieldRow
      settingId="wapp-appearance-theme-library"
      title="Theme library"
      actions={<>
        <Button type="button" disabled={disabled} onClick={exportTheme}>Export theme</Button>
        {!allowCustomCss ? <Button type="button" disabled={disabled} onClick={() => fileInput.current?.click()}>Import theme</Button> : null}
        {draft.selected !== defaultThemeId ? <Button type="button" disabled={disabled}
          onClick={() => previewAppearance({ ...draft, selected: defaultThemeId })}>Reset to default</Button> : null}
        {isNamed ? <Button type="button" disabled={disabled} tone="danger" onClick={() => setRemoveOpen(true)}>Remove theme</Button> : null}
      </>}
    />
    <input ref={fileInput} className="sr-only" type="file" accept=".css,text/css" tabIndex={-1}
      aria-label="Import theme stylesheet" onChange={(event) => void importTheme(event)} />
    <Modal isOpen={editor !== undefined} onClose={() => setEditor(undefined)} title="Edit Custom theme" size="lg" footer={<>
      <Button type="button" onClick={() => setEditor(undefined)}>Cancel</Button>
      <Button type="button" variant="primary" disabled={disabled} onClick={() => {
        if (editor === undefined) return;
        previewCustom(editor);
        setEditor(undefined);
      }}>{safeTheme ? "Use CSS" : "Preview CSS"}</Button>
    </>}>
      <TextAreaField label="CSS" className="wapp-theme-css-editor" rows={12} wrap="off" spellCheck={false}
        value={editor ?? ""} onChange={(event) => setEditor(event.currentTarget.value)} />
    </Modal>
    <Modal isOpen={themeName !== undefined} onClose={() => { if (!writing.pending) setThemeName(undefined); }}
      title="Save theme as" size="sm" closeOnOverlayClick={!writing.pending} footer={<>
        <Button type="button" disabled={pending} onClick={() => setThemeName(undefined)}>Cancel</Button>
        <Button type="submit" form={nameFormId} variant="primary" disabled={disabled || dirty || !themeName?.trim()}>Save theme</Button>
      </>}>
      <form id={nameFormId} onSubmit={(event) => {
        event.preventDefault();
        if (themeName?.trim()) void saveNamedTheme(themeName);
      }}>
        <TextField label="Theme name" required maxLength={60} disabled={pending}
          value={themeName ?? ""} onChange={(event) => { setThemeName(event.currentTarget.value); setNameError(undefined); }} />
        {nameError ? <p className="wapp-error" role="alert">{nameError}</p> : null}
      </form>
    </Modal>
    <ConfirmDialog open={removeOpen} title={`Remove "${selected.name}"?`}
      message="This removes the imported theme from your library."
      confirmLabel="Remove theme" danger onCancel={() => setRemoveOpen(false)}
      onConfirm={() => {
        previewAppearance({
          ...draft,
          selected: defaultThemeId,
          customThemes: draft.customThemes.filter(({ id }) => id !== selected.id),
        });
        setRemoveOpen(false);
      }} />
  </FormSection>;
}
