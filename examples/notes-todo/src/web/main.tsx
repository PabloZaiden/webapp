import { Badge, Button, ConfirmDialog, DataList, DataListRow, EmptyState, EntityHeader, ErrorState, FormActions, Page, Panel, SelectField, TextAreaField, TextField, ThemeProvider, ThemeSelect, WebAppRoot, appJson, configureWebAppPreferences, createBrowserPreferenceAdapter, initializeWebAppTheme, renderWebApp, replaceWebAppRoute, useCallback, useEffect, useLiveQuery, useState, type ActionMenuItem, type SidebarNode, type SidebarNodeSnapshot, type WebAppRoute } from "@pablozaiden/webapp/web";
import "@pablozaiden/webapp/web/styles.css";
import "./styles.css";
import favicon from "../favicon.svg";

interface Section {
  id: string;
  title: string;
  parentId?: string;
}

interface Note {
  id: string;
  sectionId: string;
  title: string;
  body: string;
  updatedAt: string;
}

interface Todo {
  id: string;
  sectionId: string;
  title: string;
  completed: boolean;
  priority: "low" | "normal" | "high";
  updatedAt: string;
}

interface NotesTodoSnapshot {
  sections: Section[];
  notes: Note[];
  todos: Todo[];
}
type MutateNotes = ReturnType<typeof useLiveQuery<NotesTodoSnapshot | null>>["mutate"];

configureWebAppPreferences({ adapter: createBrowserPreferenceAdapter() });
initializeWebAppTheme();

function navigateTo(route: WebAppRoute) {
  replaceWebAppRoute(route);
}

function sectionTitle(sections: Section[], sectionId: string): string {
  return sections.find((section) => section.id === sectionId)?.title ?? "Unknown list";
}

function todoBadge(todo: Todo) {
  if (todo.completed) return <Badge variant="success">done</Badge>;
  return <Badge variant={todo.priority === "high" ? "error" : todo.priority === "low" ? "disabled" : "warning"}>{todo.priority}</Badge>;
}

function Dashboard({ sections, notes, todos }: { sections: Section[]; notes: Note[]; todos: Todo[] }) {
  const openTodos = todos.filter((todo) => !todo.completed);
  const highPriority = openTodos.filter((todo) => todo.priority === "high");
  return (
    <Page className="notes-stack">
      <EntityHeader
        eyebrow="Example app"
        title="Notes TODO"
        description="A realistic multi-user workspace with nested lists, item actions, pins, header actions and scoped realtime."
      />
      <div className="notes-grid">
        <Panel title="Focus" description="Open work across all lists.">
          <DataList empty={<EmptyState title="No open tasks" />}>
            {openTodos.slice(0, 5).map((todo) => (
              <DataListRow
                key={todo.id}
                title={todo.title}
                description={sectionTitle(sections, todo.sectionId)}
                badge={todoBadge(todo)}
                onClick={() => navigateTo({ view: "todo", todoId: todo.id })}
              />
            ))}
          </DataList>
        </Panel>
        <Panel title="Recent notes" description="Knowledge captured in lists.">
          <DataList empty={<EmptyState title="No notes yet" />}>
            {notes.slice(0, 5).map((note) => (
              <DataListRow
                key={note.id}
                title={note.title}
                description={sectionTitle(sections, note.sectionId)}
                meta={new Date(note.updatedAt).toLocaleString()}
                metaPlacement="below"
                onClick={() => navigateTo({ view: "note", noteId: note.id })}
              />
            ))}
          </DataList>
        </Panel>
        <Panel title="Workspace">
          <div className="notes-stats">
            <span><strong>{sections.length}</strong><small>lists</small></span>
            <span><strong>{notes.length}</strong><small>notes</small></span>
            <span><strong>{openTodos.length}</strong><small>open tasks</small></span>
            <span><strong>{highPriority.length}</strong><small>high priority</small></span>
          </div>
        </Panel>
      </div>
    </Page>
  );
}

