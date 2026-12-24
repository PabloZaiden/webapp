import { useLayoutEffect, useRef } from "react";
import { MOTION_NORMAL_MS } from "./motion";

const screenFade = { duration: MOTION_NORMAL_MS, easing: "ease-in-out" };

export function canFadeScreen(): boolean {
  return !document.hidden && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Keep local controls mounted, fading only when the screen changes. */
export function useScreenFade<T extends HTMLElement = HTMLDivElement>(screen: string | boolean | null) {
  const ref = useRef<T>(null);
  const previous = useRef(screen);
  useLayoutEffect(() => {
    const changed = previous.current !== null && previous.current !== screen;
    previous.current = screen;
    if (!changed || screen === null || !ref.current || !canFadeScreen()) return;
    const animation = ref.current.animate({ opacity: [0, 1] }, screenFade);
    return () => animation.cancel();
  }, [screen]);
  return ref;
}

export function routeLoadingRef(node: HTMLDivElement | null) {
  const view = node?.closest<HTMLElement>(".wapp-route-view");
  if (!node || !view) return;
  return () => {
    if (!canFadeScreen()) return;
    // Capture just the status before React removes its layout ancestors.
    const rect = node.getBoundingClientRect();
    const bounds = view.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    queueMicrotask(() => {
      // A navigation or another loading stage is not a completed load.
      if (!view.isConnected || view.querySelector("[data-wapp-route-pending]")) return;
      const page = view.querySelector<HTMLElement>(":scope > .wapp-page");
      if (!page) return;
      // A fast response can join the original fade before loading is visible.
      if (Number(getComputedStyle(view).opacity) < 0.1) return;
      const outgoing = node.cloneNode(true);
      if (!(outgoing instanceof HTMLElement)) return;
      outgoing.inert = true;
      outgoing.removeAttribute("data-wapp-route-pending");
      Object.assign(outgoing.style, {
        position: "absolute", top: `${rect.top - bounds.top}px`, left: `${rect.left - bounds.left}px`,
        width: `${rect.width}px`, height: `${rect.height}px`, pointerEvents: "none",
      });
      view.append(outgoing);
      const exit = outgoing.animate({ opacity: [1, 0] }, screenFade);
      exit.onfinish = exit.oncancel = () => outgoing.remove();
      page.animate({ opacity: [0, 1] }, screenFade);
    });
  };
}
