import { defineConfig } from "drizzle-kit";

// PostgreSQL (a Square Cloud em produção; o PGlite nos testes). As migrações antigas do SQLite ficam em drizzle/*.sql só
// como histórico (e para o tools/db/copy.ts conferir que a cópia de origem está em dia).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle/pg",
});
