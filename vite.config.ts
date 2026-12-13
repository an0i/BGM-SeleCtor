import { execSync } from "node:child_process";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

function getAppVersion(): string {
  try {
    return execSync("git describe --tags --always", { encoding: "utf8" }).trim();
  } catch {
    return "dev";
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), react(), babel({ presets: [reactCompilerPreset()] })],
  define: {
    __APP_VERSION__: JSON.stringify(getAppVersion()),
  },
  server: {
    allowedHosts: true,
  },
});
