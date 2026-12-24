# Shell, Settings and explicit preferences

`WebAppRoot` owns framing, navigation, headers, dialogs and the Settings layout,
not account lifecycle. Apps decide whether to render their own login, account
or administration pages. `routes.settings` takes precedence over the generic
Settings view when an app needs a whole composition.

```tsx
<WebAppRoot
  appName="Example"
  homeRoute={{ view: "home" }}
  sidebar={{ getNodes: () => nodes }}
  routes={{ home: <Page>…</Page> }}
  settings={{ sections: [{
    id: "appearance",
    title: "Appearance",
    rows: [{ id: "theme", title: "Theme", content: <ThemeSelect /> }],
  }] }}
/>
```

Sections/rows have no mandatory role/scope presentation or visibility rules.
Filter app-owned sections in app code and enforce access on the server.
Structured rows take content, feedback and actions. Use `SettingsLayout`,
`SettingsSectionContent`, `SettingsFieldRow`, shared native forms and semantic
actions. Keep short fields content-sized and controls/actions right-aligned;
see [UI guidelines](ui-guidelines.md). Delete actions require `ConfirmDialog`.

When supplying a custom Settings route, use `SettingsView` to keep category
navigation, settings search and the remembered selection. Pass `categories` for
ordering, labels and panels that go before or after regular sections. Filter
both categories and sections before passing them to the view; it does not
enforce authorization.

`SettingsLayout` owns settings search and transient target navigation so both
`SettingsView` and standalone categorized settings screens share the same
behavior. `SettingsView` builds search items automatically from visible
categories, sections, rows and built-in Appearance/About controls. Add optional
`keywords` or `searchItems` for custom `render()` / `content` panels without
mounting inactive categories, and set `settingId` on `FormSection` or
`SettingsFieldRow` (or `data-wapp-setting-id` on custom controls) to scroll and
temporarily highlight the chosen control.

Set `search.keyboardNavigation` to `"native"` to keep results as ordinary
buttons in the Tab order without preselecting a match or handling arrow keys.
The default combobox uses arrows and Enter to choose a result.

## Persistence

All UI preferences default to memory: theme, sidebar pins/collapse and
remembered Settings category. Core code never selects localStorage,
sessionStorage or IndexedDB automatically.

Before rendering, apps may explicitly select:

```ts
configureWebAppPreferences({
  adapter: createBrowserPreferenceAdapter(),
  scope: () => currentClientPreferenceNamespace,
  themeStorageKey: "webapp.theme",
});
initializeWebAppTheme();
```

`WebAppPreferenceAdapter` has synchronous `getItem`, `setItem`, `removeItem`.
The browser adapter accesses only its explicitly selected Storage.
Use `readPreference` and `writePreference` for additional UI preferences;
explicitly handle the returned storage result. A browser adapter also provides
`subscribe` for changes in other tabs. This is not a credential store.
If browser policy denies access with a SecurityError, it reports the failure and
uses memory-only preferences so startup remains usable.
`clientScopedStorageKey` retains the `:client:<encoded-scope>` format; an empty
scope leaves keys unchanged. Apps preserve prior namespaces rather than
inventing migration keys. Scope defaults to the current neutral runtime.
`themeStorageKey` may also be a function. Do not add a hidden persistence
provider or a second app-owned preference queue.

Generated documents prepaint Dark without reading storage. The selected
adapter is used by `initializeWebAppTheme` before React renders and by hooks.
Dark is the default without a saved value; Light and System remain available.
Apps selecting an adapter in their frontend initializer should call
`initializeWebAppTheme` after selection as well.

## Optional server synchronization

`WebAppRoot.theme` or `ThemeProvider.adapter` accepts an app-owned
`{load():Promise<ThemePreference>,save(value):Promise<void>,storageKey?:string}`.
There is no implicit preference HTTP endpoint. `storageKey` is an optional
exact key override; otherwise `webapp.theme` uses selected client scoping.
`useTheme()` exposes preference, resolvedTheme, setPreference, savePreference,
loading/error/retry. Reuse it for app logic instead of observing root DOM.

## Visual themes

`WebAppRoot` includes the shared Appearance screen and uses Rounded Graphite
if there is no saved visual theme. Light/Dark/System is a separate preference.
Preview a theme before applying it, or add `?safe-theme=1` before the URL
fragment to recover without loading a visual theme or changing the saved
selection.

Use `WebAppRoot.appearance` to supply a catalog, change the default, or inject
an adapter for account synchronization. The adapter can subscribe to app-owned
invalidations; Webapp handles reloads and reconciles saves. Without an adapter,
appearance uses the configured UI preference store; it is memory-only by
default. Pass `appearance={false}` only when the app manages visual styles
outside the shared appearance workflow. For a custom Settings route, enable
`showAppearance` on `SettingsView` to include the shared screen.

The shared screen imports and exports token palettes. Set `allowCustomCss`
only when the app intends to let users author and apply ordinary stylesheets,
including styles that can change or hide its controls. Account-backed apps can
use `createAppearanceCatalog(options).schema` to validate preferences with the
same catalog and CSS policy as the client. `ThemeStyles` remains available for
standalone visual composition.

Supported token names are exported as `THEME_STYLE_TOKENS`.
Colors accept hex notation or `transparent`; radii accept `px`/`rem` up to 24px,
and border widths up to 2px. Token palettes do not accept arbitrary
declarations, resource URLs or CSS expressions. Partial palettes inherit the
unthemed tokens.
Keep text/background contrast and semantic status colors accessible.

The root's public `data-wapp-themed` attribute is present while a custom style
is mounted. Applications may use it to opt their own content into themed
colors; shell geometry remains framework-owned. Use sidebar/content surface,
radius and border-width tokens instead of selecting shell nodes. Use
`--wapp-sidebar-radius` to round the sidebar's inner (right) corners and
`--wapp-sidebar-outline-width` to border its top, right, and bottom edges
while keeping the left screen edge flush. The outline width overrides the
right-edge-only `--wapp-sidebar-border-width` when supplied.
Mount only one active appearance or `ThemeStyles` instance per app.

`useLogLevel()` reflects the supplied runtime's level and optional environment
lock metadata. Apps update their own preference/server state and publish a new
runtime snapshot; framework UI does not fetch account configuration.

Changing the runtime's scope/generation retires transport work and remounts
route content so one client's state cannot cross identities or endpoints.
Apps own their authentication controls and any app caches outside the frame.
