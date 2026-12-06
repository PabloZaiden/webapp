# Sidebar and routing

`WebAppRoot` owns the app shell: fixed sidebar title row, top action buttons, search, scrollable tree, version footer, optional tab bar, main title bar and mobile drawer behavior.

The sidebar home button always displays an icon. Supply an application icon:

```tsx
import appIcon from "./icons/app.png"; // SVG imports are supported too

<WebAppRoot
  appName="My App"
  appIcon={appIcon}
  homeRoute={{ view: "home" }}
  sidebar={{ getNodes: buildSidebarNodes }}
  routes={{ home: <Home /> }}
/>
```

`appIcon` accepts a browser-resolvable `string` or `URL`. The framework renders
SVG and PNG sources inside a square rounded tile. When `appIcon` is omitted,
the button uses the framework's Home glyph, matching the native toolbar's
`house` fallback. Both presentations keep `appName` as the accessible name and
tooltip, without displaying the name in the sidebar. Clicking the button still
navigates to `homeRoute`. To use the same artwork for the
sidebar and the PWA, import the local asset in both the frontend and server
entrypoints and configure the server-side `web.icons` option described in
[Framework-owned web document and PWA metadata](server.md#framework-owned-web-document-and-pwa-metadata).

```tsx
<WebAppRoot
  appName="My App"
  homeRoute={{ view: "home" }}
  sidebar={{
    topActions: [
      { id: "activity", title: "Activity", route: { view: "home" } },
      { id: "inbox", title: "Inbox", route: { view: "inbox" } },
    ],
    tabs: [
      { id: "work", title: "Work", icon: <WorkIcon /> },
      { id: "notes", title: "Notes", icon: null },
    ],
    getNodes: ({ search, activeTab }) => buildSidebarNodes({ search, activeTab }),
  }}
  routes={{
    home: <Home />,
    project: (route) => <ProjectView id={String(route.projectId)} />,
  }}
/>
```

All configured `topActions` render in array order. The action row wraps when
needed instead of dropping actions or shrinking buttons. Settings and desktop
collapse/uncollapse remain framework-owned, non-shrinking controls at the right
of the row. A left system inset adds to the sidebar's outer width instead of
taking space away from its controls. A mobile drawer still respects its
viewport-width limit. The desktop collapse preference is persisted separately
from per-node tree expansion state.

`SidebarAction` supports optional controlled state for both top actions and
inline section actions:

| Field | Behavior |
| --- | --- |
| `disabled` | Native disabled button; callback/navigation is unavailable |
| `active` | Active styling and `aria-pressed`; leave undefined for an ordinary action rather than a toggle |
| `busy` | `aria-busy` and native disabled state while an operation is pending |

For example, an app-owned toggle can update its accessible label while keeping
its state in a shell-level provider:

```tsx
topActions: [
  {
    id: "connection",
    title: connected ? "Disconnect" : "Connect",
    icon: <ConnectionIcon />,
    active: connected,
    busy: connecting,
    disabled: !connectionAvailable,
    onAction: toggleConnection,
  },
  { id: "inbox", title: "Inbox", route: { view: "inbox" } },
  { id: "create", title: "Create", icon: "+", onAction: openCreateDialog },
]
```

The app controls these values and any custom state icon; the framework does not
infer asynchronous completion from `onAction`. A successful top action retains
the existing mobile-drawer dismissal behavior; keep ongoing app state outside
the drawer when it should survive navigation.

Optional sidebar tabs stay fixed below the version footer while tree/search
scroll independently. Activating any tab, including the selected tab, immediately
scrolls the sidebar tree/search area to the top on desktop and in the mobile
drawer. Pointer, touch, and keyboard activation leave search, tree expansion,
pins, the current route, and main-content scroll unchanged.
The first tab is selected by default. Selection uses the
explicit [preference adapter](settings.md#persistence), memory-only by default.
Stored IDs are validated; unavailable/stale values fall back to the first tab.
`getNodes` receives `activeTab` and normalized search. Header/pin actions resolve
from the visible tab first, then other tabs when a route/pin is absent there.

Tabs can be icon-only, text-only, or show an icon with a label:

```tsx
tabs: [
  { id: "work", title: "Work", icon: <WorkIcon /> },
  { id: "notes", title: "Notes", icon: null },
  { id: "admin", title: "Administration", label: "Admin", icon: <AdminIcon /> },
]
```

The `title` is used for accessibility and the tooltip. If `icon` is omitted, the framework uses the first character of `title` in uppercase as the icon; add `label` to show text below it. If `icon` is explicitly `null`, the tab is text-only. A provided icon without `label` is icon-only. Tabs use equal widths, keep a minimum touch target, and scroll horizontally when more than five are configured. Apps can provide a dynamic `tabs` array; if the persisted tab no longer exists, the first available tab is selected.

Sidebar nodes support:

| Field | Purpose |
| --- | --- |
| `type` | `section` or `item` |
| `route` | Hash route object used by `WebAppRoot` |
| `children` | Collapsible nesting |
| `action` | Single inline per-section/item action; use sparingly and prefer `actions` menus when possible |
| `actions` | Entity action menu items shown on sidebar right-click and automatically in the active route title-bar menu |
| `pinnable` | Enables framework Pin/Unpin actions |
| `pinId` | Stable pin identity when it should differ from `id` |
| `badge` | Status/count value; sidebar items render it as a compact status dot with accessible label/tooltip |
| `badgeAppearance` | `dot` (default) or `text`; textual badges use the shared title-case status style |
| `itemLayout` | `default` (default) or `subtitle-above-title`; the latter keeps the subtitle and textual badge on the first line and lets the title wrap below |
| `swipeActions` | Optional actions revealed by dragging an item left; callbacks target that item without activating its route |
| `render` | Optional custom content renderer for `type: "item"` nodes; it receives the node, active/child-collapse state, navigation, and actions |
| `defaultCollapsed` | Initial collapsed state |

Item rows share a disclosure gutter only when at least one sibling item has
children. Expandable and leaf rows then align in both collapsed and expanded
states, including custom renderers and swipe-enabled rows. Each nested list
decides independently; leaf-only lists do not gain disclosure spacing merely
because their containing section or another list can expand. The compact
disclosure column preserves the control's hit area without pushing row text
farther inward. Children use a small, fixed indent beneath their parent item's
content rather than accumulating additional margins from their nesting depth.

### Swipe actions

Opt an item into left-swipe actions with `swipeActions`. Reuse the same action
descriptors as its menus, selecting only the small set useful for quick access:

```tsx
{
  type: "item",
  id: task.id,
  title: task.title,
  route: { view: "task", taskId: task.id },
  actions: taskActions,
  swipeActions: taskActions.filter((action) =>
    action.id === "mark-done" || action.id === "delete"),
}
```

The framework owns touch/mouse dragging, horizontal-intent detection, clipping,
and click suppression. Vertical gestures retain native scrolling. A left drag
of 48 CSS pixels reveals the tray (or half its width for a narrower tray).
Only one tray stays open. Swipe right or tap its row to close it without
navigating; outside interaction, route changes, and Escape also close it.
Escape retains the mobile drawer and returns focus to the row.
Background trays never consume Escape intended for a foreground dialog or a
hidden sidebar. Dragging in either direction suppresses row activation.

Swipe callbacks run without activating the row, dismissing the mobile drawer,
or changing the current route. Applications must bind actions to the actual
entity, explicitly filter unavailable/private/read-only operations, and retain
their own pending state, error feedback, and destructive confirmation.
Disabled descriptors remain disabled; destructive actions appear last in red.
Form actions preserve native validation and submission without becoming the
page form's implicit Enter submitter. Hidden trays are inert
and excluded from accessibility navigation; existing context/title-bar actions
remain the keyboard-accessible alternatives. Pinned entries reuse the source
node's current swipe actions, without persisting callbacks.

To expose the same left-swipe tray on list rows outside the sidebar tree, wrap
the row in `SwipeActions` with `title`, `actions`, and optional controlled
`open`/`onOpenChange` state so a list keeps at most one tray open. When
`actions` is empty, `SwipeActions` disables swipe behavior and omits the action
tray while keeping its wrapper and children mounted (preserving `AnimatedList`
classes and child state).

### Fixed bottom content

Use optional `sidebar.bottomContent` for application-owned controls that must
stay above the version/reload row, outside the scrollable search and tree.
The framework owns the slot's spacing and placement; the application owns its
content and state:

```tsx
sidebar={{
  getNodes: buildSidebarNodes,
  bottomContent: activeConnection ? <ConnectionControls /> : null,
}}
```

The slot is independent of the selected tab and search. It remains in the same
place in the mobile drawer; buttons inside it do not automatically dismiss the
drawer. Collapsing or closing the sidebar hides the controls but does not unmount
their shell-owned state. Put long-lived connection ownership outside the content
component. When content is absent, the existing layout is unchanged. Version,
reload and optional tabs remain framework-owned below the slot; do not recreate
them or position content through framework DOM queries, portals or overrides.

Search is intentionally app-defined: `getNodes({ search, activeTab })` receives trimmed search text (an empty string for a blank or whitespace-only query) and the selected tab id, and returns the tree that should be rendered. Set `sidebar.search: false` when an app has a small fixed navigation tree and should not show the sidebar search box.

`getNodes` can return either the node array or an explicit snapshot:

```tsx
getNodes: ({ search, activeTab }) => ({
  nodes: buildSidebarNodes({ search, activeTab, records }),
  ready: !loading && !refreshing && !error,
})
```

An array is treated as a ready snapshot for backwards compatibility. For
async data, set `ready` to `false` while loading, refreshing, or handling an
error, and set it to `true` only when the returned tree is authoritative.
Native pinning does not expose Pin/Unpin actions or reconcile storage until the
base snapshots for every configured tab are ready.

### Hash routes and route values

`WebAppRoute` is a URL-shaped object: `view` and every optional value are
strings, or `undefined` while a route is being assembled. The framework keeps
query values as strings when it parses the hash, including values that look
numeric or boolean. Decode domain-specific values explicitly in the route
handler:

```tsx
import { replaceWebAppRoute, type WebAppRoute } from "@pablozaiden/webapp/web";

function ProjectRoute({ route }: { route: WebAppRoute }) {
  const projectId = route.projectId;
  const archived = route.archived === "true";
  const page = route.page ? Number.parseInt(route.page, 10) : 1;

  return <ProjectView projectId={projectId} archived={archived} page={page} />;
}

replaceWebAppRoute({ view: "project", projectId: "42" });
```

`routeToHash` and `replaceWebAppRoute` URL-encode values, omit only
`undefined`, preserve unknown query keys during parsing, and serialize keys in
a deterministic order. A route such as `{ view: "project", projectId: "42" }`
therefore keeps `"42"` as a string after navigation and reload. Do not create
application-local hash serializers or rely on framework-wide coercion for
numbers and booleans. Pinned routes use the same string-only contract. When
reading legacy persisted pins, the framework keeps the required string `view`
and each valid string parameter while discarding only route keys whose values
are no longer valid; one legacy value cannot discard the whole pin.

### Custom item rendering

For an application-owned layout on an item node, provide `render`. The callback
returns the content inside the item; webapp always owns the interactive button,
its default class, navigation, active-route state, accessibility, and
context-menu behavior. Custom content should not return another button. If the
callback returns `null` or `undefined`, webapp uses the standard content:

```tsx
{
  type: "item",
  id: "task:123",
  title: "Improve the task list",
  route: { view: "task", taskId: "123" },
  actions: taskActions,
  render: ({ node }) => (
    <span>
      <strong>{node.title}</strong>
      <small>Custom task presentation</small>
    </span>
  ),
}
```

The render context names the child expansion state `childrenCollapsed` to
distinguish it from the framework sidebar's own collapsed state.

Custom renderers are application-owned and are not serialized into persisted
pins. When the source node is available, pinned entries reuse its current
renderer; if it is no longer available, the framework falls back to the
serializable standard presentation.

When a row needs a rich subtitle or secondary metadata, return
`SidebarItemContent` from its `render` callback. It preserves the standard
title and badge; `itemLayout: "subtitle-above-title"` places the metadata
below the title. Supply the content rather than styling the sidebar's
internal grid.

To display the same actionable row outside the sidebar tree, wrap the same
content in `SidebarItemButton` with the node's `itemLayout`. The caller owns
activation; tree actions and navigation are not attached outside the tree.

## Programmatic sidebar controls

`WebAppRoot` exposes a typed controller ref for application shell integrations that
need to control framework-owned sidebar behavior:

```tsx
import { useRef } from "react";
import { WebAppRoot, type WebAppRootController } from "@pablozaiden/webapp/web";

function AppShell() {
  const webAppRef = useRef<WebAppRootController>(null);

  const focusSidebarSearch = () => {
    webAppRef.current?.sidebar.focusSearch();
  };

  const selectTabForRoute = (route: { view: string }) => {
    const tab = route.view === "workspace" ? "workspaces" : "active";
    webAppRef.current?.sidebar.selectTab(tab);
  };

  return (
    <WebAppRoot
      ref={webAppRef}
      appName="My App"
      homeRoute={{ view: "home" }}
      sidebar={{ tabs, getNodes }}
      routes={routes}
      onRouteChange={selectTabForRoute}
    />
  );
}
```

`sidebar.open()` makes the sidebar visible: it opens the transient mobile drawer
or uncollapses the persisted desktop sidebar preference. `sidebar.close()`
dismisses the transient mobile drawer without changing the desktop collapse
preference or resetting the active route. Use it when an app-owned sidebar
control moves its controls into the main content area. `sidebar.focusSearch()`
does the same as needed and focuses the search input after the visibility state
is committed. It is a no-op when `sidebar.search` is `false`.
`sidebar.selectTab(id)` accepts only ids from the configured `sidebar.tabs`;
invalid ids are ignored. Route-to-tab matching remains application-owned, while
webapp keeps the selected tab reactive and persists it when browser storage is
available. A storage restriction or write failure leaves the selected tab
active for the current session and does not make the shell unusable.

Do not query `#wapp-sidebar`, select buttons by accessibility labels, write
`webapp.<app>.sidebar.tab`, or change the `WebAppRoot` key to synchronize a
route. The controller preserves the mounted route view and keeps those
implementation details inside webapp.

On mobile widths, the drawer can be opened with a horizontal swipe starting
within the first 24px of the viewport, in addition to the header button. The
gesture must move at least 64px to the right, stay within 48px of vertical
displacement, and remain more horizontal than vertical.

The open mobile drawer initially focuses its panel, not Search, so opening
navigation alone does not request text input or raise an on-screen keyboard.
Tapping Search or calling `sidebar.focusSearch()` still focuses the input.
The drawer owns focus while it is active and makes the main content inert.
Closing it restores focus to the trigger when that control is still
available. A closed mobile or desktop-collapsed sidebar is inert and
`aria-hidden`, so its search field, links, tabs, and actions are not reachable
by keyboard or exposed as active navigation.

Use `actions` when an entity needs commands in the sidebar. `WebAppRoot` finds the active route-backed sidebar node and automatically renders its `ActionMenuItem[]` in the title-bar overflow menu; by default, the same items appear in the sidebar right-click menu. Right-click activates the item just like a normal click before opening its menu. The menu uses the item's current actions after activation, including updated labels, availability, and callbacks; route-backed items wait until their route is selected. The native browser menu remains available when activation is blocked, or when the item has no contextual actions and no activation/navigation update that could supply them. Blocked navigation leaves the mobile drawer open; selecting the exact current route dismisses it without requesting navigation again. Set `contextActions` when the sidebar menu and custom-renderer actions should differ from the title-bar actions. The title bar continues to use the full `actions` list. Use `onActivate` to synchronously gate the framework-owned row button before navigation; returning `false` prevents activation for both pointer and keyboard input, including right-click, while retaining the node's route metadata. Use `header.getActions` only for extra route-level actions that are not represented by the active sidebar node.

```tsx
const actions = projectActions(project);

return {
  type: "item",
  id: project.id,
  title: project.name,
  route: { view: "project", projectId: project.id },
  actions,
};

<WebAppRoot
  sidebar={{
    pinning: { sectionTitle: "Pinned" },
    getNodes,
  }}
/>
```

## Persistent main-content overlay

Use optional `WebAppRoot.mainOverlay` for application-owned controls that should
remain above the main content across navigation, outside route transitions and
scrolling:

```tsx
<WebAppRoot
  appName="My App"
  homeRoute={{ view: "home" }}
  sidebar={{ getNodes: buildSidebarNodes }}
  routes={routes}
  mainOverlay={activeConnection ? <FloatingConnectionControls /> : null}
/>
```

The framework owns the overlay container and stacking; the application owns its
content, positioning and lifecycle. Position the control relative to the main
area rather than the viewport, and account for the framework safe-area variables
on mobile. The empty container does not block pointer events; its direct children
are interactive. No overlay container is rendered when the prop is absent.

The overlay also remains visible inside an open native popover that covers the
main area, such as a fullscreen terminal. When surfaces overlap, placement
follows their activation order rather than their DOM order, including when the
overlay is first mounted with surfaces already open. The framework moves the
content into that top-layer surface and restores its normal placement when the
surface closes or is removed. This move can remount the control component: keep
long-lived connection, recording and other resource ownership above the slot
rather than inside its content. The slot is not a modal, focus trap or dialog
replacement.

Use `sidebar.bottomContent` for controls intentionally confined to the sidebar
and the controller's `sidebar.close()` when moving controls from the mobile
drawer to `mainOverlay`. Do not query or portal into framework-owned shell DOM
to implement this placement in application code.

For a bottom strip aligned with the sidebar tabs, use the public
`--wapp-sidebar-tabs-height` CSS variable as its minimum height. It includes the
tab buttons' `--wapp-sidebar-tab-min-height`, the strip's top padding and border,
and `--wapp-safe-area-bottom`; the button height alone is not the strip height.
The framework uses the same dimensions for its tabs, so applications do not need
to measure shell DOM or duplicate its spacing:

```css
.connection-strip {
  min-height: var(--wapp-sidebar-tabs-height);
}
```

## Native pinning

Pinning is framework-owned UI using the selected preference adapter,
memory-only by default. Mark route-backed items as `pinnable`; `WebAppRoot` injects
`Pin to sidebar` / `Unpin from sidebar` into both the sidebar context menu and
the title-bar action menu for the active route. Pinned entries are
runtime-validated before use, and malformed records are ignored rather than
passed into sidebar rendering. A storage restriction or failed write keeps
pin/unpin changes in memory for the current session and does not crash the
shell. Pinned entries reuse the original sidebar node actions, so right-clicking
a pinned item shows the same contextual menu as the source item.

Explicit `contextActions`, including an empty list, replace only the
application-owned sidebar actions. The framework still adds the current
Pin/Unpin action without exposing title-bar-only actions in that menu.

When a ready snapshot is received, pins whose current `SidebarNode` still
exists are retained and their title, subtitle, badge, layout, and route
metadata are refreshed. Pins absent from the complete ready snapshot are
removed from React state and the selected adapter when it is available. While
the snapshot is not ready, persisted pins are left untouched so a temporary
loading, refresh, or error state cannot delete valid pins.

The collapsed tree state is also validated before it is used. An unavailable
or malformed value falls back to the node's `defaultCollapsed` behavior, and a
failed write keeps the current collapse state active in memory.

```tsx
{
  type: "item",
  id: project.id,
  title: project.name,
  route: { view: "project", projectId: project.id },
  pinnable: true,
  actions: projectActions(project),
}
```

For activity-style items with a context above the title, use the standard
`itemLayout` presentation field:

```tsx
{
  type: "item",
  id: "task:123",
  title: "Improve the task list",
  subtitle: "Frontend",
  badge: "running",
  badgeVariant: "running",
  badgeAppearance: "text",
  itemLayout: "subtitle-above-title",
  route: { view: "task", taskId: "123" },
}
```

Disable pinning with `sidebar.pinning: false`; customize storage/title with `sidebar.pinning.storageKey` and `sidebar.pinning.sectionTitle`.

### Application-owned pin persistence

Supply `sidebar.pinning.provider` to replace the local preference-backed provider
entirely. The default continues to use the selected preference adapter and
existing client-scoped namespace; select the browser preference adapter for
localStorage. An injected provider never reads or writes local pin storage,
and failures do not fall back to it.
The local default retains its session/reload behavior without live cross-tab
invalidation; applications provide live invalidation through `subscribe`.

```tsx
import type { SidebarPinProvider } from "@pablozaiden/webapp/web";

const provider: SidebarPinProvider = {
  load: (signal) => accountPins.load(signal),
  add: (pin, signal) => accountPins.add(pin, signal),
  remove: (id, signal) => accountPins.remove(id, signal),
  subscribe: (invalidate) => accountPins.subscribe(invalidate),
};

// Keep the provider stable for the current account/runtime identity.
<WebAppRoot {...appProps} sidebar={{ getNodes, pinning: { provider } }} />
```

`load` returns the ordered collection. `add` and `remove` are individual,
asynchronous mutations, not whole-list replacements. `subscribe` is optional;
notify on external changes and reconnects so Webapp can reload authoritative
state. All operations receive cancellation signals. Apps own authentication,
authorization, durable storage, and external change transport. The shared
`sidebarPinSchema` and `SidebarPin` contract are exported from `/contracts`;
the provider interface and pin type are also exported from `/web`.

Webapp owns initial loading, visible load/save errors with a read-only Retry,
and read/mutation ordering. A failed or uncertain mutation is never replayed
automatically. Pins render using the current matching nodes and their actions.
With an injected provider, missing or temporarily unavailable nodes are hidden,
not deleted from persistence; snapshot reconciliation never writes to the
provider. Removing an account pin requires an explicit Unpin operation.
