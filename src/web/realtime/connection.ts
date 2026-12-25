import {
  realtimeClientMessageSchema, realtimeServerMessageSchema,
  type RealtimeClientMessage,
} from "../../contracts/realtime";
import { createLogger } from "../logger";
import { appDuplexConnection } from "../api-client";
import type { WebAppDuplex } from "../external-client";
import type { RealtimeSource, RealtimeSubscriber } from "./source";

export type { RealtimeActivation, RealtimeSource, RealtimeStatus, RealtimeSubscriber } from "./source";
interface Subscription extends RealtimeSubscriber {
  generation: number;
  active: boolean;
  retired: boolean;
  acknowledgement?: ReturnType<typeof setTimeout>;
}
const log = createLogger("webapp:realtime");
const DEADLINE_MS = 5_000;
const HEARTBEAT_MS = 15_000;
const MAX_FRAME_BYTES = 2 * 1024 * 1024;

/** A runtime owns one transport and all of its subscriptions, heartbeat and retries. */
export class RealtimeRuntime implements RealtimeSource {
  private subscriptions = new Map<string, Subscription>();
  private socket?: WebAppDuplex;
  private socketOpen = false;
  private unsubscribeSocket?: () => void;
  private retry?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setTimeout>;
  private deadline?: ReturnType<typeof setTimeout>;
  private retries = 0;
  private stopped = false;
  private listening = false;
  private blocked = false;
  private idleCloseScheduled = false;
  private connectionRequest?: AbortController;

  constructor(private readonly url: string) {}

  subscribe<TEvent>(subscriber: RealtimeSubscriber<TEvent>): () => void {
    if (this.stopped) throw new Error("Realtime runtime has been disposed");
    const id = crypto.randomUUID();
    const parsed = realtimeClientMessageSchema.parse({
      type: "subscribe", subscriptionId: id, generation: 1, interest: subscriber.interest,
    });
    if (parsed.type !== "subscribe") throw new Error("Invalid subscription");
    const subscription: Subscription = { ...subscriber, interest: parsed.interest, onEvent: subscriber.onEvent as (event: unknown) => void, generation: 0, active: false, retired: false };
    this.subscriptions.set(id, subscription);
    this.blocked = false;
    this.invoke(subscription, () => subscription.onStatus?.("connecting"));
    this.listen();
    if (this.socketOpen) this.activate(id, subscription);
    else if (!this.socket && !this.connectionRequest && this.retry === undefined) void this.connect();
    return () => {
      if (!this.subscriptions.delete(id)) return;
      clearTimeout(subscription.acknowledgement);
      subscription.active = false;
      subscription.retired = true;
      if (this.socketOpen) {
        this.send({ type: "unsubscribe", subscriptionId: id, generation: ++subscription.generation });
      }
      if (!this.subscriptions.size && !this.idleCloseScheduled) {
        this.idleCloseScheduled = true;
        queueMicrotask(() => {
          this.idleCloseScheduled = false;
          if (!this.subscriptions.size) this.stopTransport();
        });
      }
    };
  }

  private report(subscription: Subscription, value: unknown): void {
    if (subscription.retired) return;
    const error = value instanceof Error ? value : new Error(String(value));
    try {
      if (subscription.onError) subscription.onError(error);
      else log.error("Realtime consumer failed", { error: error.message });
    } catch (reportError) {
      log.error("Realtime error handler failed", { error: String(reportError), cause: error.message });
    }
  }

  private invoke(subscription: Subscription, callback: () => void | Promise<void>): void {
    const generation = subscription.generation;
    try {
      const result = callback();
      if (result) void result.catch(error => {
        if (generation === subscription.generation) this.report(subscription, error);
      });
    } catch (error) {
      this.report(subscription, error);
    }
  }

  private send(frame: RealtimeClientMessage): void {
    const socket = this.socket;
    if (!socket || !this.socketOpen) return;
    try {
      const payload = JSON.stringify(frame);
      const bytes = new TextEncoder().encode(payload).byteLength;
      if (bytes > MAX_FRAME_BYTES) {
        this.fail(new Error("Realtime outbound frame exceeds the size limit"), false);
        return;
      }
      if (socket.bufferedAmount + bytes > MAX_FRAME_BYTES) {
        throw new Error("Realtime outbound buffer exceeded");
      }
      void socket.send(payload).catch(error => { if (this.socket === socket) this.fail(error); });
    } catch (error) {
      this.fail(error);
    }
  }

  private activate(id: string, subscription: Subscription): void {
    subscription.active = false;
    const generation = ++subscription.generation;
    subscription.acknowledgement = setTimeout(() => this.fail(new Error("Realtime subscription acknowledgement timed out")), DEADLINE_MS);
    this.send({ type: "subscribe", subscriptionId: id, generation, interest: subscription.interest });
  }

