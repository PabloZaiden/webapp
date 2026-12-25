import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { createWebAppServer, defineRoutes, jsonResponse } from "@pablozaiden/webapp/server";
import { realtimeServerMessageSchema, type RealtimeServerMessage } from "@pablozaiden/webapp/contracts";
import { createRealtimeRuntime } from "../src/web/realtime/connection";
import { fetchAppRequest, onNetworkFailure } from "../src/web/network-failures";
import { createVersionedSyncController, type VersionedSyncState } from "../src/web/realtime/versioned-sync";
import { createLiveQueryController } from "../src/web/realtime/query-controller";

function deferred<T>() {
  return Promise.withResolvers<T>();
}
async function bounded<T>(promise: Promise<T>, condition: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`Timed out: ${condition}`)), 5_000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function fixture(maxBufferedBytes?: number) {
  const directory = resolve(".cache/tests", `realtime-${crypto.randomUUID()}`);
  const reservation = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = reservation.port!;
  await reservation.stop(true);
  let epoch = "first";
  let revision = 0;
  let text = "";
  let deferredDelta: Delta | undefined;
  let hold: ReturnType<typeof deferred<void>> | undefined;
  let snapshotStarted = deferred<void>();
  const app = createWebAppServer<Delta>({
    appName: "Realtime contract", envPrefix: "TEST_REALTIME", web: false,
    runtimeConfig: {
      appName: "Realtime contract", envPrefix: "TEST_REALTIME", host: "127.0.0.1", port,
      dataDir: directory, logLevel: "error", logLevelFromEnv: false,
      sameOriginDisabled: true,
      trustProxy: { enabled: false, headers: [], chain: "first" }, development: false,
    },
    realtime: { maxBufferedBytes, authenticate: () => ({ data: { userId: "recipient" } }) },
    routes: defineRoutes<Delta>({
      "/api/document": {
        auth: "public", sameOrigin: "mutations",
        async GET() {
          const cut = { epoch, revision, data: text };
          snapshotStarted.resolve();
          if (hold) await hold.promise;
          return jsonResponse(cut);
        },
        async POST(req, ctx) {
          const input = await req.json() as { text: string; otherOwner?: boolean; defer?: boolean };
          const baseRevision = revision++;
          text += input.text;
          const delta: Delta = { type: "document.delta", epoch, baseRevision, revision, text: input.text };
          if (input.defer) deferredDelta = delta;
          else ctx.realtime.publish(delta, { target: { userId: input.otherOwner ? "another-owner" : "recipient", documentId: "active" } });
          ctx.realtime.publishEntityChanged("documents", "active", { scope: "workspace", target: { userId: "recipient" } });
          return jsonResponse({ revision });
        },
      },
      "/api/document/owner": {
        auth: "public", sameOrigin: "mutations",
        async POST(req, ctx) {
          const input = await req.json() as { epoch: string };
          epoch = input.epoch;
          revision = 0;
          ctx.realtime.publishEntityChanged("documents", "active", { target: { userId: "recipient" } });
          return jsonResponse({ epoch });
        },
      },
      "/api/document/flush": {
        auth: "public", sameOrigin: "mutations",
        POST(_req, ctx) {
          if (deferredDelta) {
            ctx.realtime.publish(deferredDelta, { target: { userId: "recipient", documentId: "active" } });
            deferredDelta = undefined;
          }
          return jsonResponse({ ok: true });
        },
      },
      "/api/connections": {
        auth: "public", sameOrigin: "mutations",
        GET: (_req, ctx) => jsonResponse({ count: ctx.realtime.connectionCount }),
      },
    }),
  });
  let server = await app.start();
  const base = server.url.origin;
  const sockets: WebSocket[] = [];
  return {
    app, base, url: base.replace("http:", "ws:") + "/api/ws",
    sockets,
    async mutate(value: string, otherOwner = false, defer = false) {
      const response = await fetch(`${base}/api/document`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: value, otherOwner, defer }), signal: AbortSignal.timeout(5_000),
      });
      expect(response.status).toBe(200);
      await response.text();
    },
    hold() { hold = deferred<void>(); snapshotStarted = deferred<void>(); },
    observeSnapshot() { snapshotStarted = deferred<void>(); },
    started() { return bounded(snapshotStarted.promise, "snapshot request reached the server"); },
    release() { hold?.resolve(); hold = undefined; },
    async owner(nextEpoch: string) {
      const response = await fetch(`${base}/api/document/owner`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ epoch: nextEpoch }), signal: AbortSignal.timeout(5_000),
      });
      expect(response.status).toBe(200);
      await response.text();
    },
    async flush() {
      const response = await fetch(`${base}/api/document/flush`, { method: "POST", signal: AbortSignal.timeout(5_000) });
      expect(response.status).toBe(200);
      await response.text();
    },
    async restart() {
      await app.stop(true);
      epoch = "second";
      revision = 0;
      text = "after restart";
      server = await app.start();
    },
    async cleanup() {
      hold?.resolve();
      for (const socket of sockets) socket.close();
      await app.stop(true);
      rmSync(directory, { force: true, recursive: true });
    },
  };
}
interface Delta {
  type: string;
  epoch: string;
  revision: number;
  baseRevision: number;
  text: string;
}
async function frames(url: string, sockets: WebSocket[]) {
  const socket = new WebSocket(url);
  sockets.push(socket);
  const opened = deferred<void>();
  const queue: RealtimeServerMessage[] = [];
  let notify = deferred<void>();
  socket.onopen = () => opened.resolve();
  socket.onerror = () => opened.reject(new Error("WebSocket failed to open"));
  socket.onmessage = event => {
    queue.push(realtimeServerMessageSchema.parse(JSON.parse(String(event.data))));
    notify.resolve();
  };
  await bounded(opened.promise, "WebSocket open");
  return {
    socket,
    send(frame: unknown) { socket.send(JSON.stringify(frame)); },
    async next(): Promise<RealtimeServerMessage> {
      while (!queue.length) {
        notify = deferred<void>();
        await bounded(notify.promise, "next WebSocket frame");
      }
      return queue.shift()!;
    },
  };
}

