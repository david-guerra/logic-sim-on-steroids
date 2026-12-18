const paths = {
  library: "M3 4h18v16H3zM10 4v16",
  more: "M5 12h.2M12 12h.2M19 12h.2",
  pulse: "M2 12h5V5h9v14h6",
  undo: "M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v3",
  redo: "m15 4 6 6-6 6m6-6H10a6 6 0 0 0-6 6v3",
  select: "M5 3l15 10-7 1-4 7z",
  hand: "M6 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-12 5l-4-6a1.6 1.6 0 0 1 2-2l2 2z",
  minus: "M4 12h16",
  fit: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  add: "M12 4v16M4 12h16",
  reset: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  play: "M7 5v14l11-7z",
  pause: "M7 5h3v14H7zM14 5h3v14h-3z",
  step: "M5 5v14l9-7zM18 5v14",
  refresh: "M4 10a8 8 0 0 1 14-4l2 3m0-6v6h-6M20 14a8 8 0 0 1-14 4l-2-3m0 6v-6h6",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2l-2 2v1m0 3v.2",
  close: "M6 6l12 12M18 6 6 18",
};

export function WorkspaceIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
