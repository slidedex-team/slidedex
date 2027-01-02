import { existsSync } from "node:fs";
import { z } from "zod";
import { readPem, type DatabaseTls } from "../db/client.js";
import { paths } from "../shared/paths.js";

/** Quem manda no bot (o .adm e o painel do site): o Ueslei e o Erick. BOT_OWNER_IDS troca a lista inteira. */
const OWNERS = "764259870563631114,532970259422904340";

const snowflake = z.string().regex(/^\d{17,20}$/, "precisa ser um ID do Discord (snowflake)");

const EnvSchema = z.object({
  DISCORD_BOT_TOKEN: z.string().min(1, "obrigatório"),
  DISCORD_BOT_PREFIX: z.string().trim().min(1).default("!"),
  DISCORD_CLIENT_ID: snowflake,
  DISCORD_GUILD_ID: z.preprocess((value) => (value === "" ? undefined : value), snowflake.optional()),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  BOT_OWNER_IDS: z.preprocess((value) => (typeof value === "string" && !value.trim() ? undefined : value), z.string().default(OWNERS)),
  SITE_URL: z.string().url().default("https://slidedex.squareweb.app"),
  SITE_SYNC_TOKEN: z.preprocess((value) => (value === "" ? undefined : value), z.string().min(16).optional()),
  // o teste fechado: só quem está na lista de acesso usa o bot e o site; "1" abre para todo mundo (o lançamento)
  SLIDEDEX_ABERTO: z.string().default(""),
  // limite de RAM do plano (MEMORY do squarecloud.app): o bot avisa os donos perto de 80%
  MEMORY_LIMIT_MB: z.coerce.number().int().positive().default(2048),
  // canal do Discord que recebe os logs do bot (o logdex); vazio desliga
  LOG_CHANNEL_ID: z.preprocess((value) => (value === "" ? undefined : value), snowflake.optional()).default("1346988489400651858"),
  // canais (IDs separados por vírgula) em que o bot responde a comandos além do canal de jogo
  REPLY_CHANNEL_IDS: z.string().default(""),
  // os canais do servidor oficial em que a conversa conta para o jogo (o chat-escuro); vazio: todos contam
  CHAT_CHANNEL_IDS: z.string().default("1456660723559043187"),
});

export interface AppConfig {
  discord: {
    token: string;
    clientId: string;
    guildId: string | undefined;
    prefix: string;
  };
  logLevel: z.infer<typeof EnvSchema>["LOG_LEVEL"];
  database: DatabaseConfig;
  ownerIds: string[];
  /** O SlideDex está aberto para todo mundo (sem a lista do teste fechado). */
  open: boolean;
  site: { url: string; syncToken: string | undefined };
  memoryLimitMb: number;
  logChannelId: string | undefined;
  /** Os canais em que o bot responde a comandos além do canal de jogo. */
  replyChannelIds: string[];
  /** Os canais do servidor oficial em que a conversa conta para o jogo (vazio: todos). */
  chatChannelIds: string[];
}

export interface DatabaseConfig {
  url: string;
  tls: DatabaseTls | undefined;
}

const empty = (value: string | undefined) => (value?.trim() ? value : undefined);
const idList = (value: string) => value.split(",").map((id) => id.trim()).filter(Boolean);

/**
 * O banco: DATABASE_URL (postgresql://…, ou pglite:storage/pgdata para rodar localmente sem servidor) e os
 * certificados do PostgreSQL da Square Cloud em DATABASE_CA_CERT, DATABASE_CLIENT_CERT e DATABASE_CLIENT_KEY (o PEM,
 * base64 do PEM ou o caminho do arquivo). Os nomes SQUARE_DB_URL, SQUARE_DB_CA_CRT, SQUARE_DB_PEM e SQUARE_DB_KEY valem também.
 */
export function databaseFromEnv(env: NodeJS.ProcessEnv = process.env): DatabaseConfig {
  const url = empty(env.DATABASE_URL) ?? empty(env.SQUARE_DB_URL);
  if (!url) throw new Error("Falta DATABASE_URL (postgresql://… do banco, ou pglite:storage/pgdata para rodar localmente).");
  const ca = readPem(empty(env.DATABASE_CA_CERT) ?? env.SQUARE_DB_CA_CRT);
  const cert = readPem(empty(env.DATABASE_CLIENT_CERT) ?? env.SQUARE_DB_PEM);
  const key = readPem(empty(env.DATABASE_CLIENT_KEY) ?? env.SQUARE_DB_KEY);
  return { url, tls: ca || cert || key ? { ca, cert, key } : undefined };
}

/** Lê o .env.local e o .env (o que já está no ambiente vale mais). */
export function loadEnvFiles(): void {
  for (const file of [".env.local", ".env"]) {
    const filePath = paths.resolve(file);
    if (existsSync(filePath)) process.loadEnvFile(filePath);
  }
}

export function loadConfig(): AppConfig {
  loadEnvFiles();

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
    database: databaseFromEnv(),
    ownerIds: idList(env.BOT_OWNER_IDS),
    open: env.SLIDEDEX_ABERTO.trim() === "1",
    site: { url: env.SITE_URL, syncToken: env.SITE_SYNC_TOKEN },
    memoryLimitMb: env.MEMORY_LIMIT_MB,
    logChannelId: env.LOG_CHANNEL_ID,
    replyChannelIds: idList(env.REPLY_CHANNEL_IDS),
    chatChannelIds: idList(env.CHAT_CHANNEL_IDS),
  };
}