  private async connect(): Promise<void> {
    if (this.stopped || !this.subscriptions.size || this.connectionRequest) return;
    const request = new AbortController();
    this.connectionRequest = request;
    for (const subscription of this.subscriptions.values()) {
      this.invoke(subscription, () => subscription.onStatus?.("connecting"));
    }
    let socket: WebAppDuplex;
    this.deadline = setTimeout(() => this.fail(new Error("Realtime connection timed out")), DEADLINE_MS);
    try {
      socket = await appDuplexConnection(this.url, { signal: request.signal });
    } catch (error) {
      if (!request.signal.aborted) this.fail(error);
      return;
    } finally {
      if (this.connectionRequest === request) this.connectionRequest = undefined;
    }
    if (this.stopped || !this.subscriptions.size || request.signal.aborted) {
      await socket.close();
      return;
    }
    this.socket = socket;
    const opened = () => {
      if (this.socket !== socket) return;
      this.socketOpen = true;
      clearTimeout(this.deadline);
      this.deadline = undefined;
      this.retries = 0;
      this.ping();
      for (const [id, subscription] of this.subscriptions) {
        if (this.socket !== socket) break;
        this.activate(id, subscription);
      }
    };
    const onMessage = (data: string | ArrayBuffer) => {
      if (this.socket !== socket) return;
      try {
        if (typeof data !== "string" || new TextEncoder().encode(data).byteLength > MAX_FRAME_BYTES) {
          throw new Error("Invalid or oversized realtime frame");
        }
        const frame = realtimeServerMessageSchema.parse(JSON.parse(data));
        if (frame.type === "pong") {
          clearTimeout(this.deadline);
          this.deadline = undefined;
          clearTimeout(this.heartbeat);
          this.heartbeat = setTimeout(() => this.ping(), HEARTBEAT_MS);
        } else if (frame.type === "error") {
          this.fail(new Error(`${frame.code}: ${frame.message}`), frame.code === "backpressure");
        } else if (frame.type === "subscribed") {
          const subscription = this.subscriptions.get(frame.subscriptionId);
          if (!subscription || subscription.generation !== frame.generation || subscription.active) return;
          clearTimeout(subscription.acknowledgement);
          subscription.acknowledgement = undefined;
          subscription.active = true;
          this.invoke(subscription, () => subscription.onStatus?.("open"));
          this.invoke(subscription, () => subscription.onSubscribed?.({ generation: frame.generation }));
        } else if (frame.type === "event") {
          const delivered = new Set<string>();
          for (const match of frame.subscriptions) {
            const subscription = this.subscriptions.get(match.subscriptionId);
            if (!subscription?.active || subscription.generation !== match.generation || delivered.has(match.subscriptionId)) continue;
            delivered.add(match.subscriptionId);
            this.invoke(subscription, () => subscription.onEvent(frame.event));
          }
        }
      } catch (error) {
        this.fail(error, false);
      }
    };
    this.unsubscribeSocket = socket.subscribe({
      onMessage,
      onClose: event => { if (this.socket === socket) this.fail(new Error("Realtime connection closed"), event.code !== 1008); },
      onError: error => { if (this.socket === socket) this.fail(error); },
    });
    void socket.ready.then(opened, error => { if (this.socket === socket) this.fail(error); });
  }

  private ping(): void {
    this.deadline = setTimeout(() => this.fail(new Error("Realtime heartbeat timed out")), DEADLINE_MS);
    this.send({ type: "ping" });
  }

  private retire(): void {
    this.connectionRequest?.abort();
    this.connectionRequest = undefined;
    clearTimeout(this.heartbeat);
    clearTimeout(this.deadline);
    this.heartbeat = undefined;
    this.deadline = undefined;
    const socket = this.socket;
    this.socket = undefined;
    this.socketOpen = false;
    this.unsubscribeSocket?.();
    this.unsubscribeSocket = undefined;
    if (socket) {
      void socket.close().catch(error => log.error("Realtime transport cleanup failed", { error: String(error) }));
    }
    for (const subscription of this.subscriptions.values()) {
      clearTimeout(subscription.acknowledgement);
      subscription.acknowledgement = undefined;
      subscription.active = false;
      this.invoke(subscription, () => subscription.onStatus?.("closed"));
    }
  }

  private fail(error: unknown, retry = true): void {
    if (retry) log.warn("Realtime connection interrupted; reconnecting", { error: String(error) });
    else for (const subscription of this.subscriptions.values()) this.report(subscription, error);
    this.retire();
    this.blocked = !retry;
    if (this.blocked) {
      clearTimeout(this.retry);
      this.retry = undefined;
      return;
    }
    if (this.stopped || !this.subscriptions.size || this.retry !== undefined) return;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      void this.connect();
    }, Math.min(250 * 2 ** this.retries++, 10_000));
  }

  recoverFromNetworkFailure(error: Error): void {
    if (this.socketOpen) this.fail(error);
  }

  private reconnect = (): void => {
    if (!this.subscriptions.size || this.stopped || this.blocked) return;
    clearTimeout(this.retry);
    this.retry = undefined;
    this.retire();
    void this.connect();
  };
  private pageShow = (event: PageTransitionEvent): void => { if (event.persisted) this.reconnect(); };
  private visibilityChange = (): void => {
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    if (!this.subscriptions.size || this.stopped || this.blocked) return;
    if (this.socketOpen) {
      if (this.deadline === undefined) {
        clearTimeout(this.heartbeat);
        this.heartbeat = undefined;
        this.ping();
      }
      return;
    }
    if (this.retry !== undefined) {
      clearTimeout(this.retry);
      this.retry = undefined;
      void this.connect();
    }
  };

  private listen(): void {
    if (this.listening || typeof window === "undefined") return;
    this.listening = true;
    window.addEventListener("online", this.reconnect);
    window.addEventListener("pageshow", this.pageShow);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.visibilityChange);
  }

  private stopTransport(): void {
    clearTimeout(this.retry);
    this.retry = undefined;
    this.retire();
    if (this.listening) {
      window.removeEventListener("online", this.reconnect);
      window.removeEventListener("pageshow", this.pageShow);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.visibilityChange);
      this.listening = false;
    }
  }

  dispose(): void {
    this.stopped = true;
    this.stopTransport();
    for (const subscription of this.subscriptions.values()) subscription.retired = true;
    this.subscriptions.clear();
  }
}

export function createRealtimeRuntime(options: { url: string }): RealtimeRuntime {
  return new RealtimeRuntime(options.url);
}
