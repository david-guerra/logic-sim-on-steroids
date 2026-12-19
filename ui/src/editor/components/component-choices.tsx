import type { ReactNode } from "react";
import type { Kind } from "../../../../engine/types";

export const groups = ["Ports", "Logic gates", "Sequential"] as const;

export interface ComponentChoice {
  group: typeof groups[number];
  kind: Kind;
  label: string;
  key: string;
  icon: ReactNode;
}

// Keep quick-picker order independent of the library's group order.
export const choices: ComponentChoice[] = [
  {
    group: "Ports", kind: "INPUT", label: "Input", key: "I",
    icon: <><rect x="1.5" y="2" width="12" height="10" rx="2" /><path d="M13.5 7H19" /></>,
  },
  {
    group: "Logic gates", kind: "XOR", label: "XOR", key: "X",
    icon: <><path d="M4 1.5Q11 1 16 7Q11 13 4 12.5Q8 7 4 1.5Z" /><path d="M1.5 1.5Q5.5 7 1.5 12.5" /></>,
  },
  { group: "Logic gates", kind: "AND", label: "AND", key: "A", icon: <path d="M3 1.5H10A5.5 5.5 0 0 1 10 12.5H3Z" /> },
  {
    group: "Ports", kind: "OUTPUT", label: "Output", key: "O",
    icon: <><path d="M1 7H6.5" /><rect x="6.5" y="2" width="12" height="10" rx="2" /></>,
  },
  { group: "Sequential", kind: "CLOCK", label: "Clock", key: "C", icon: <path d="M1 10H5V4H10V10H15V4H19" /> },
  {
    group: "Sequential", kind: "DFF", label: "D flip-flop", key: "D",
    icon: <><rect x="4" y="1.5" width="12" height="11" rx="1" /><path d="M1 4.5H4M1 9.5H4L7 9.5L4 7.5M16 7H19" /></>,
  },
  { group: "Logic gates", kind: "NOT", label: "NOT", key: "N", icon: <><path d="M3 1.5L14 7L3 12.5Z" /><circle cx="16" cy="7" r="2" /></> },
  { group: "Logic gates", kind: "OR", label: "OR", key: "R", icon: <path d="M3 1.5Q12 1 17 7Q12 13 3 12.5Q7 7 3 1.5Z" /> },
  {
    group: "Logic gates", kind: "NAND", label: "NAND", key: "B",
    icon: <><path d="M2 1.5H9A5.5 5.5 0 0 1 9 12.5H2Z" /><circle cx="16.5" cy="7" r="2" /></>,
  },
  {
    group: "Logic gates", kind: "NOR", label: "NOR", key: "V",
    icon: <><path d="M2 1.5Q10 1 15 7Q10 13 2 12.5Q6 7 2 1.5Z" /><circle cx="17" cy="7" r="2" /></>,
  },
];

export const busChoices = [
  { kind: "BUS_INPUT", type: "INPUT", label: "Multi-bit input",
    icon: <><rect x="1.5" y="2" width="12" height="10" rx="2" /><path d="M13.5 6H19M13.5 8H19" /></> },
  { kind: "BUS_OUTPUT", type: "OUTPUT", label: "Multi-bit output",
    icon: <><rect x="6.5" y="2" width="12" height="10" rx="2" /><path d="M1 6H6.5M1 8H6.5" /></> },
  { kind: "SPLIT", type: "SPLIT", label: "Split bus", icon: <path d="M1 6H9M1 8H9M9 2V12M9 2H19M9 7H19M9 12H19" /> },
  { kind: "JOIN", type: "JOIN", label: "Join bus", icon: <path d="M19 6H11M19 8H11M11 2V12M11 2H1M11 7H1M11 12H1" /> },
  { kind: "LOW", type: "LOW", label: "Zero", icon: <><circle cx="7" cy="7" r="5" /><path d="M12 7H19" /></> },
] as const;

/** A part someone can place from the dock or the library. INPUT and OUTPUT take their width while being placed. */
export type PartKind = "INPUT" | "OUTPUT" | "AND" | "OR" | "XOR" | "NOT" | "NAND" | "NOR" | "SPLIT" | "JOIN" | "LOW"
  | "CLOCK" | "DFF";

