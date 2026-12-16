import { existsSync } from "node:fs";
import { z } from "zod";
import { paths } from "../shared/paths.js";

const snowflake = z.string().regex(/^\d{17,20}$/, "precisa ser um ID do Discord (snowflake)");

const EnvSchema = z.object({
  DISCORD_BOT_TOKEN: z.string().min(1, "obrigatório"),
  DISCORD_BOT_PREFIX: z.string().trim().min(1).default("!"),
  DISCORD_CLIENT_ID: snowflake,
  DISCORD_GUILD_ID: z.preprocess((value) => (value === "" ? undefined : value), snowflake.optional()),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  DATABASE_URL: z.string().default("file:storage/slidedex.db"),
  BOT_OWNER_IDS: z.string().default(""),
  SITE_URL: z.string().url().default("https://slidedex.squareweb.app"),
  SITE_SYNC_TOKEN: z.preprocess((value) => (value === "" ? undefined : value), z.string().min(16).optional()),
  // limite de RAM do plano (MEMORY do squarecloud.app): o bot avisa os donos perto de 80%
  MEMORY_LIMIT_MB: z.coerce.number().int().positive().default(1024),
  // canal do Discord que recebe os logs do bot (o logdex); vazio desliga
  LOG_CHANNEL_ID: z.preprocess((value) => (value === "" ? undefined : value), snowflake.optional()).default("1346988489400651858"),
});

export interface AppConfig {
  discord: {
    token: string;
    clientId: string;
    guildId: string | undefined;
    prefix: string;
  };
  logLevel: z.infer<typeof EnvSchema>["LOG_LEVEL"];
  databaseUrl: string;
  ownerIds: string[];
  site: { url: string; syncToken: string | undefined };
  memoryLimitMb: number;
  logChannelId: string | undefined;
}

export function loadConfig(): AppConfig {
  for (const file of [".env.local", ".env"]) {
    const filePath = paths.resolve(file);
    if (existsSync(filePath)) process.loadEnvFile(filePath);
  }

  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n");
    throw new Error(`Variáveis de ambiente inválidas (.env.local):\n${issues}`);
  }

  const env = parsed.data;
  return {
    discord: {
      token: env.DISCORD_BOT_TOKEN,
      clientId: env.DISCORD_CLIENT_ID,
      guildId: env.DISCORD_GUILD_ID,
      prefix: env.DISCORD_BOT_PREFIX,
    },
    logLevel: env.LOG_LEVEL,
    databaseUrl: env.DATABASE_URL,
    ownerIds: env.BOT_OWNER_IDS.split(",").map((id) => id.trim()).filter(Boolean),
    site: { url: env.SITE_URL, syncToken: env.SITE_SYNC_TOKEN },
    memoryLimitMb: env.MEMORY_LIMIT_MB,
    logChannelId: env.LOG_CHANNEL_ID,
  };
}
