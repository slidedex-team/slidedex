import { bigint, boolean, index, integer, json, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { PokemonCondition } from "../domain/pokemon/condition.js";
import type { MoveSlot } from "../domain/pokemon/types.js";
import type { StatBlock } from "../domain/stats.js";

// Datas com milissegundos (como o Date do JS). Os JSON são "json" e não "jsonb": o json guarda o texto como veio, com as
// chaves na ordem em que o jogo gravou (a ordem do PC de itens e de outros Record do save é a de inserção).
const ms = { withTimezone: true, mode: "date", precision: 3 } as const;

export const trainers = pgTable("trainers", {
  userId: text("user_id").primaryKey(),
  trainerId: integer("trainer_id").notNull(),
  secretId: integer("secret_id").notNull(),
  money: integer("money").notNull().default(3000),
  gender: text("gender").notNull().default("male"),
  clockOffset: integer("clock_offset"),
  selectedPokemonId: integer("selected_pokemon_id"),
  nextIndex: integer("next_index").notNull().default(1),
  /** Tempo de jogo de verdade: soma o tempo entre ações seguidas, sem contar pausas longas. */
  playMs: bigint("play_ms", { mode: "number" }).notNull().default(0),
  /** A conquista escolhida como título no cartão de treinador. */
  title: text("title"),
  /** Placar das batalhas link contra outros jogadores (GAME_STAT_LINK_BATTLE_WINS, _LOSSES e _DRAWS). */
  linkWins: integer("link_wins").notNull().default(0),
  linkLosses: integer("link_losses").notNull().default(0),
  linkDraws: integer("link_draws").notNull().default(0),
  lastActiveAt: bigint("last_active_at", { mode: "number" }),
  createdAt: timestamp("created_at", ms).notNull(),
});

/** O save em que cada pessoa está jogando (db/saves.ts); sem linha: Kanto. */
export const activeSaves = pgTable("active_saves", {
  userId: text("user_id").primaryKey(),
  region: text("region").notNull(),
});

export const pokemon = pgTable(
  "pokemon",
  {
    id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => trainers.userId),
    index: integer("index").notNull(),
    species: integer("species").notNull(),
    form: text("form").notNull(),
    personality: bigint("personality", { mode: "number" }).notNull(),
    otId: bigint("ot_id", { mode: "number" }).notNull(),
    shiny: boolean("shiny").notNull(),
    level: integer("level").notNull(),
    experience: integer("experience").notNull(),
    ivs: json("ivs").$type<StatBlock>().notNull(),
    evs: json("evs").$type<StatBlock>().notNull(),
    nature: text("nature").notNull(),
    abilitySlot: integer("ability_slot").notNull(),
    gender: text("gender").notNull(),
    moves: json("moves").$type<MoveSlot[]>().notNull(),
    heldItem: text("held_item"),
    friendship: integer("friendship").notNull(),
    ball: text("ball").notNull(),
    metLevel: integer("met_level").notNull(),
    metLocation: text("met_location").notNull(),
    versionGroup: text("version_group").notNull(),
    nickname: text("nickname"),
    hp: integer("hp"),
    status: text("status"),
    /** Turnos de sono que faltam (status1 & STATUS1_SLEEP); vazio em quem não dorme ou dormiu antes da 0007. */
    sleepTurns: integer("sleep_turns"),
    /** EVs do último CalculateMonStats; vazio: os atributos já contam todos os evs. */
    statEvs: json("stat_evs").$type<StatBlock>(),
    isEgg: boolean("is_egg").notNull().default(false),
    /** Treinador original (MON_DATA_OT_NAME e MON_DATA_OT_GENDER); vazio nos Pokémon de antes: o resumo deduz pelo OT ID. */
    otName: text("ot_name"),
    otGender: text("ot_gender"),
    /** As condições de concurso com o SHEEN e as fitas; vazio: nunca comeu Pokéblock, nenhuma fita. */
    condition: json("condition").$type<PokemonCondition>(),
    ribbons: json("ribbons").$type<string[]>(),
    partySlot: integer("party_slot"),
    guildId: text("guild_id"),
    caughtAt: timestamp("caught_at", ms).notNull(),
  },
  (table) => [
    uniqueIndex("pokemon_owner_index").on(table.ownerId, table.index),
    index("pokemon_owner_species").on(table.ownerId, table.species),
  ],
);