// Product contract: concurrent interests share a transport; server selectors only narrow
// authenticated delivery, and retirement/backpressure never silently lose live state.
test("dynamic authenticated interests, deduplicated routing, retirement and delivery failure", async () => {
  const running = await fixture(2_048);
  try {
    const client = await frames(running.url, running.sockets);
    await running.mutate("before subscriptions");
    client.send({ type: "ping" });
    expect(await client.next()).toEqual({ type: "pong" });
    client.send({ type: "subscribe", subscriptionId: "list", generation: 1, interest: {
      kinds: ["state"], resources: ["documents"], actions: ["changed"], ids: ["active"], scopes: ["workspace"], types: ["documents.changed"],
    } });
    expect(await client.next()).toMatchObject({ type: "subscribed", subscriptionId: "list", generation: 1 });
    client.send({ type: "subscribe", subscriptionId: "detail", generation: 1, interest: {
      kinds: ["content"], types: ["document.delta"], targets: { documentId: ["active"] },
    } });
    expect(await client.next()).toMatchObject({ type: "subscribed", subscriptionId: "detail" });
    await running.mutate("visible");
    const content = await client.next();
    expect(content).toMatchObject({ type: "event", subscriptions: [{ subscriptionId: "detail", generation: 1 }], event: { text: "visible" } });
    expect(await client.next()).toMatchObject({ type: "event", subscriptions: [{ subscriptionId: "list", generation: 1 }] });
    client.send({ type: "subscribe", subscriptionId: "detail-overlap", generation: 1, interest: {
      kinds: ["content"], types: ["document.delta"],
    } });
    expect(await client.next()).toMatchObject({ type: "subscribed" });
    await running.mutate("overlap");
    expect(await client.next()).toMatchObject({
      type: "event", subscriptions: [{ subscriptionId: "detail", generation: 1 }, { subscriptionId: "detail-overlap", generation: 1 }],
      event: { text: "overlap" },
    });
    await client.next(); // The independently subscribed collection invalidation.
    await running.mutate("private", true);
    expect(await client.next()).toMatchObject({ type: "event", subscriptions: [{ subscriptionId: "list", generation: 1 }] });
    client.send({ type: "ping" });
    expect(await client.next()).toEqual({ type: "pong" });
    for (const subscriptionId of ["list", "detail", "detail-overlap"]) {
      client.send({ type: "unsubscribe", subscriptionId, generation: 2 });
      expect(await client.next()).toMatchObject({ type: "unsubscribed", subscriptionId, generation: 2 });
    }
    await running.mutate("no interests");
    client.send({ type: "ping" });
    expect(await client.next()).toEqual({ type: "pong" });
    client.send({ type: "subscribe", subscriptionId: "large", generation: 1, interest: { kinds: ["content"], types: ["document.delta"] } });
    expect(await client.next()).toMatchObject({ type: "subscribed" });
    const closed = deferred<number>();
    client.socket.onclose = event => closed.resolve(event.code);
    await running.mutate("x".repeat(4_096));
    expect(await client.next()).toMatchObject({ type: "error", code: "backpressure" });
    expect(await bounded(closed.promise, "backpressured socket closes")).toBe(1013);

    const invalid = await frames(running.url, running.sockets);
    invalid.send({ type: "subscribe", subscriptionId: "ownership", generation: 1, interest: {
      kinds: ["content"], targets: { userId: "another-owner" },
    } });
    expect(await invalid.next()).toMatchObject({ type: "error", code: "invalid_message" });
  } finally {
    await running.cleanup();
  }
});

