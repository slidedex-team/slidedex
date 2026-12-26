import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isJourneyVia } from "../modules/campaign/journey.js";
import { newGame, newHoennGame, type CampaignState, type Journey } from "../modules/campaign/state.js";
import { isEdition, type RegionId } from "../domain/games.js";
import { lookCode, parseLook, parseRedLook, type LeafLook, type RedLook } from "../modules/look/catalog.js";
import type { SiteActivity, SiteMon, SiteProfile, SiteScene, SiteState, SiteTravel } from "../modules/site/SiteSync.js";
import type { Condition } from "../modules/campaign/condition.js";
import { parseMissions } from "./missions.js";

const ACTIVITIES = new Set<SiteActivity>(["selvagem", "treinador", "jogador", "troca", "loja", "pc", "minijogo", "lendo"]);

/** O progresso de um jogador como o bot manda para o site (só o que o mapa precisa). */
export interface PlayerRecord {
  userId: string;
  name: string;
  female: boolean;
  /** Servidores do Discord em que o bot vê o jogador: o nome dele só aparece no mapa para quem divide algum. Nunca sai do site. */
  guilds?: string[];
  state: SiteState;
  /** O que está fazendo agora (o balão em cima do boneco). */
  activity?: SiteActivity;
  /** Golpes de campo e Repels (a viagem pelo site). */
  travel?: SiteTravel;
  /** O perfil público e os números do ranking. */
  profile?: SiteProfile;
  /** O save de Hoenn (sem isso, o de Kanto): cada região tem os jogadores dela. */
  region?: "hoenn";
  /** Joga em Hoenn agora: o mapa dessa pessoa no site é o de lá. */
  active?: "hoenn";
  updatedAt: number;
}

/** A foto de frente de quem joga (a do cartão de treinador): a da Leaf vem com o visual escolhido no site. */
export function photoOf(record: Pick<PlayerRecord, "female" | "state">): string {
  const code = lookCode(record.female, record.state.look);
  return "/img/foto/" + (record.female ? "leaf" : "red") + "-frente" + (code ? "-" + code : "") + ".png";
}

/** O código do visual da Leaf (o boneco do mapa e a foto montados com ele), ou undefined no visual padrão e no Red. */
export const visualOf = (record: Pick<PlayerRecord, "female" | "state">): string | undefined => lookCode(record.female, record.state.look);

/** O visual da Leaf ou as cores do Red (só o que confere com as listas). */
function savedLook(female: boolean, value: unknown): { look?: LeafLook | RedLook } {
  const look = female ? parseLook(value) : parseRedLook(value);
  return look ? { look } : {};
}

const strings = (value: unknown, limit: number) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string").slice(0, limit) : []);

const FACINGS = new Set(["down", "up", "left", "right"]);

/** A cena do mapa em que o jogador está, como veio do bot (ids, posições e blocos conferidos). */
export function parseScene(value: unknown): SiteScene | undefined {
  const scene = value as Partial<SiteScene> | undefined;
  if (!scene || typeof scene !== "object") return undefined;
  const ids = (list: unknown) => strings(list, 300).map((id) => id.slice(0, 60));
  const objects: SiteScene["objects"] = {};
  for (const [id, position] of Object.entries(scene.objects ?? {}).slice(0, 300)) {
    if (!position || !Number.isInteger(position.x) || !Number.isInteger(position.y)) continue;
    objects[id.slice(0, 60)] = { x: position.x, y: position.y, facing: FACINGS.has(position.facing) ? position.facing : "down" };
  }
  const tiles: NonNullable<SiteScene["tiles"]> = {};
  for (const [key, tile] of Object.entries(scene.tiles ?? {}).slice(0, 500)) {
    if (/^\d{1,4},\d{1,4}$/.test(key) && typeof tile?.metatile === "string" && /^METATILE_\w{1,80}$/.test(tile.metatile)) tiles[key] = { metatile: tile.metatile, collision: Number(tile.collision) || 0 };
  }
  const revealed = (Array.isArray(scene.revealed) ? scene.revealed : []).filter((index): index is number => Number.isInteger(index) && index >= 0).slice(0, 100);
  const moves = (Array.isArray(scene.moves) ? scene.moves : []).slice(-12).flatMap((move) => {
    if (!move || !Number.isInteger(move.n) || typeof move.id !== "string" || typeof move.map !== "string" || !Array.isArray(move.path)) return [];
    const path = move.path.slice(0, 64).filter((point): point is [number, number] => Array.isArray(point) && Number.isInteger(point[0]) && Number.isInteger(point[1])).map(([x, y]) => [x, y] as [number, number]);
    return path.length >= 2 ? [{ n: move.n, map: move.map.slice(0, 60), id: move.id.slice(0, 60), path, facing: FACINGS.has(move.facing) ? move.facing : ("down" as const) }] : [];
  });
  const facing = ids(scene.facing).slice(0, 50);
  const rematches: Record<string, number> = {};
  for (const [id, tier] of Object.entries(scene.rematches ?? {}).slice(0, 50)) if (Number.isInteger(tier) && tier > 0) rematches[id.slice(0, 60)] = Math.min(tier, 10);
  return { objects, hidden: ids(scene.hidden), shown: ids(scene.shown), ...(Object.keys(tiles).length ? { tiles } : {}), ...(revealed.length ? { revealed } : {}), ...(moves.length ? { moves } : {}), ...(facing.length ? { facing } : {}), ...(Object.keys(rematches).length ? { rematches } : {}) };
}