export const guildSettings = pgTable("guild_settings", {
  guildId: text("guild_id").primaryKey(),
  region: text("region").notNull().default("kanto"),
  spawnChannelIds: json("spawn_channel_ids").$type<string[]>().notNull().default([]),
  spawnsEnabled: boolean("spawns_enabled").notNull().default(true),
  /** O canal de jogo: os tópicos "Jogo de <username>" de cada jogador nascem nele (null: no canal onde o .jogar foi usado). */
  gameChannelId: text("game_channel_id"),
  /** O canal de avisos: o "Acontecendo" do site em cartões agrupados (null: desligado). */
  announceChannelId: text("announce_channel_id"),
  /** O intervalo mínimo entre dois Pokémon selvagens do chat no servidor, em minutos (null: o padrão do jogo). */
  spawnIntervalMinutes: integer("spawn_interval_minutes"),
});

// O tópico de jogo de cada jogador em cada servidor (a tela, as batalhas e os avisos dele ficam lá).
export const playerThreads = pgTable(
  "player_threads",
  {
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    threadId: text("thread_id").notNull(),
    /** O canal onde o tópico nasceu (se o canal de jogo mudar, o próximo .jogar abre um tópico novo lá). */
    parentId: text("parent_id").notNull(),
    updatedAt: timestamp("updated_at", ms).notNull(),
  },
  (table) => [primaryKey({ columns: [table.guildId, table.userId] }), index("player_threads_thread").on(table.threadId)],
);

export type PlayerThreadRow = typeof playerThreads.$inferSelect;

export const bagItems = pgTable(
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

export const battles = pgTable("battles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => trainers.userId),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  messageId: text("message_id"),
  partyIds: json("party_ids").$type<number[]>().notNull(),
  state: text("state").notNull(),
  log: json("log").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", ms).notNull(),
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
  /** Sala aberta na Union Room: a batalha conta em UNION TRADES & BATTLES (GAME_STAT_NUM_UNION_ROOM_BATTLES). */
  union?: true;
}

// Batalha multi (2v2) entre jogadores: sala de espera (lobby) e depois o estado do TrainerBattle.
export const teamBattles = pgTable("team_battles", {
  id: text("id").primaryKey(),
  guildId: text("guild_id").notNull(),
  channelId: text("channel_id").notNull(),
  messageId: text("message_id"),
  status: text("status").$type<"lobby" | "active">().notNull(),
  versionGroup: text("version_group").notNull(),
  players: json("players").$type<TeamBattlePlayer[]>().notNull(),
  state: text("state"),
  log: json("log").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", ms).notNull(),
});

// Salas que precisam sobreviver a um reinício do bot (trocas e minijogos): o estado em JSON e quando expira.
export const rooms = pgTable(
  "rooms",
  {
    id: text("id").notNull(),
    kind: text("kind").notNull(),
    data: json("data").$type<unknown>().notNull(),
    expiresAt: timestamp("expires_at", ms).notNull(),
  },
  (table) => [primaryKey({ columns: [table.kind, table.id] })],
);

export type TrainerRow = typeof trainers.$inferSelect;
export type TeamBattleRow = typeof teamBattles.$inferSelect;
export type BattleRow = typeof battles.$inferSelect;
export type PokemonRow = typeof pokemon.$inferSelect;
export type GuildSettingsRow = typeof guildSettings.$inferSelect;

// Campanha (FireRed de Pallet a Viridian): o save inteiro do jogador num JSON.
export const campaigns = pgTable("campaigns", {
  userId: text("user_id")
    .primaryKey()
    .references(() => trainers.userId),
  state: json("state").$type<import("../modules/campaign/state.js").CampaignState>().notNull(),
  channelId: text("channel_id"),
  messageId: text("message_id"),
  updatedAt: timestamp("updated_at", ms).notNull(),
});

export type CampaignRow = typeof campaigns.$inferSelect;

// Pokédex (pokedex.seen/owned do save): a espécie fica vista ao aparecer na batalha e capturada ao entrar no time,
// mesmo que depois o Pokémon seja trocado.
export const pokedex = pgTable(
  "pokedex",
  {
    userId: text("user_id")
      .notNull()
      .references(() => trainers.userId),
    species: integer("species").notNull(),
    caught: boolean("caught").notNull().default(false),
    /** pokedex.unownPersonality / spindaPersonality (HandleSetPokedexFlag): só no Unown e no Spinda; nulo nos de antes. */
    personality: integer("personality"),
  },
  (table) => [primaryKey({ columns: [table.userId, table.species] })],
);

// A conversa como motor do jogo: a sequência de dias conversando de cada jogador (com a amizade já dada hoje e os passos
// de ovo guardados) e os pontos da semana em cada servidor, com o canal da última mensagem (onde sai o resultado).
export const chatPlayers = pgTable("chat_players", {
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

export const chatWeeks = pgTable(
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
export const chatAwards = pgTable(
  "chat_awards",
  {
    guildId: text("guild_id").notNull(),
    week: text("week").notNull(),
    awardedAt: timestamp("awarded_at", ms).notNull(),
  },
  (table) => [primaryKey({ columns: [table.guildId, table.week] })],
);

export type ChatPlayerRow = typeof chatPlayers.$inferSelect;

// Missões: o progresso de cada jogador por período ("d:AAAA-MM-DD" ou "w:AAAA-MM-DD"), com as já cumpridas.
export const missions = pgTable(
  "missions",
  {
    userId: text("user_id").notNull(),
    period: text("period").notNull(),
    progress: json("progress").$type<Record<string, number>>().notNull(),
    done: json("done").$type<string[]>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.period] })],
);

// A temporada (o ranking do mês): os pontos de cada jogador em cada mês ("AAAA-MM") e o lugar em que ele foi premiado.
export const seasonPoints = pgTable(
  "season_points",
  {
    userId: text("user_id").notNull(),
    season: text("season").notNull(),
    points: integer("points").notNull().default(0),
    /** O lugar no pódio em que ganhou o prêmio (1 a 3), uma vez por temporada, mesmo estando em vários servidores. */
    place: integer("place"),
  },
  (table) => [primaryKey({ columns: [table.userId, table.season] }), index("season_points_season").on(table.season)],
);

// O uso do bot (o .adm uso): quantas vezes cada comando, botão e pedido do site foi usado por dia ("AAAA-MM-DD" de
// Brasília), e quem usou algo em cada dia (os jogadores ativos).
export const usageCounts = pgTable(
  "usage_counts",
  {
    day: text("day").notNull(),
    key: text("key").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.day, table.key] })],
);