function SectionView({ route, sections, notes, todos }: { route: WebAppRoute; sections: Section[]; notes: Note[]; todos: Todo[] }) {
  const sectionId = String(route["sectionId"] ?? sections[0]?.id ?? "");
  const section = sections.find((item) => item.id === sectionId);
  if (!section) return <Page><EmptyState title="List not found" /></Page>;

  const sectionNotes = notes.filter((note) => note.sectionId === section.id);
  const sectionTodos = todos.filter((todo) => todo.sectionId === section.id);
  const openTodos = sectionTodos.filter((todo) => !todo.completed);
  return (
    <Page className="notes-stack">
      <EntityHeader
        eyebrow="List"
        title={section.title}
        description={`${openTodos.length} open tasks · ${sectionNotes.length} notes`}
      />
      <Panel title="Tasks" description="Task rows use framework data-list styling.">
        <DataList empty={<EmptyState title="No tasks in this list" description="Use the title-bar action menu to create a task in this list." />}>
          {sectionTodos.map((todo) => (
            <DataListRow
              key={todo.id}
              title={todo.title}
              description={todo.completed ? "Completed" : "Open"}
              badge={todoBadge(todo)}
              onClick={() => navigateTo({ view: "todo", todoId: todo.id })}
            />
          ))}
        </DataList>
      </Panel>
      <Panel title="Notes">
        <DataList empty={<EmptyState title="No notes in this list" description="Use the title-bar action menu to create a note in this list." />}>
          {sectionNotes.map((note) => (
            <DataListRow key={note.id} title={note.title} description={note.body || "Empty note"} onClick={() => navigateTo({ view: "note", noteId: note.id })} />
          ))}
        </DataList>
      </Panel>
    </Page>
  );
}

function TasksView({ route, sections, todos }: { route: WebAppRoute; sections: Section[]; todos: Todo[] }) {
  const filter = String(route["filter"] ?? "open");
  const filtered = todos.filter((todo) => {
    if (filter === "high") return !todo.completed && todo.priority === "high";
    if (filter === "completed") return todo.completed;
    return !todo.completed;
  });
  return (
    <Page>
      <Panel title={filter === "high" ? "High priority tasks" : filter === "completed" ? "Completed tasks" : "Open tasks"}>
        <DataList empty={<EmptyState title="No matching tasks" />}>
          {filtered.map((todo) => (
            <DataListRow
              key={todo.id}
              title={todo.title}
              description={sectionTitle(sections, todo.sectionId)}
              badge={todoBadge(todo)}
              onClick={() => navigateTo({ view: "todo", todoId: todo.id })}
            />
          ))}
        </DataList>
      </Panel>
    </Page>
  );
}

function NotesView({ sections, notes }: { sections: Section[]; notes: Note[] }) {
  return (
    <Page>
      <Panel title="All notes" description="A flat note index backed by the same list-owned data.">
        <DataList empty={<EmptyState title="No notes yet" />}>
          {notes.map((note) => (
            <DataListRow
              key={note.id}
              title={note.title}
              description={sectionTitle(sections, note.sectionId)}
              meta={new Date(note.updatedAt).toLocaleString()}
              onClick={() => navigateTo({ view: "note", noteId: note.id })}
            />
          ))}
        </DataList>
      </Panel>
    </Page>
  );
}

