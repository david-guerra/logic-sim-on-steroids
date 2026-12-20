import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// Two single-file pages: the MCP viewer (the default) and the browser editor. Only the editor uses React and Tailwind.
export default defineConfig(({ mode }) => {
  const prototype = mode === "prototype";
  const editor = mode === "editor" || prototype;
  return {
    root: fileURLToPath(new URL(".", import.meta.url)),
    // Use the existing benchmark circuit without committing a generated copy.
    define: prototype ? {
      __DENSE_SHEET__: execFileSync(process.execPath, ["examples/dense-sheet/generate.mjs"], { encoding: "utf8" }),
    } : {},
    plugins: editor ? [react(), tailwindcss(), viteSingleFile()] : [viteSingleFile()],
    resolve: { alias: { "@": fileURLToPath(new URL("src/editor", import.meta.url)) } },
    assetsInclude: ["**/*.wasm"],
    build: {
      outDir: fileURLToPath(new URL("../dist", import.meta.url)),
      emptyOutDir: false,
      rollupOptions: editor ? { input: fileURLToPath(new URL(prototype ? "workspace-prototype.html" : "editor.html", import.meta.url)) } : undefined,
    },
  };
});
