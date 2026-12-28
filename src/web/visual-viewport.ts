/**
 * Tracks visual viewport changes such as the mobile on-screen keyboard.
 */

import { useCallback, useEffect, useRef, useState } from "react";

export interface VisualViewportState {
  /** Visual viewport height in CSS pixels. */
  height: number;
  /** Offset from the layout viewport top. */
  offsetTop: number;
}

const VIEWPORT_REDUCTION_TOLERANCE_PX = 1;

/**
 * Returns the CSS layout viewport height in CSS pixels.
 *
 * On iOS WebKit (Safari and WKWebView), `window.innerHeight` shrinks by the
 * document scroll offset while the browser scrolls a focused input above the
 * on-screen keyboard, transiently matching `visualViewport.height` even though
 * `100dvh` and `document.documentElement.clientHeight` keep the full layout
 * height. Taking the maximum avoids that false negative while preserving
 * `window.innerHeight` in environments where `clientHeight` is 0.
 */
export function getLayoutViewportHeight(
  win: Pick<Window, "innerHeight"> | undefined = typeof window === "undefined" ? undefined : window,
  doc: { documentElement?: Pick<HTMLElement, "clientHeight"> | null } | undefined = typeof document === "undefined" ? undefined : document,
): number {
  if (!win) {
    return 0;
  }
  const documentHeight = doc?.documentElement?.clientHeight ?? 0;
  return Math.max(win.innerHeight, documentHeight);
}

export function isVisualViewportReduced(
  viewport: VisualViewportState | null,
  layoutViewportHeight: number,
  scale = 1,
): boolean {
  return viewport !== null
    && viewport.height * scale + VIEWPORT_REDUCTION_TOLERANCE_PX < layoutViewportHeight;
}

export function observeVisualViewport(viewport: VisualViewport | null, listener: () => void): () => void {
  viewport?.addEventListener("resize", listener);
  viewport?.addEventListener("scroll", listener);
  return () => {
    viewport?.removeEventListener("resize", listener);
    viewport?.removeEventListener("scroll", listener);
  };
}

export function useVisualViewport(enabled: boolean): VisualViewportState | null {
  const [state, setState] = useState<VisualViewportState | null>(() => {
    if (!enabled || typeof window === "undefined" || !window.visualViewport) {
      return null;
    }
    return {
      height: window.visualViewport.height,
      offsetTop: window.visualViewport.offsetTop,
    };
  });

  const rafRef = useRef<number | null>(null);

  const sync = useCallback(() => {
    if (rafRef.current !== null) {
      return;
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const viewport = window.visualViewport;
      if (!viewport) {
        return;
      }
      setState((previous) => {
        if (
          previous
          && previous.height === viewport.height
          && previous.offsetTop === viewport.offsetTop
        ) {
          return previous;
        }
        return {
          height: viewport.height,
          offsetTop: viewport.offsetTop,
        };
      });
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      setState(null);
      return;
    }

    const viewport = window.visualViewport;
    if (!enabled || !viewport) {
      setState(null);
      return;
    }

    setState({
      height: viewport.height,
      offsetTop: viewport.offsetTop,
    });

    const stop = observeVisualViewport(viewport, sync);

    return () => {
      stop();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [enabled, sync]);

  return state;
}