/** A viagem como veio do bot (só os campos que o site usa). */
function parseJourney(value: unknown): Journey | undefined {
  const journey = value as Partial<Journey> | undefined;
  if (!journey || typeof journey.key !== "string" || typeof journey.map !== "string" || typeof journey.label !== "string") return undefined;
  const num = (field: unknown) => (typeof field === "number" && Number.isFinite(field) ? field : undefined);
  const at = (field: keyof Journey) => (num(journey[field]) !== undefined ? { [field]: num(journey[field]) } : {});
  return {
    key: journey.key.slice(0, 60),
    label: journey.label.slice(0, 80),
    map: journey.map,
    ...at("x"),
    ...at("y"),
    channelId: String(journey.channelId ?? ""),
    guildId: typeof journey.guildId === "string" ? journey.guildId : null,
    clock: num(journey.clock) ?? 0,
    steps: num(journey.steps) ?? 0,
    startedAt: num(journey.startedAt) ?? 0,
    ...at("until"),
    ...at("eta"),
    ...at("stoppedAt"),
    ...at("chat"),
    ...at("total"),
    // o trajeto escolhido (menos mato, sem treinadores, enfrentando todos): sem ele o site desenharia o mais rápido
    ...(isJourneyVia(journey.via) ? { via: journey.via } : {}),
    ...(typeof journey.repel === "string" ? { repel: journey.repel } : {}),
    ...(Array.isArray(journey.blocked) ? { blocked: strings(journey.blocked, 50) } : {}),
    ...(Array.isArray(journey.next) ? { next: journey.next.slice(0, 3).flatMap((entry) => (typeof entry?.key === "string" && typeof entry.label === "string" ? [{ key: entry.key.slice(0, 60), label: entry.label.slice(0, 80) }] : [])) } : {}),
    ...(journey.healing && typeof journey.healing.label === "string" && typeof journey.healing.map === "string"
      ? { healing: { id: String(journey.healing.id ?? "").slice(0, 60), label: journey.healing.label.slice(0, 80), map: journey.healing.map, ...(num(journey.healing.x) !== undefined && num(journey.healing.y) !== undefined ? { x: num(journey.healing.x), y: num(journey.healing.y) } : {}), steps: num(journey.healing.steps) ?? 0, ms: num(journey.healing.ms) ?? 0 } }
      : {}),
  } as Journey;
}

function parseTravel(value: unknown): SiteTravel | undefined {
  const travel = value as Partial<SiteTravel> | undefined;
  if (!travel || typeof travel !== "object" || !travel.abilities) return undefined;
  const moves = Object.fromEntries(Object.entries(travel.abilities.moves ?? {}).filter(([, name]) => typeof name === "string").map(([move, name]) => [move, String(name).slice(0, 40)]));
  return {
    abilities: { moves, rods: strings(travel.abilities.rods, 3) as SiteTravel["abilities"]["rods"], items: strings(travel.abilities.items, 10) },
    repels: (Array.isArray(travel.repels) ? travel.repels : []).slice(0, 3).flatMap((entry) => (typeof entry?.item === "string" ? [{ item: entry.item, label: String(entry.label ?? entry.item).slice(0, 40), count: Number(entry.count) || 0 }] : [])),
    channel: Boolean(travel.channel),
    ...(travel.condition ? { condition: parseCondition(travel.condition) } : {}),
    ...(Array.isArray(travel.closed) && travel.closed.length ? { closed: strings(travel.closed, 500).map((map) => map.slice(0, 60)) } : {}),
  };
}

const STATUSES = new Set(["sleep", "freeze", "paralysis", "poison", "toxic", "burn"]);