// Product contract: acknowledged activation precedes the baseline; mutations during
// reads are applied once, and reconnect/owner retirement establish authoritative epochs
// while late delivery from the previous owner cannot duplicate or roll back content.
test("one runtime synchronizes concurrent projections through snapshot races and server restart", async () => {
  const running = await fixture();
  const runtime = createRealtimeRuntime({ url: running.url });
  let state: VersionedSyncState<string> = { status: "idle" };
  let changed = deferred<void>();
  const errors: Error[] = [];
  const sync = createVersionedSyncController<string, Delta>({
    load: async ({ signal }) => {
      const response = await fetch(`${running.base}/api/document`, { signal });
      return await response.json() as { epoch: string; revision: number; data: string };
    },
    version: event => event,
    reduce: (value, event) => value + event.text,
    onChange: next => { state = next; changed.resolve(); },
    maxBufferedEvents: 2,
  });
  async function waitState(predicate: () => boolean, condition: string) {
    while (!predicate()) {
      changed = deferred<void>();
      await bounded(changed.promise, `${condition}; last state=${JSON.stringify(state)}`);
    }
  }
  running.hold();
  const unsubscribeDetail = runtime.subscribe<Delta>({
    interest: { kinds: ["content"], types: ["document.delta"], targets: { documentId: "active" } },
    onSubscribed: activation => sync.activate(activation),
    onStatus: status => { if (status !== "open") sync.deactivate(); },
    onEvent: event => sync.receive(event), onError: error => errors.push(error),
  });
  const activated = deferred<void>();
  const unsubscribeList = runtime.subscribe({
    interest: { kinds: ["state"], resources: ["documents"] },
    onSubscribed: () => activated.resolve(), onEvent: () => {}, onError: error => errors.push(error),
  });
  try {
    await bounded(activated.promise, "second subscription activates on shared socket");
    expect(await (await fetch(`${running.base}/api/connections`)).json()).toEqual({ count: 1 });
    await running.started();
    const queuedRefresh = sync.refresh();
    await running.mutate("during read");
    running.release();
    await queuedRefresh;
    await waitState(() => state.status === "live" && state.revision === 1, "snapshot and buffered delta converge");
    expect(state.data).toBe("during read");
    await running.mutate(" live");
    await waitState(() => state.revision === 2, "live delta advances");
    expect(state.data).toBe("during read live");
    running.hold();
    const refreshing = sync.refresh();
    await running.started();
    await running.mutate(" one");
    await running.mutate(" two");
    await running.mutate(" three");
    running.release();
    await refreshing;
    await waitState(() => state.status === "live" && state.revision === 5, "a full temporary buffer recovers an authoritative baseline");
    expect(state.data).toBe("during read live one two three");
    await running.restart();
    await waitState(() => state.status === "live" && state.epoch === "second", "reconnect establishes a new baseline");
    expect(state.data).toBe("after restart");
    expect(state.revision).toBe(0);
    await running.mutate(" restored");
    await waitState(() => state.epoch === "second" && state.revision === 1, "restored interest receives live deltas");
    expect(state.data).toBe("after restart restored");
    await running.owner("cold");
    await sync.refresh();
    expect(state).toMatchObject({ status: "live", epoch: "cold", revision: 0, data: "after restart restored" });
    running.hold();
    const replacingOwner = sync.refresh();
    await running.started();
    await running.owner("active-next");
    await running.mutate(" tail");
    await running.owner("cold-next");
    running.release();
    await replacingOwner;
    expect(state).toMatchObject({ status: "live", epoch: "cold-next", revision: 0, data: "after restart restored tail" });
    await running.owner("active-final");
    await sync.refresh();
    await running.mutate(" delayed", false, true);
    await running.owner("cold-final");
    await sync.refresh();
    running.observeSnapshot();
    await running.flush();
    await running.started();
    await sync.refresh();
    expect(state).toMatchObject({ status: "live", epoch: "cold-final", revision: 0, data: "after restart restored tail delayed" });
  } finally {
    unsubscribeDetail();
    unsubscribeList();
    sync.dispose();
    runtime.dispose();
    await running.cleanup();
  }
});

