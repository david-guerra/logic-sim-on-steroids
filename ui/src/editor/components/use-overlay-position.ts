import { useLayoutEffect, type RefObject } from "react";
import type { Size } from "../model/layout";

/** Where an overlay's top-left corner goes, given its rendered size. */
export type OverlayPlacement = (size: Size) => { left: number; top: number };

/**
 * Positions an overlay at canvas coordinates after each render, kept inside the canvas. Canvas units match CSS
 * pixels, so the overlay shares the canvas's coordinate space.
 */
export function useOverlayPosition(ref: RefObject<HTMLElement | null>, place: OverlayPlacement | undefined, canvas: Size) {
  useLayoutEffect(() => {
    const overlay = ref.current;
    if (!overlay || !place) return;
    const size = { width: overlay.offsetWidth, height: overlay.offsetHeight };
    const { left, top } = place(size);
    overlay.style.left = `${Math.max(4, Math.min(left, canvas.width - size.width - 4))}px`;
    overlay.style.top = `${Math.max(4, Math.min(top, canvas.height - size.height - 4))}px`;
  });
}
