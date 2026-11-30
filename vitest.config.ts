import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));

  return {
    test: {
      projects: [
        {
          plugins: [
            cloudflareTest({
              wrangler: { configPath: "./wrangler.toml" },
              // Valores fixos de teste: não dependem da configuração de produção do wrangler.toml.
              miniflare: { bindings: { TEST_MIGRATIONS: migrations, BOT_MODE: "off", BUSINESS_PHONE: "" } },
            }),
          ],
          test: {
            name: "unit",
            include: ["test/**/*.test.ts"],
            exclude: ["test/e2e/**"],
            setupFiles: ["./test/apply-migrations.ts"],
          },
        },
        {
          plugins: [
            cloudflareTest({
              wrangler: { configPath: "./wrangler.toml" },
              miniflare: {
                bindings: {
                  TEST_MIGRATIONS: migrations,
                  BOT_MODE: "live",
                  ALLOWED_NUMBERS: "",
                  BUSINESS_PHONE: "+5527900000000",
                  PROFESSOR_NUMBERS: "+5527933330001",
                  YCLOUD_WEBHOOK_SECRET: "whsec_e2e",
                  YCLOUD_API_KEY: "ycloud-e2e",
                  ANTHROPIC_API_KEY: "sk-ant-e2e",
                },
              },
            }),
          ],
          test: {
            name: "e2e",
            include: ["test/e2e/**/*.test.ts"],
            setupFiles: ["./test/apply-migrations.ts", "./test/e2e/network-setup.ts"],
          },
        },
      ],
    },
  };
});