// Product contract: authoritative collections preserve loaded data while recovering,
// coalesce invalidations, and never undo a mutation with a preceding HTTP read.
test("authoritative queries coalesce reads and serialize mutation reconciliation", async () => {
  const running = await fixture();
  const runtime = createRealtimeRuntime({ url: running.url });
  const query = createLiveQueryController<{ data: string }>({
    load: async (signal) => {
      const response = await fetch(`${running.base}/api/document`, { signal });
      return await response.json() as { data: string };
    },
    onChange: () => {},
  });
  const activated = deferred<void>();
  running.hold();
  const unsubscribe = runtime.subscribe({
    interest: { kinds: ["state"], resources: ["documents"] },
    onSubscribed: async () => { await query.activate(); activated.resolve(); },
    onStatus: status => { if (status !== "open") query.deactivate(); },
    onEvent: () => { void query.invalidate(); },
  });
  try {
    await running.started();
    await running.mutate("A");
    await running.mutate("B");
    running.release();
    await bounded(activated.promise, "dirty authoritative query converges");
    expect(query.getState()).toMatchObject({ data: { data: "AB" }, loading: false });
    running.hold();
    const precedingRead = query.invalidate();
    await running.started();
    const mutationFinished = deferred<void>();
    const mutation = query.mutate(async signal => {
      expect(signal.aborted).toBe(false);
      await running.mutate("C");
      mutationFinished.resolve();
      return "C";
    }, (previous, result) => ({ data: previous!.data + result }));
    await bounded(mutationFinished.promise, "mutation request completes before releasing older snapshot");
    running.release();
    await bounded(mutation, "mutation and queued authoritative refresh complete");
    await precedingRead;
    expect(query.getState()).toMatchObject({ data: { data: "ABC" }, loading: false });
  } finally {
    unsubscribe();
    query.deactivate();
    runtime.dispose();
    await running.cleanup();
  }
});

