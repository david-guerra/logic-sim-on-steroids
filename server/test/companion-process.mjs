import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../../dist/stdio.mjs", import.meta.url));

export async function startCompanion(t, workspace) {
  const child = spawn(process.execPath, [entry, "companion", workspace], { stdio: ["ignore", "pipe", "pipe"] });
  const closed = once(child, "close");
  t.after(async () => { child.kill(); await closed; });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  const lines = createInterface({ input: child.stdout });
  for await (const line of lines) {
    if (line.startsWith("Pairing code: ")) return line.slice("Pairing code: ".length);
  }
  assert.fail(`the companion did not provide a pairing code: ${stderr}`);
}