export const usageUsers = pgTable(
  "usage_users",
  {
    day: text("day").notNull(),
    userId: text("user_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.userId] })],
);

/** Temporadas já premiadas em cada servidor. */
export const seasonAwards = pgTable(
  "season_awards",
  {
    guildId: text("guild_id").notNull(),
    season: text("season").notNull(),
    awardedAt: timestamp("awarded_at", ms).notNull(),
  },
  (table) => [primaryKey({ columns: [table.guildId, table.season] })],
);

/** Quem pode usar o bot e o site enquanto o SlideDex está em teste fechado, e a waitlist (modules/access). */
export const accessList = pgTable("access_list", {
  userId: text("user_id").primaryKey(),
  /** allowed: liberado; waiting: na waitlist; refused: não foi chamado desta vez; removed: tinha acesso e perdeu. */
  status: text("status").$type<"allowed" | "waiting" | "refused" | "removed">().notNull(),
  /** O número da inscrição na waitlist (null: liberado direto pelo dono, sem passar por ela). */
  number: integer("number"),
  name: text("name").notNull().default(""),
  /** O que a pessoa escreveu ao entrar na waitlist. */
  reason: text("reason").notNull().default(""),
  requestedAt: timestamp("requested_at", ms),
  decidedAt: timestamp("decided_at", ms),
  decidedBy: text("decided_by"),
});

export type AccessRow = typeof accessList.$inferSelect;

// Conquistas desbloqueadas (nunca voltam a trancar) e quando.
export const achievements = pgTable(
  "achievements",
  {
    userId: text("user_id").notNull(),
    id: text("id").notNull(),
    at: timestamp("at", ms).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })],
);

// Mystery Gift: as distribuições do dono do bot (WONDER CARD com prêmio ou WONDER NEWS) e quem já recebeu cada uma
// (o cartão pelo Mystery Gift e o prêmio pelo entregador do Centro Pokémon, uma vez por jogador).
export const mysteryGifts = pgTable("mystery_gifts", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  kind: text("kind").$type<import("../modules/mysteryGift/types.js").MysteryGiftKind>().notNull(),
  status: text("status").$type<import("../modules/mysteryGift/types.js").MysteryGiftStatus>().notNull().default("draft"),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull().default(""),
  body: text("body").notNull().default(""),
  background: integer("background").notNull().default(0),
  reward: json("reward").$type<import("../modules/mysteryGift/types.js").MysteryGiftReward>(),
  validDays: integer("valid_days"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", ms).notNull(),
  publishedAt: timestamp("published_at", ms),
});

export const mysteryGiftClaims = pgTable(
  "mystery_gift_claims",
  {
    giftId: integer("gift_id").notNull(),
    userId: text("user_id").notNull(),
    receivedAt: timestamp("received_at", ms).notNull(),
    deliveredAt: timestamp("delivered_at", ms),
  },
  (table) => [primaryKey({ columns: [table.giftId, table.userId] })],
);

export type MysteryGiftRow = typeof mysteryGifts.$inferSelect;