test("fetchAppRequest reports timeouts and unaborted WebKit transport aborts without reporting caller cancellation", async () => {
  const originalFetch = globalThis.fetch;
  const failures: { url: string; name: string }[] = [];
  const off = onNetworkFailure((request, error) => {
    failures.push({ url: request.url, name: error.name });
  });
  let mode: "timeout" | "webkit-abort" | "webkit-network" | "caller-abort" | "body-abort" | "body-timeout" = "timeout";
  globalThis.fetch = (async (input: string | URL | Request) => {
    const request = input instanceof Request ? input : new Request(input);
    if (mode === "timeout") {
      await new Promise<never>((_, reject) => {
        request.signal.addEventListener("abort", () => reject(request.signal.reason), { once: true });
      });
    }
    if (mode === "webkit-abort") throw new DOMException("The operation was aborted.", "AbortError");
    if (mode === "webkit-network") throw new DOMException("Network error", "NetworkError");
    if (mode === "caller-abort") {
      await new Promise<never>((_, reject) => {
        request.signal.addEventListener("abort", () => reject(request.signal.reason), { once: true });
      });
    }
    if (mode === "body-abort" || mode === "body-timeout") {
      const error = mode === "body-timeout"
        ? new DOMException("The operation timed out.", "TimeoutError")
        : new DOMException("The operation was aborted.", "AbortError");
      const stream = new ReadableStream<Uint8Array>({
        pull() { throw error; },
      });
      return new Response(stream, { status: 200 });
    }
    return new Response("ok");
  }) as typeof fetch;
  try {
    mode = "timeout";
    const caller = new AbortController();
    await expect(fetchAppRequest(new Request("http://example.test/timeout", {
      signal: AbortSignal.any([caller.signal, AbortSignal.timeout(15)]),
    }))).rejects.toThrow();
    expect(failures).toEqual([{ url: "http://example.test/timeout", name: "TimeoutError" }]);

    failures.length = 0;
    mode = "webkit-abort";
    await expect(fetchAppRequest(new Request("http://example.test/webkit-abort"))).rejects.toThrow();
    mode = "webkit-network";
    await expect(fetchAppRequest(new Request("http://example.test/webkit-network"))).rejects.toThrow();
    expect(failures).toEqual([
      { url: "http://example.test/webkit-abort", name: "AbortError" },
      { url: "http://example.test/webkit-network", name: "NetworkError" },
    ]);

    failures.length = 0;
    mode = "caller-abort";
    const explicit = new AbortController();
    const pending = fetchAppRequest(new Request("http://example.test/caller-abort", {
      signal: AbortSignal.any([explicit.signal, AbortSignal.timeout(5_000)]),
    }));
    explicit.abort(new DOMException("Cancelled", "AbortError"));
    await expect(pending).rejects.toThrow();
    expect(failures).toEqual([]);

    failures.length = 0;
    mode = "body-abort";
    const bodyAbortRes = await fetchAppRequest(new Request("http://example.test/body-abort"));
    await expect(bodyAbortRes.text()).rejects.toThrow();
    mode = "body-timeout";
    const bodyTimeoutRes = await fetchAppRequest(new Request("http://example.test/body-timeout"));
    await expect(bodyTimeoutRes.text()).rejects.toThrow();
    expect(failures).toEqual([
      { url: "http://example.test/body-abort", name: "AbortError" },
      { url: "http://example.test/body-timeout", name: "TimeoutError" },
    ]);
  } finally {
    off();
    globalThis.fetch = originalFetch;
  }
});

test("createLiveQueryController clears stale error on suspend while preserving data", async () => {
  let fail = false;
  const states: { data?: string; error?: string; loading: boolean }[] = [];
  const controller = createLiveQueryController<string>({
    load: async () => {
      if (fail) throw new Error("transient");
      return "loaded";
    },
    onChange: next => states.push({ data: next.data, error: next.error?.message, loading: next.loading }),
  });
  await controller.activate();
  expect(controller.getState()).toEqual({ data: "loaded", loading: false });
  fail = true;
  await controller.invalidate();
  expect(controller.getState().error?.message).toBe("transient");
  expect(controller.getState().data).toBe("loaded");
  controller.suspend();
  expect(controller.getState()).toEqual({ data: "loaded", error: undefined, loading: false });
  expect(states.at(-1)).toEqual({ data: "loaded", error: undefined, loading: false });
  controller.deactivate();
});