export interface Part {
  kind: PartKind;
  label: string;
  /** Other words people search for, such as "bus" for an input or output. */
  aliases: string;
  /** What the part does, for parts whose symbol does not say. */
  hint?: string;
  /** A 24-unit stroke drawing of the symbol. */
  icon: string;
}

const part = (kind: PartKind, label: string, icon: string, aliases = "", hint?: string): Part =>
  ({ kind, label, icon, aliases, hint });

/**
 * One inventory for the dock and the library. Each part appears once. Buses are inputs and outputs with a width, so
 * there is no separate bus input or output.
 */
export const inventory: { id: string; name: string; parts: Part[] }[] = [
  { id: "ports", name: "Inputs & outputs", parts: [
    part("INPUT", "Input", "M3 5h13v14H3z M16 12h6 M8 12h3", "bus multibit multi-bit source pin switch"),
    part("OUTPUT", "Output", "M2 12h5 M14.5 5a7 7 0 1 0 .01 14 7 7 0 1 0-.01-14", "bus multibit multi-bit pin result"),
  ] },
  { id: "gates", name: "Logic gates", parts: [
    part("AND", "AND", "M5 5h7a7 7 0 0 1 0 14H5z M1 9h4M1 15h4M19 12h4"),
    part("OR", "OR", "M4 5Q15 4 20 12Q15 20 4 19Q9 12 4 5ZM1 9h5M1 15h5M20 12h3"),
    part("XOR", "XOR", "M6 5Q16 4 21 12Q16 20 6 19Q11 12 6 5ZM2 5Q7 12 2 19M21 12h2", "exclusive"),
    part("NOT", "NOT", "M5 5 17 12 5 19Z M1 12h4m12 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M21 12h2", "inverter"),
    part("NAND", "NAND", "M4 5h6a7 7 0 0 1 0 14H4z M1 9h3M1 15h3M17 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M21 12h2"),
    part("NOR", "NOR", "M3 5Q13 4 17 12Q13 20 3 19Q8 12 3 5ZM1 9h4M1 15h4M17 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M21 12h2"),
  ] },
  { id: "wiring", name: "Wiring", parts: [
    part("SPLIT", "Split bus", "M1 11h7M1 13h7M8 5v14M8 9l5-5h9M8 12h14M8 15l5 5h9", "splitter bits",
      "Expose each bit on its own wire."),
    part("JOIN", "Join bus", "M23 11h-7M23 13h-7M16 5v14M16 9l-5-5H2M16 12H2M16 15l-5 5H2", "joiner combine bits",
      "Combine individual bits into a bus."),
    part("LOW", "Zero", "M17 12h5M9 4a8 8 0 1 0 .01 16A8 8 0 0 0 9 4M9 8a2 2 0 0 0-2 2v4a2 2 0 0 0 4 0v-4a2 2 0 0 0-2-2",
      "constant low 0 false fixed zero ground", "Always outputs 0."),
  ] },
  { id: "memory", name: "Clock & memory", parts: [
    part("CLOCK", "Clock", "M1 17h4V6h7v11h7V6h4", "", "Toggles on each clock step."),
    part("DFF", "D flip-flop", "M5 3h14v18H5zM1 8h4M1 16h4m0-3 4 3-4 3M19 8h4", "flipflop dff register memory",
      "Stores D when the clock rises from 0 to 1."),
  ] },
];

export const parts = inventory.flatMap(({ parts }) => parts);

/** The dock's two menus, which open their parts above the dock. */
export const dockMenus = {
  gates: { label: "Gates", name: "Logic gates", parts: inventory[1].parts, icon: inventory[1].parts[0].icon },
  wiring: { label: "Wiring", name: "Wiring", parts: inventory[2].parts,
    icon: "M2 12h20M9 12l6-7h7M9 12l6 7h7M2 10h6M2 14h6" },
} as const;
export type DockMenu = keyof typeof dockMenus;

/** Whether a part matches a search: a word of its name, group, or aliases starts with the query. */
export function partMatches(part: Part, group: string, query: string) {
  const normalize = (text: string) => text.toLowerCase().replace(/[- ]/g, "");
  const wanted = normalize(query.trim());
  if (!wanted) return true;
  return [part.label, part.kind, group, part.aliases].some(text =>
    [text, ...text.split(/[ -]+/)].some(word => normalize(word).startsWith(wanted)));
}

export function PartIcon({ part, size = 20 }: { part: Pick<Part, "icon">; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={part.icon} />
    </svg>
  );
}
