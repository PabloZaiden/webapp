import type { ComponentPropsWithRef } from "react";

/** Pointer presses keep the current editor focused; keyboard focus and activation remain native. */
export function FocusPreservingButton({
  onMouseDown,
  onPointerDown,
  ...props
}: ComponentPropsWithRef<"button">) {
  return <button
    type="button"
    {...props}
    onMouseDown={event => {
      onMouseDown?.(event);
      if (!event.defaultPrevented) event.preventDefault();
    }}
    onPointerDown={event => {
      onPointerDown?.(event);
      if (!event.defaultPrevented && event.pointerType !== "mouse") event.preventDefault();
    }}
  />;
}