test("RealtimeRuntime probes healthy sockets and bypasses backoff when document becomes visible", async () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const windowTarget = new EventTarget();
  const documentTarget = new EventTarget() as EventTarget & { visibilityState: DocumentVisibilityState };
  documentTarget.visibilityState = "visible";
  Object.defineProperty(globalThis, "window", { value: windowTarget, configurable: true, writable: true });
  Object.defineProperty(globalThis, "document", { value: documentTarget, configurable: true, writable: true });

  const pings: number[] = [];
  let connections = 0;
  let server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req, srv) {
      if (srv.upgrade(req)) return undefined;
      return new Response("ok");
    },
    websocket: {
      open() { connections++; },
      message(ws, raw) {
        const frame = JSON.parse(String(raw)) as { type: string; subscriptionId?: string; generation?: number };
        if (frame.type === "ping") {
          pings.push(Date.now());
          ws.send(JSON.stringify({ type: "pong" }));
        } else if (frame.type === "subscribe") {
          ws.send(JSON.stringify({ type: "subscribed", subscriptionId: frame.subscriptionId, generation: frame.generation }));
        }
      },
    },
  });
  const port = server.port!;
  const runtime = createRealtimeRuntime({ url: `ws://127.0.0.1:${port}/ws` });
  let subscribed = deferred<void>();
  let closedCount = 0;
  let waitForClosed: { target: number; gate: ReturnType<typeof deferred<void>> } | undefined;
  const unsubscribe = runtime.subscribe({
    interest: { kinds: ["state"], resources: ["items"] },
    onStatus: status => {
      if (status === "closed") {
        closedCount++;
        if (waitForClosed && closedCount >= waitForClosed.target) {
          waitForClosed.gate.resolve();
          waitForClosed = undefined;
        }
      }
    },
    onSubscribed: () => subscribed.resolve(),
    onEvent: () => {},
  });
  try {
    await bounded(subscribed.promise, "initial subscription acknowledged");
    const pingsBefore = pings.length;
    documentTarget.visibilityState = "hidden";
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    documentTarget.visibilityState = "visible";
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    for (let i = 0; i < 40 && pings.length === pingsBefore; i++) await Bun.sleep(10);
    expect(pings.length).toBeGreaterThan(pingsBefore);
    expect(connections).toBe(1);

    // Let retries back off to 1,000 ms (3 closed transitions: initial close -> 250 ms -> 500 ms -> 1,000 ms pending),
    // then restart the server and verify visibilitychange reconnects immediately instead of waiting for backoff.
    const backedOff = deferred<void>();
    waitForClosed = { target: closedCount + 3, gate: backedOff };
    await server.stop(true);
    await bounded(backedOff.promise, "runtime backed off to 1,000 ms retry window");
    subscribed = deferred<void>();
    server = Bun.serve({
      port,
      hostname: "127.0.0.1",
      fetch(req, srv) {
        if (srv.upgrade(req)) return undefined;
        return new Response("ok");
      },
      websocket: {
        open() { connections++; },
        message(ws, raw) {
          const frame = JSON.parse(String(raw)) as { type: string; subscriptionId?: string; generation?: number };
          if (frame.type === "ping") ws.send(JSON.stringify({ type: "pong" }));
          else if (frame.type === "subscribe") {
            ws.send(JSON.stringify({ type: "subscribed", subscriptionId: frame.subscriptionId, generation: frame.generation }));
          }
        },
      },
    });
    await Bun.sleep(50);
    expect(connections).toBe(1);
    const startedAt = performance.now();
    documentTarget.visibilityState = "visible";
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    await bounded(subscribed.promise, "visibilitychange triggers immediate reconnect");
    expect(performance.now() - startedAt).toBeLessThan(400);
    expect(connections).toBe(2);
  } finally {
    unsubscribe();
    runtime.dispose();
    await server.stop(true);
    if (originalWindow === undefined) delete (globalThis as Record<string, unknown>)["window"];
    else Object.defineProperty(globalThis, "window", { value: originalWindow, configurable: true, writable: true });
    if (originalDocument === undefined) delete (globalThis as Record<string, unknown>)["document"];
    else Object.defineProperty(globalThis, "document", { value: originalDocument, configurable: true, writable: true });
  }
});