/** O .estado como veio do bot, só com números e textos curtos. */
function parseCondition(value: unknown): Condition {
  const c = value as Partial<Condition>;
  const n = (entry: unknown, max = 99999) => (typeof entry === "number" && Number.isFinite(entry) ? Math.max(0, Math.min(max, Math.floor(entry))) : 0);
  const s = (entry: unknown, max = 40) => String(entry ?? "").slice(0, max);
  const repel = (c.repel ?? {}) as Partial<Condition["repel"]>;
  return {
    repel: { steps: n(repel.steps), ...(typeof repel.again === "string" ? { again: s(repel.again), againLabel: s(repel.againLabel ?? repel.again) } : {}) },
    poisonNext: n(c.poisonNext, 5),
    party: (Array.isArray(c.party) ? c.party : []).slice(0, 6).map((mon) => ({
      species: n(mon?.species, 500),
      name: s(mon?.name, 20),
      level: n(mon?.level, 100),
      hp: n(mon?.hp),
      maxHp: n(mon?.maxHp),
      status: STATUSES.has(mon?.status as string) ? (mon!.status as Condition["party"][number]["status"]) : null,
      ...(mon?.egg !== undefined ? { egg: n(mon.egg, 3) as 0 | 1 | 2 | 3 } : {}),
    })),
    ...(c.safari ? { safari: { balls: n(c.safari.balls, 99), steps: n(c.safari.steps, 9999), ...(c.safari.left !== undefined ? { left: n(c.safari.left, 9999) } : {}) } } : {}),
    ...(typeof c.surf === "string" ? { surf: s(c.surf, 20) } : {}),
    daycare: (Array.isArray(c.daycare) ? c.daycare : []).slice(0, 3).map((mon) => ({ place: mon?.place === "four-island" ? ("four-island" as const) : ("route5" as const), species: n(mon?.species, 500), name: s(mon?.name, 20), level: n(mon?.level, 100), steps: n(mon?.steps, 1e9) })),
    ...(c.eggWaiting ? { eggWaiting: true } : {}),
  };
}

const count = (value: unknown, max = Number.MAX_SAFE_INTEGER) => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.floor(value))) : 0);
const nullable = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const species = (value: unknown) => count(value, 500);

/** O perfil como veio do bot, só com números e textos curtos (o site mostra para outras pessoas). */
export function parseProfile(value: unknown): SiteProfile | undefined {
  const profile = value as Partial<SiteProfile> | undefined;
  if (!profile || typeof profile !== "object" || !profile.ranking || typeof profile.ranking !== "object") return undefined;
  const r = profile.ranking as unknown as Record<string, unknown>;
  const progress = (profile.progress ?? {}) as unknown as Record<string, unknown>;
  const chat = (profile.chat ?? {}) as Partial<SiteProfile["chat"]>;
  const season = (profile.season ?? {}) as Partial<SiteProfile["season"]>;
  const mon = (entry: unknown): SiteMon[] => {
    const m = entry as Partial<SiteMon> | undefined;
    if (!m || typeof m !== "object" || !species(m.species)) return [];
    return [{ species: species(m.species), level: count(m.level, 100), hp: count(m.hp, 999), maxHp: count(m.maxHp, 999), ...(typeof m.nickname === "string" && m.nickname ? { nickname: m.nickname.slice(0, 12) } : {}), ...(typeof m.form === "string" && /^[a-z]{1,12}$/.test(m.form) ? { form: m.form } : {}), ...(m.shiny ? { shiny: true } : {}), ...(m.egg ? { egg: true } : {}) }];
  };
  const champion = profile.champion;
  const missions = parseMissions(profile.missions);
  return {
    trainerId: count(profile.trainerId, 65535),
    startedAt: count(profile.startedAt),
    ranking: {
      money: count(r.money),
      playMs: count(r.playMs),
      caught: count(r.caught, 500),
      seen: count(r.seen, 500),
      shinies: count(r.shinies),
      badges: count(r.badges, 8),
      hallOfFame: count(r.hallOfFame),
      firstHallOfFameMs: nullable(r.firstHallOfFameMs),
      firstHallOfFameAt: typeof r.firstHallOfFameAt === "string" ? r.firstHallOfFameAt.slice(0, 40) : null,
      pokemonJump: count(r.pokemonJump),
      dodrio: count(r.dodrio),
      berryCrush: count(r.berryCrush),
      steps: count(r.steps),
      linkWins: count(r.linkWins),
      linkLosses: count(r.linkLosses),
      linkDraws: count(r.linkDraws),
    },
    title: typeof profile.title === "string" ? profile.title.slice(0, 40) : null,
    achievements: strings(profile.achievements, 50).map((id) => id.slice(0, 40)),
    progress: {
      caught: count(progress.caught),
      shinies: count(progress.shinies),
      badges: count(progress.badges),
      hallOfFame: count(progress.hallOfFame),
      playMs: count(progress.playMs),
      hatched: count(progress.hatched),
      bestStreak: count(progress.bestStreak),
      chatMessages: count(progress.chatMessages),
      missions: count(progress.missions),
      podiums: count(progress.podiums),
      wins: count(progress.wins),
      tournaments: count(progress.tournaments),
      finals: count(progress.finals),
      linkWins: count(progress.linkWins),
      sightings: count(progress.sightings),
      sightingWins: count(progress.sightingWins),
      outbreak: count(progress.outbreak),
    },
    chat: {
      week: typeof chat.week === "string" ? chat.week.slice(0, 10) : "",
      points: Object.fromEntries(Object.entries(chat.points ?? {}).filter(([guild]) => /^\d{5,25}$/.test(guild)).slice(0, 200).map(([guild, points]) => [guild, count(points)])),
      streak: count(chat.streak),
    },
    season: { key: typeof season.key === "string" && /^\d{4}-\d{2}$/.test(season.key) ? season.key : "", points: count(season.points) },
    team: (Array.isArray(profile.team) ? profile.team : []).slice(0, 6).flatMap(mon),
    caught: (Array.isArray(profile.caught) ? profile.caught : []).slice(0, 500).map(species).filter(Boolean),
    ...(champion && typeof champion.at === "string" ? { champion: { at: champion.at.slice(0, 40), ...(typeof champion.playMs === "number" ? { playMs: count(champion.playMs) } : {}), species: (Array.isArray(champion.species) ? champion.species : []).slice(0, 6).map(species).filter(Boolean) } } : {}),
    ...(missions ? { missions } : {}),
  };
}

