import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Roda fora do isolamento por arquivo e pode rodar mais de uma vez;
// applyD1Migrations só aplica o que ainda não foi aplicado.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
