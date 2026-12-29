import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { fileURLToPath } from "url";

// https://vite.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: [
      { find: "@", replacement: "/src" },
      // Every `import { Select } from "antd"` gets the Select that lists the options the user picks most on top
      // (customers, items, brokers ...). Everything else is antd as it is. See src/utils/antdFrequentSelect.js
      { find: /^antd$/, replacement: fileURLToPath(new URL("./src/utils/antdFrequentSelect.js", import.meta.url)) },
    ],
  },
});