/** Guarda o último progresso de cada jogador (em memória e num arquivo, para sobreviver a um reinício do site). */
export class PlayerStore {
  private readonly players = new Map<string, PlayerRecord>();
  private timer: NodeJS.Timeout | undefined;
  /** Quem mudou em cada envio do bot (o site avisa na hora quem está com o mapa aberto). */
  onChange: ((records: PlayerRecord[]) => void) | undefined;

  constructor(
    private readonly file: string | undefined,
    readonly region: RegionId = "kanto",
  ) {
    if (!file) return;
    try {
      const saved = JSON.parse(readFileSync(file, "utf8")) as PlayerRecord[];
      // o visual de antes (o código do Red e da Leaf no mapa) não vale mais: só fica o visual da Leaf conferido
      for (const { state: { look, ...state }, ...record } of saved) this.players.set(record.userId, { ...record, state: { ...state, ...savedLook(record.female, look) } });
    } catch {
      // primeiro uso: ainda não tem arquivo
    }
  }

  get size(): number {
    return this.players.size;
  }

  get(userId: string): PlayerRecord | undefined {
    return this.players.get(userId);
  }

  all(): PlayerRecord[] {
    return [...this.players.values()];
  }

  put(records: PlayerRecord[]): number {
    const changed: PlayerRecord[] = [];
    for (const record of records) {
      const current = this.players.get(record.userId);
      if (current && current.updatedAt > record.updatedAt) continue;
      // um envio sem nome, servidores ou perfil (bot ainda conectando, banco lento) não apaga o que já se sabia
      const profile = record.profile ?? current?.profile;
      const next = { ...record, name: record.name || current?.name || "", guilds: record.guilds?.length ? record.guilds : (current?.guilds ?? []), ...(profile ? { profile } : {}) };
      this.players.set(record.userId, next);
      changed.push(next);
    }
    if (changed.length) {
      this.persist();
      this.onChange?.(changed);
    }
    return changed.length;
  }

  /** Fica só quem ainda tem save (a lista do bot, feita na hora `at`); quem salvou depois dela também fica. */
  keep(ids: ReadonlySet<string>, at: number): number {
    const gone = this.all().filter((record) => !ids.has(record.userId) && record.updatedAt < at);
    for (const record of gone) this.players.delete(record.userId);
    if (gone.length) this.persist();
    return gone.length;
  }

  /** Estado completo da campanha (o que não vem do bot fica como no começo do jogo; a cena é a do mapa em que ele está). */
  stateOf(record: PlayerRecord): CampaignState {
    return { ...(this.region === "hoenn" ? newHoennGame() : newGame()), ...record.state, session: { objects: {}, hidden: [], shown: [], ...record.state.session } } as CampaignState;
  }

