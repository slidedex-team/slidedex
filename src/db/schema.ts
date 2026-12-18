import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { MoveSlot } from "../domain/pokemon/types.js";
import type { StatBlock } from "../domain/stats.js";

export const trainers = sqliteTable("trainers", {
  userId: text("user_id").primaryKey(),
  trainerId: integer("trainer_id").notNull(),
  secretId: integer("secret_id").notNull(),
  money: integer("money").notNull().default(3000),
  gender: text("gender").notNull().default("male"),
  clockOffset: integer("clock_offset"),
  selectedPokemonId: integer("selected_pokemon_id"),
  nextIndex: integer("next_index").notNull().default(1),
  /** Tempo de jogo de verdade: soma o tempo entre ações seguidas, sem contar pausas longas. */
  playMs: integer("play_ms").notNull().default(0),
  /** A conquista escolhida como título no cartão de treinador. */
  title: text("title"),
  /** Placar das batalhas link contra outros jogadores (GAME_STAT_LINK_BATTLE_WINS, _LOSSES e _DRAWS). */
  linkWins: integer("link_wins").notNull().default(0),
  linkLosses: integer("link_losses").notNull().default(0),
  linkDraws: integer("link_draws").notNull().default(0),
  lastActiveAt: integer("last_active_at"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const pokemon = sqliteTable(
  "pokemon",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => trainers.userId),
    index: integer("index").notNull(),
    species: integer("species").notNull(),
    form: text("form").notNull(),
    personality: integer("personality").notNull(),
    otId: integer("ot_id").notNull(),
    shiny: integer("shiny", { mode: "boolean" }).notNull(),
    level: integer("level").notNull(),
    experience: integer("experience").notNull(),
    ivs: text("ivs", { mode: "json" }).$type<StatBlock>().notNull(),
    evs: text("evs", { mode: "json" }).$type<StatBlock>().notNull(),
    nature: text("nature").notNull(),
    abilitySlot: integer("ability_slot").notNull(),
    gender: text("gender").notNull(),
    moves: text("moves", { mode: "json" }).$type<MoveSlot[]>().notNull(),
    heldItem: text("held_item"),
    friendship: integer("friendship").notNull(),
    ball: text("ball").notNull(),
    metLevel: integer("met_level").notNull(),
    metLocation: text("met_location").notNull(),
    versionGroup: text("version_group").notNull(),
    nickname: text("nickname"),
    hp: integer("hp"),
    status: text("status"),
    isEgg: integer("is_egg", { mode: "boolean" }).notNull().default(false),
    partySlot: integer("party_slot"),
    guildId: text("guild_id"),
    caughtAt: integer("caught_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("pokemon_owner_index").on(table.ownerId, table.index),
    index("pokemon_owner_species").on(table.ownerId, table.species),
  ],
);

export const guildSettings = sqliteTable("guild_settings", {
  guildId: text("guild_id").primaryKey(),
  region: text("region").notNull().default("kanto"),
  spawnChannelIds: text("spawn_channel_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
  spawnsEnabled: integer("spawns_enabled", { mode: "boolean" }).notNull().default(true),
});

export const bagItems = sqliteTable(
  "bag_items",
  {
    userId: text("user_id")
      .notNull()
      .references(() => trainers.userId),
    item: text("item").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.item] })],
);

export const battles = sqliteTable("battles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => trainers.userId),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  messageId: text("message_id"),
  partyIds: text("party_ids", { mode: "json" }).$type<number[]>().notNull(),
  state: text("state").notNull(),
  log: text("log", { mode: "json" }).$type<string[]>().notNull().default([]),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export interface TeamBattlePlayer {
  userId: string;
  name: string;
  side: "player" | "foe";
  /** Pokémon escolhidos para a batalha (ids), na ordem da equipe; vazio = ainda não escolheu. */
  picks: number[];
  /** Espécies dos escolhidos (só para mostrar na sala). */
  species?: number[];
  /** Colosseum com 2 jogadores: batalha simples ou dupla (com 4 é sempre multi). */
  format?: "single" | "double";
}

// Batalha multi (2v2) entre jogadores: sala de espera (lobby) e depois o estado do TrainerBattle.
export const teamBattles = sqliteTable("team_battles", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  messageId: text("message_id"),
  status: text("status").$type<"lobby" | "active">().notNull(),
  versionGroup: text("version_group").notNull(),
  players: text("players", { mode: "json" }).$type<TeamBattlePlayer[]>().notNull(),
  state: text("state"),
  log: text("log", { mode: "json" }).$type<string[]>().notNull().default([]),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// Salas que precisam sobreviver a um reinício do bot (trocas e minijogos): o estado em JSON e quando expira.
export const rooms = sqliteTable(
  "rooms",
  {
    id: text("id").notNull(),
    kind: text("kind").notNull(),
    data: text("data", { mode: "json" }).$type<unknown>().notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.kind, table.id] })],
);

