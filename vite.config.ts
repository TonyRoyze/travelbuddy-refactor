import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { fileURLToPath, URL } from "node:url";

function supabasePreconnect(supabaseUrl?: string): Plugin {
  let origin: string | null = null;
  if (supabaseUrl) {
    try {
      const parsed = new URL(supabaseUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        origin = parsed.origin;
      }
    } catch {
      origin = null;
    }
  }
  return {
    name: "supabase-preconnect",
    transformIndexHtml(html) {
      if (!origin) return html;
      return html.replace(
        "</head>",
        `    <link rel="preconnect" href="${origin}" crossorigin />\n  </head>`,
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const supabaseUrl = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL;
  return {
    plugins: [
      tanstackRouter({ target: "react", autoCodeSplitting: true }),
      react(),
      tailwindcss(),
      supabasePreconnect(supabaseUrl),
    ],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: {
      host: process.env.TRAVELBUDDY_DEV_HOST || "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: {
        "/profile-media": "http://127.0.0.1:5174",
        "/payments-api": "http://127.0.0.1:5175",
        "/verification-api": "http://127.0.0.1:5176",
      },
    },
    build: {
      outDir: "dist",
      target: "es2022",
      cssCodeSplit: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: "react-vendor",
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 40,
              },
              {
                name: "tanstack-vendor",
                test: /node_modules[\\/]@tanstack[\\/]/,
                priority: 30,
              },
              {
                name: "supabase-vendor",
                test: /node_modules[\\/]@supabase[\\/]/,
                priority: 30,
              },
              {
                name: "ui-vendor",
                test: /node_modules[\\/](lucide-react|tailwind-merge|cn|clsx|class-variance-authority)[\\/]/,
                priority: 20,
              },
            ],
          },
        },
      },
    },
  };
});