function NoteEditor({ route, notes, sections, mutate }: { route: WebAppRoute; notes: Note[]; sections: Section[]; mutate: MutateNotes }) {
  const note = notes.find((item) => item.id === route["noteId"]);
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const [sectionId, setSectionId] = useState(note?.sectionId ?? sections[0]?.id ?? "");
  useEffect(() => {
    setTitle(note?.title ?? "");
    setBody(note?.body ?? "");
    setSectionId(note?.sectionId ?? sections[0]?.id ?? "");
  }, [note, sections]);
  if (!note) return <Page><EmptyState title="Note not found" /></Page>;
  return (
    <Page>
      <Panel title="Edit note" description="The active note actions are also available from the title bar menu.">
        <div className="notes-form">
          <TextField label="Title" value={title} onChange={(event) => setTitle(event.currentTarget.value)} />
          <SelectField label="List" value={sectionId} onChange={(event) => setSectionId(event.currentTarget.value)}>
            {sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
          </SelectField>
          <TextAreaField label="Body" value={body} onChange={(event) => setBody(event.currentTarget.value)} />
          <FormActions>
            <Button type="button" variant="primary" onClick={() => void mutate(signal => appJson(`/api/notes/${note.id}`, { method: "PATCH", signal, body: JSON.stringify({ title, body, sectionId }) }))}>Save note</Button>
          </FormActions>
        </div>
      </Panel>
    </Page>
  );
}

function TodoEditor({ route, todos, sections, mutate }: { route: WebAppRoute; todos: Todo[]; sections: Section[]; mutate: MutateNotes }) {
  const todo = todos.find((item) => item.id === route["todoId"]);
  const [title, setTitle] = useState(todo?.title ?? "");
  const [sectionId, setSectionId] = useState(todo?.sectionId ?? sections[0]?.id ?? "");
  const [priority, setPriority] = useState<Todo["priority"]>(todo?.priority ?? "normal");
  useEffect(() => {
    setTitle(todo?.title ?? "");
    setSectionId(todo?.sectionId ?? sections[0]?.id ?? "");
    setPriority(todo?.priority ?? "normal");
  }, [todo, sections]);
  if (!todo) return <Page><EmptyState title="Task not found" /></Page>;
  return (
    <Page>
      <Panel title="Edit task" description={todo.completed ? "This task is completed." : "This task is open."}>
        <div className="notes-form">
          <TextField label="Title" value={title} onChange={(event) => setTitle(event.currentTarget.value)} />
          <SelectField label="List" value={sectionId} onChange={(event) => setSectionId(event.currentTarget.value)}>
            {sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
          </SelectField>
          <SelectField label="Priority" value={priority} onChange={(event) => setPriority(event.currentTarget.value as Todo["priority"])}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </SelectField>
          <FormActions>
            <Button type="button" variant="primary" onClick={() => void mutate(signal => appJson(`/api/todos/${todo.id}`, { method: "PATCH", signal, body: JSON.stringify({ title, sectionId, priority }) }))}>Save task</Button>
          </FormActions>
        </div>
      </Panel>
    </Page>
  );
}

function NewSectionView({ route, sections, mutate }: { route: WebAppRoute; sections: Section[]; mutate: MutateNotes }) {
  const [title, setTitle] = useState("");
  const parentId = String(route["parentId"] ?? "");
  async function submit() {
    if (!title.trim()) return;
    const section = await mutate(signal => appJson<Section>("/api/sections", { method: "POST", signal, body: JSON.stringify({ title, parentId: parentId || undefined }) }));
    navigateTo({ view: "section", sectionId: section.id });
  }
  return (
    <Page>
      <Panel title="New list" description="Lists can be nested and every list item can expose contextual actions.">
        <div className="notes-form">
          <TextField label="List name" value={title} onChange={(event) => setTitle(event.currentTarget.value)} autoFocus />
          <SelectField label="Parent list" value={parentId} onChange={(event) => navigateTo({ view: "new-section", parentId: event.currentTarget.value || undefined })}>
            <option value="">Top level</option>
            {sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
          </SelectField>
          <FormActions><Button type="button" variant="primary" disabled={!title.trim()} onClick={() => void submit()}>Create list</Button></FormActions>
        </div>
      </Panel>
    </Page>
  );
}

function NewNoteView({ route, sections, mutate }: { route: WebAppRoute; sections: Section[]; mutate: MutateNotes }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sectionId, setSectionId] = useState(String(route["sectionId"] ?? sections[0]?.id ?? ""));
  async function submit() {
    if (!title.trim() || !sectionId) return;
    const note = await mutate(signal => appJson<Note>("/api/notes", { method: "POST", signal, body: JSON.stringify({ title, body, sectionId }) }));
    navigateTo({ view: "note", noteId: note.id });
  }
  return (
    <Page>
      <Panel title="New note" description="Dedicated creation flow for notes.">
        <div className="notes-form">
          <TextField label="Title" value={title} onChange={(event) => setTitle(event.currentTarget.value)} autoFocus />
          <SelectField label="List" value={sectionId} onChange={(event) => setSectionId(event.currentTarget.value)}>
            {sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
          </SelectField>
          <TextAreaField label="Body" value={body} onChange={(event) => setBody(event.currentTarget.value)} />
          <FormActions><Button type="button" variant="primary" disabled={!title.trim() || !sectionId} onClick={() => void submit()}>Create note</Button></FormActions>
        </div>
      </Panel>
    </Page>
  );
}

function NewTodoView({ route, sections, mutate }: { route: WebAppRoute; sections: Section[]; mutate: MutateNotes }) {
  const [title, setTitle] = useState("");
  const [sectionId, setSectionId] = useState(String(route["sectionId"] ?? sections[0]?.id ?? ""));
  const [priority, setPriority] = useState<Todo["priority"]>("normal");
  async function submit() {
    if (!title.trim() || !sectionId) return;
    const todo = await mutate(signal => appJson<Todo>("/api/todos", { method: "POST", signal, body: JSON.stringify({ title, sectionId, priority }) }));
    navigateTo({ view: "todo", todoId: todo.id });
  }
  return (
    <Page>
      <Panel title="New task" description="Dedicated creation flow for tasks.">
        <div className="notes-form">
          <TextField label="Title" value={title} onChange={(event) => setTitle(event.currentTarget.value)} autoFocus />
          <SelectField label="List" value={sectionId} onChange={(event) => setSectionId(event.currentTarget.value)}>
            {sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
          </SelectField>
          <SelectField label="Priority" value={priority} onChange={(event) => setPriority(event.currentTarget.value as Todo["priority"])}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </SelectField>
          <FormActions><Button type="button" variant="primary" disabled={!title.trim() || !sectionId} onClick={() => void submit()}>Create task</Button></FormActions>
        </div>
      </Panel>
    </Page>
  );
}

function NotesTodoApp({ authEnabled }: { authEnabled: boolean }) {
  const [deletion, setDeletion] = useState<{ kind: "note" | "todo"; id: string; title: string }>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string>();
  const { data, error, loading, refresh, mutate } = useLiveQuery<NotesTodoSnapshot | null>({
    load: async (signal) => {
      const [sections, notes, todos] = await Promise.all([
        appJson<Section[]>("/api/sections", { signal }),
        appJson<Note[]>("/api/notes", { signal }),
        appJson<Todo[]>("/api/todos", { signal }),
      ]);
      return { sections, notes, todos };
    },
    realtime: { resources: ["sections", "notes", "todos"] },
  });
  const sections = data?.sections ?? [];
  const notes = data?.notes ?? [];
  const todos = data?.todos ?? [];
  const sidebarSnapshotReady = data != null && !loading && !error;

  const patchTodo = useCallback(async (todo: Todo, patch: Partial<Todo>) => {
    await mutate(signal => appJson(`/api/todos/${todo.id}`, { method: "PATCH", signal, body: JSON.stringify(patch) }));
  }, [mutate]);

  async function confirmDelete() {
    if (!deletion) return;
    setDeleting(true);
    setDeleteError(undefined);
    try {
      await mutate(signal => appJson(`/api/${deletion.kind === "note" ? "notes" : "todos"}/${deletion.id}`, { method: "DELETE", signal }));
      setDeletion(undefined);
    } catch (value) { setDeleteError(value instanceof Error ? value.message : String(value)); }
    finally { setDeleting(false); }
  }

  const sectionActions = useCallback((section: Section): ActionMenuItem[] => [
    { id: "new-task", label: "New task in list", onAction: () => navigateTo({ view: "new-todo", sectionId: section.id }) },
    { id: "new-note", label: "New note in list", onAction: () => navigateTo({ view: "new-note", sectionId: section.id }) },
    { id: "new-child-list", label: "New child list", onAction: () => navigateTo({ view: "new-section", parentId: section.id }) },
  ], []);

  const noteActions = useCallback((note: Note): ActionMenuItem[] => [
    { id: "open-note", label: "Open note", onAction: () => navigateTo({ view: "note", noteId: note.id }) },
    { id: "delete-note", label: "Delete note", destructive: true, onAction: () => { setDeleteError(undefined); setDeletion({ kind: "note", id: note.id, title: note.title }); } },
  ], []);

  const todoActions = useCallback((todo: Todo): ActionMenuItem[] => [
    { id: "toggle-task", label: todo.completed ? "Mark open" : "Mark completed", onAction: () => void patchTodo(todo, { completed: !todo.completed }) },
    { id: "high-priority", label: "Mark high priority", disabled: todo.priority === "high", onAction: () => void patchTodo(todo, { priority: "high" }) },
    { id: "delete-task", label: "Delete task", destructive: true, onAction: () => { setDeleteError(undefined); setDeletion({ kind: "todo", id: todo.id, title: todo.title }); } },
  ], [patchTodo]);

  const sidebarNodes = useCallback(({ search }: { search: string }): SidebarNodeSnapshot => {
    const query = search.trim().toLowerCase();
    const matches = (value: string | undefined) => !query || (value ?? "").toLowerCase().includes(query);
    const openTodos = todos.filter((todo) => !todo.completed && (matches(todo.title) || matches(sectionTitle(sections, todo.sectionId))));
    const completedTodos = todos.filter((todo) => todo.completed && (matches(todo.title) || matches(sectionTitle(sections, todo.sectionId))));
    const noteItems = notes
      .filter((note) => matches(note.title) || matches(note.body) || matches(sectionTitle(sections, note.sectionId)))
      .map((note) => ({
        type: "item" as const,
        id: `note:${note.id}`,
        sectionId: note.sectionId,
        title: note.title,
        subtitle: sectionTitle(sections, note.sectionId),
        route: { view: "note", noteId: note.id },
        pinnable: true,
        pinId: `note:${note.id}`,
        actions: noteActions(note),
      }));
    const todoItems = openTodos.map((todo) => ({
      type: "item" as const,
      id: `todo:${todo.id}`,
      sectionId: todo.sectionId,
      title: todo.title,
      subtitle: sectionTitle(sections, todo.sectionId),
      route: { view: "todo", todoId: todo.id },
      pinnable: true,
      pinId: `todo:${todo.id}`,
      badge: todo.priority === "high" ? "high" : undefined,
      badgeVariant: "error" as const,
      actions: todoActions(todo),
      swipeActions: todoActions(todo).filter((action) => action.id === "toggle-task"),
    }));
    const completedTodoItems = completedTodos.map((todo) => ({
      type: "item" as const,
      id: `todo:${todo.id}`,
      title: todo.title,
      subtitle: `${sectionTitle(sections, todo.sectionId)} · completed`,
      route: { view: "todo", todoId: todo.id },
      pinnable: true,
      pinId: `todo:${todo.id}`,
      hidePin: true,
      badge: "done",
      badgeVariant: "success" as const,
      actions: todoActions(todo),
    }));

    function groupByList(items: (SidebarNode & { sectionId: string })[]) {
      const groups = new Map<string, SidebarNode[]>();
      for (const item of items) {
        const group = groups.get(item.sectionId);
        if (group) group.push(item);
        else groups.set(item.sectionId, [item]);
      }
      return groups;
    }
    const tasksByList = groupByList(todoItems);
    const notesByList = groupByList(noteItems);
    const listNodes = sections.filter((section) => matches(section.title)).map((section): SidebarNode => {
      const listTodos = tasksByList.get(section.id) ?? [];
      const listNotes = notesByList.get(section.id) ?? [];
      return {
        type: "item", id: `section:${section.id}`, title: section.title,
        subtitle: section.parentId ? sectionTitle(sections, section.parentId) : `${listNotes.length} notes`,
        route: { view: "section", sectionId: section.id },
        pinnable: true, pinIcon: section.title.slice(0, 1).toUpperCase(), pinGroup: "Lists", drillDown: true,
        badge: `${listTodos.length} open`, badgeAppearance: "text", actions: sectionActions(section),
        children: [
          { type: "section", id: `tasks:${section.id}`, title: "Tasks", children: listTodos, emptyLabel: "All caught up",
            action: { id: "new-task", title: "New task", route: { view: "new-todo", sectionId: section.id } } },
          { type: "section", id: `notes:${section.id}`, title: "Notes", children: listNotes,
            action: { id: "new-note", title: "New note", route: { view: "new-note", sectionId: section.id } } },
        ],
      };
    });
    const nodes: SidebarNode[] = [
      { type: "section", id: "open", title: "Open tasks", sectionStyle: "heading", badge: String(todoItems.length), children: todoItems, emptyLabel: "All caught up" },
      {
        type: "section",
        id: "lists",
        title: "Lists",
        destination: "explore",
        children: listNodes,
      },
      {
        type: "section",
        id: "notes",
        title: "Notes",
        destination: "explore",
        children: noteItems,
      },
      {
        type: "section",
        id: "tasks",
        title: "Smart views",
        destination: "explore",
        children: ([
          { type: "item", id: "tasks:open", title: "Open", subtitle: "Smart view", route: { view: "tasks", filter: "open" }, pinnable: true, badge: String(openTodos.length || ""), badgeVariant: "warning" },
          { type: "item", id: "tasks:high", title: "High priority", subtitle: "Smart view", route: { view: "tasks", filter: "high" }, pinnable: true, badge: String(openTodos.filter((todo) => todo.priority === "high").length || ""), badgeVariant: "error" },
          { type: "item", id: "tasks:completed", title: "Completed", subtitle: "Smart view", route: { view: "tasks", filter: "completed" }, pinnable: true, badge: String(completedTodos.length || ""), badgeVariant: "success" },
        ] satisfies SidebarNode[]).filter((item) => matches(item.title)),
      },
      { type: "section", id: "completed", title: "Completed", destination: "explore", children: completedTodoItems },
    ];
    return {
      nodes: query ? nodes.filter((node) => node.children?.length) : nodes,
      ready: sidebarSnapshotReady,
    };
  }, [noteActions, notes, sectionActions, sections, sidebarSnapshotReady, todoActions, todos]);

  const headerActions = useCallback(({ route }: { route: WebAppRoute; defaultTitle: string }): ActionMenuItem[] => {
    if (route.view === "home") {
      return [
        { id: "new-task", label: "New task", onAction: () => navigateTo({ view: "new-todo", sectionId: sections[0]?.id }) },
        { id: "new-note", label: "New note", onAction: () => navigateTo({ view: "new-note", sectionId: sections[0]?.id }) },
        { id: "new-list", label: "New list", onAction: () => navigateTo({ view: "new-section" }) },
      ];
    }
    if (route.view === "tasks") {
      return [{ id: "new-task", label: "New task", onAction: () => navigateTo({ view: "new-todo", sectionId: sections[0]?.id }) }];
    }
    if (route.view === "notes") {
      return [{ id: "new-note", label: "New note", onAction: () => navigateTo({ view: "new-note", sectionId: sections[0]?.id }) }];
    }
    return [];
  }, [sections]);

  const renderTitle = useCallback(({ route, defaultTitle }: { route: WebAppRoute; defaultTitle: string }) => {
    if (route.view === "section") return sections.find((item) => item.id === route["sectionId"])?.title ?? "List";
    if (route.view === "note") return notes.find((item) => item.id === route["noteId"])?.title ?? "Note";
    if (route.view === "todo") return todos.find((item) => item.id === route["todoId"])?.title ?? "Task";
    if (route.view === "new-section") return "New list";
    if (route.view === "new-note") return "New note";
    if (route.view === "new-todo") return "New task";
    if (route.view === "tasks") return route["filter"] === "high" ? "High priority" : route["filter"] === "completed" ? "Completed" : "Open tasks";
    if (route.view === "notes") return "All notes";
    return defaultTitle;
  }, [notes, sections, todos]);

  return (
    <><WebAppRoot
      appName="Notes TODO"
      appIcon={favicon}
      homeRoute={{ view: "home" }}
      mainOverlay={error ? (
        <ErrorState title="Could not load notes and tasks" description={error.message} action={<Button type="button" onClick={() => void refresh()}>Retry</Button>} />
      ) : undefined}
      sidebar={{
        topActions: [
          { id: "new-task", title: "New task", icon: "+", route: { view: "new-todo", sectionId: sections[0]?.id } },
          { id: "new-note", title: "New note", icon: "chat", route: { view: "new-note", sectionId: sections[0]?.id } },
        ],
        homeTitle: "Open tasks",
        footerAction: { id: "new-list", title: "New list", icon: "+", route: { view: "new-section" } },
        getNodes: sidebarNodes,
      }}
      routes={{
        home: <Dashboard sections={sections} notes={notes} todos={todos} />,
        section: (route) => <SectionView route={route} sections={sections} notes={notes} todos={todos} />,
        tasks: (route) => <TasksView route={route} sections={sections} todos={todos} />,
        notes: <NotesView sections={sections} notes={notes} />,
        note: (route) => <NoteEditor route={route} notes={notes} sections={sections} mutate={mutate} />,
        todo: (route) => <TodoEditor route={route} todos={todos} sections={sections} mutate={mutate} />,
        "new-section": (route) => <NewSectionView route={route} sections={sections} mutate={mutate} />,
        "new-note": (route) => <NewNoteView route={route} sections={sections} mutate={mutate} />,
        "new-todo": (route) => <NewTodoView route={route} sections={sections} mutate={mutate} />,
      }}
      header={{
        renderTitle,
        getActions: headerActions,
      }}
      settings={{
        sections: [
          {
            id: "notes",
            title: "Notes TODO",
            rows: [
              { id: "theme", title: "Theme", content: <ThemeSelect /> },
              { id: "lists", title: "Lists", description: `${sections.length} lists with nested sidebar items.` },
              { id: "content", title: "Content", description: `${notes.length} notes and ${todos.filter((todo) => !todo.completed).length} open tasks.` },
              ...(authEnabled ? [{ id: "logout", title: "Session", actions: [{
                id: "logout", label: "Sign out", onAction: async () => {
                  await appJson("/api/example/auth/logout", { method: "POST" });
                  window.location.reload();
                },
              }] }] : []),
            ],
          },
        ],
      }}
    /><ConfirmDialog open={Boolean(deletion)} title={`Delete ${deletion?.kind === "note" ? "note" : "task"}?`}
      message={deleteError ?? `Permanently delete "${deletion?.title ?? ""}"?`} confirmLabel="Delete" danger loading={deleting}
      onCancel={() => setDeletion(undefined)} onConfirm={() => void confirmDelete()} /></>
  );
}

function ExampleApplication() {
  const [status, setStatus] = useState<{ enabled: boolean; authenticated: boolean }>();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  useEffect(() => {
    void appJson<{ enabled: boolean; authenticated: boolean }>("/api/example/auth/status").then(setStatus)
      .catch(value => setError(value instanceof Error ? value.message : String(value)));
  }, []);
  if (status?.authenticated) return <NotesTodoApp authEnabled={status.enabled} />;
  async function login() {
    setPending(true);
    setError(undefined);
    try { await appJson("/api/example/auth/login", { method: "POST", body: JSON.stringify({ password }) }); window.location.reload(); }
    catch (value) { setError(value instanceof Error ? value.message : String(value)); }
    finally { setPending(false); }
  }
  return <ThemeProvider><main className="wapp-auth-screen"><Panel title={status ? "Sign in" : "Notes TODO"}>
    {status ? <form onSubmit={event => { event.preventDefault(); void login(); }}>
      <TextField label="Password" type="password" autoComplete="current-password" required value={password}
        onChange={event => setPassword(event.currentTarget.value)} />
      <FormActions><Button type="submit" variant="primary" loading={pending}>Sign in</Button></FormActions>
    </form> : !error ? <p>Loading…</p> : null}
    {error ? <ErrorState description={error} /> : null}
  </Panel></main></ThemeProvider>;
}
renderWebApp(<ExampleApplication />);