export type TrainerRow = typeof trainers.$inferSelect;
export type TeamBattleRow = typeof teamBattles.$inferSelect;
export type BattleRow = typeof battles.$inferSelect;
export type PokemonRow = typeof pokemon.$inferSelect;
export type GuildSettingsRow = typeof guildSettings.$inferSelect;

// Campanha (FireRed de Pallet a Viridian): o save inteiro do jogador num JSON.
export const campaigns = sqliteTable("campaigns", {
  userId: text("user_id")
    .primaryKey()
    .references(() => trainers.userId),
  state: text("state", { mode: "json" }).$type<import("../modules/campaign/state.js").CampaignState>().notNull(),
  channelId: text("channel_id"),
  messageId: text("message_id"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export type CampaignRow = typeof campaigns.$inferSelect;

// Pokédex (pokedex.seen/owned do save): a espécie fica vista ao aparecer na batalha e capturada ao entrar no time,
// mesmo que depois o Pokémon seja trocado.
export const pokedex = sqliteTable(
  "pokedex",
  {
    userId: text("user_id")
      .notNull()
      .references(() => trainers.userId),
    species: integer("species").notNull(),
    caught: integer("caught", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.userId, table.species] })],
);

// A conversa como motor do jogo: a sequência de dias conversando de cada jogador (com a amizade já dada hoje e os passos
// de ovo guardados) e os pontos da semana em cada servidor, com o canal da última mensagem (onde sai o resultado).
export const chatPlayers = sqliteTable("chat_players", {
  userId: text("user_id").primaryKey(),
  /** Dia (horário de Brasília, AAAA-MM-DD) da última mensagem que contou. */
  day: text("day").notNull(),
  dayMessages: integer("day_messages").notNull().default(0),
  friendshipDay: integer("friendship_day").notNull().default(0),
  streak: integer("streak").notNull().default(0),
  /** Último dia em que a meta foi cumprida (a sequência continua se for ontem ou hoje). */
  streakDay: text("streak_day"),
  bestStreak: integer("best_streak").notNull().default(0),
  /** Passos de ovo que ainda não fecharam um ciclo (256). */
  eggSteps: integer("egg_steps").notNull().default(0),
  messages: integer("messages").notNull().default(0),
});

export const chatWeeks = sqliteTable(
  "chat_weeks",
  {
    guildId: text("guild_id").notNull(),
    /** Segunda-feira que abre a semana (AAAA-MM-DD, horário de Brasília). */
    week: text("week").notNull(),
    userId: text("user_id").notNull(),
    points: integer("points").notNull().default(0),
    channelId: text("channel_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.guildId, table.week, table.userId] }), index("chat_weeks_week").on(table.week)],
);

/** Semanas já premiadas em cada servidor. */
export const chatAwards = sqliteTable(
  "chat_awards",
  {
    guildId: text("guild_id").notNull(),
    week: text("week").notNull(),
    awardedAt: integer("awarded_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.guildId, table.week] })],
);

export type ChatPlayerRow = typeof chatPlayers.$inferSelect;

// Missões: o progresso de cada jogador por período ("d:AAAA-MM-DD" ou "w:AAAA-MM-DD"), com as já cumpridas.
export const missions = sqliteTable(
  "missions",
  {
    userId: text("user_id").notNull(),
    period: text("period").notNull(),
    progress: text("progress", { mode: "json" }).$type<Record<string, number>>().notNull(),
    done: text("done", { mode: "json" }).$type<string[]>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.period] })],
);

// Conquistas desbloqueadas (nunca voltam a trancar) e quando.
export const achievements = sqliteTable(
  "achievements",
  {
    userId: text("user_id").notNull(),
    id: text("id").notNull(),
    at: integer("at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })],
);

// Mystery Gift: as distribuições do dono do bot (WONDER CARD com prêmio ou WONDER NEWS) e quem já recebeu cada uma
// (o cartão pelo Mystery Gift e o prêmio pelo entregador do Centro Pokémon, uma vez por jogador).
export const mysteryGifts = sqliteTable("mystery_gifts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind").$type<import("../modules/mysteryGift/types.js").MysteryGiftKind>().notNull(),
  status: text("status").$type<import("../modules/mysteryGift/types.js").MysteryGiftStatus>().notNull().default("draft"),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull().default(""),
  body: text("body").notNull().default(""),
  background: integer("background").notNull().default(0),
  reward: text("reward", { mode: "json" }).$type<import("../modules/mysteryGift/types.js").MysteryGiftReward>(),
  validDays: integer("valid_days"),
  createdBy: text("created_by").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  publishedAt: integer("published_at", { mode: "timestamp_ms" }),
});

export const mysteryGiftClaims = sqliteTable(
  "mystery_gift_claims",
  {
    giftId: integer("gift_id").notNull(),
    userId: text("user_id").notNull(),
    receivedAt: integer("received_at", { mode: "timestamp_ms" }).notNull(),
    deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
  },
  (table) => [primaryKey({ columns: [table.giftId, table.userId] })],
);

export type MysteryGiftRow = typeof mysteryGifts.$inferSelect;
