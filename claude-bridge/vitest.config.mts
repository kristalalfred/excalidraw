import { fileURLToPath } from "url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  test: { globals: true, environment: "node" },
});