  private persist(): void {
    if (!this.file || this.timer) return;
    const file = this.file;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify([...this.players.values()]));
    }, 2000);
    this.timer.unref();
  }
}

/** O que só o save de Hoenn tem: a bicicleta do Rydel e as árvores de Berry. */
function parseHoenn(state: Partial<CampaignState>): Pick<SiteState, "region" | "bike" | "bikeOff" | "berryTrees"> {
  const trees = Object.entries((state.berryTrees ?? {}) as NonNullable<SiteState["berryTrees"]>).slice(0, 200).flatMap(([id, tree]) => (/^\w{1,60}$/.test(id) && /^[a-z]{1,12}-berry$/.test(tree?.berry ?? "") && Number.isInteger(tree.stage) && tree.stage >= 1 && tree.stage <= 5 ? [[id, { berry: tree.berry, stage: tree.stage }]] : []));
  return {
    region: "hoenn",
    ...(state.bike === "mach" || state.bike === "acro" ? { bike: state.bike } : {}),
    ...(state.bikeOff ? { bikeOff: true as const } : {}),
    ...(trees.length ? { berryTrees: Object.fromEntries(trees) } : {}),
  };
}

/** Quem tem save em cada região, quando o bot manda todo mundo (ao ligar). */
export function parseSaves(body: unknown): ({ at: number } & Record<RegionId, Set<string>>) | undefined {
  const saves = (body as { saves?: { at?: unknown; kanto?: unknown; hoenn?: unknown } })?.saves;
  if (!saves || !Number.isFinite(saves.at) || !Array.isArray(saves.kanto) || !Array.isArray(saves.hoenn)) return undefined;
  const ids = (list: unknown[]) => new Set(list.filter((id): id is string => typeof id === "string"));
  return { at: Number(saves.at), kanto: ids(saves.kanto), hoenn: ids(saves.hoenn) };
}

/** Confere e limpa o que chegou do bot. */
export function parsePlayers(body: unknown): PlayerRecord[] {
  const list = (body as { players?: unknown })?.players;
  if (!Array.isArray(list)) throw new Error("Esperava { players: [...] }");
  return list.slice(0, 5000).flatMap((entry): PlayerRecord[] => {
    const record = entry as Partial<PlayerRecord>;
    const state = record.state as Partial<CampaignState> | undefined;
    const journey = parseJourney(state?.journey);
    const travel = parseTravel(record.travel);
    const profile = parseProfile(record.profile);
    const scene = parseScene(state?.session);
    if (typeof record.userId !== "string" || !/^\d{5,25}$/.test(record.userId) || !state || typeof state.map !== "string" || !state.player) return [];
    return [
      {
        userId: record.userId,
        name: String(record.name ?? "").slice(0, 64),
        female: Boolean(record.female),
        guilds: Array.isArray(record.guilds) ? record.guilds.filter((guild): guild is string => typeof guild === "string" && /^\d{5,25}$/.test(guild)).slice(0, 200) : [],
        updatedAt: Number(record.updatedAt) || Date.now(),
        state: {
          map: state.map,
          player: { x: Number(state.player.x) || 0, y: Number(state.player.y) || 0, facing: state.player.facing ?? "down", elevation: Number(state.player.elevation) || 0 },
          flags: Array.isArray(state.flags) ? state.flags.filter((flag): flag is string => typeof flag === "string").slice(0, 2000) : [],
          vars: typeof state.vars === "object" && state.vars ? state.vars : {},
          objectPerm: typeof state.objectPerm === "object" && state.objectPerm ? state.objectPerm : {},
          ...(Array.isArray(state.visited) ? { visited: strings(state.visited, 500) } : {}),
          ...(state.surfing ? { surfing: true } : {}),
          ...(journey ? { journey } : {}),
          ...(state.options?.dodgeTrainers === true ? { options: { dodgeTrainers: true } } : {}),
          ...savedLook(Boolean(record.female), state.look),
          ...(isEdition(state.edition) ? { edition: state.edition } : {}),
          ...(scene ? { session: scene } : {}),
          ...(state.region === "hoenn" ? parseHoenn(state) : {}),
        },
        ...(ACTIVITIES.has(record.activity as SiteActivity) ? { activity: record.activity } : {}),
        ...(travel ? { travel } : {}),
        ...(profile ? { profile } : {}),
        ...(state.region === "hoenn" ? { region: "hoenn" as const } : {}),
        ...(record.active === "hoenn" ? { active: "hoenn" as const } : {}),
      },
    ];
  });
}
