import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig(({ mode }) => ({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [viteSingleFile()],
  assetsInclude: ["**/*.wasm"],
  build: {
    outDir: fileURLToPath(new URL("../dist", import.meta.url)),
    emptyOutDir: false,
    rollupOptions: mode === "editor" ? {
      input: fileURLToPath(new URL("editor.html", import.meta.url)),
    } : undefined,
  },
}));
