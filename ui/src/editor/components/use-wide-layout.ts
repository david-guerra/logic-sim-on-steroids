import { useSyncExternalStore } from "react";

/** Wide enough to keep the component library open beside the canvas. Matches Tailwind's `lg` breakpoint. */
const wideLayout = "(min-width: 64rem)";

function subscribe(onChange: () => void) {
  const query = matchMedia(wideLayout);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Whether the library sits beside the canvas. Narrower windows open it as a sheet from Add. */
export function useWideLayout() {
  return useSyncExternalStore(subscribe, () => matchMedia(wideLayout).matches);
}
