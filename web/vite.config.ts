import { defineConfig } from "vite";
export default defineConfig({
  plugins: [
    {
      name: "self-host-design-fonts",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/docs/design/tokens.css"))
          return code.replace(
            /@import url\([^;]+?display=swap"\);|@import url\("[^"\n]+"\);/g,
            "",
          );
      },
    },
  ],
});
