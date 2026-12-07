export type Signal = 0 | 1 | "X";
export type Signals = Record<string, Signal>;
export type Kind = "INPUT" | "OUTPUT" | "AND" | "OR" | "NOT" | "XOR" | "NAND" | "NOR" | "DFF" | "CLOCK";

export interface Component {
  id: string;
  type: Kind;
  initial?: Signal;
}

export interface Wire {
  from: { component: string; pin: "out" | "q" };
  to: { component: string; pin: "a" | "b" | "in" | "d" | "clk" };
}

export interface Circuit {
  components: Component[];
  wires: Wire[];
}

export interface CircuitPinRef {
  component: string;
  pin: string;
}

export interface AuthoringWire {
  from: CircuitPinRef;
  to: CircuitPinRef;
}

export interface SubcircuitPlacement {
  id: string;
  type: "SUBCIRCUIT";
  circuitId: string;
}

export type AuthoringComponent = Component | SubcircuitPlacement;

export interface AuthoringCircuit {
  components: AuthoringComponent[];
  wires: AuthoringWire[];
}

export interface ResolvedCircuit {
  root: AuthoringCircuit;
  rootId?: string;
  definitions: Record<string, AuthoringCircuit>;
}

export interface Snapshot {
  outputs: Signals;
  pin_signals?: Signals;
  signals: Signals;
}
