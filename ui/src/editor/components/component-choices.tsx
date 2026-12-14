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
  { kind: "LOW", type: "LOW", label: "Fixed zero", icon: <><circle cx="7" cy="7" r="5" /><path d="M12 7H19" /></> },
] as const;
