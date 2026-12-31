import type { SaveRepository } from "../db/saves.js";
import type { AppConfig } from "../config/env.js";
import type { ClockLease } from "./clockLease.js";
import type { BagRepository } from "../db/repositories/BagRepository.js";
import type { BattleRepository } from "../db/repositories/BattleRepository.js";
import type { CampaignRepository } from "../db/repositories/CampaignRepository.js";
import type { TeamBattleRepository } from "../db/repositories/TeamBattleRepository.js";
import type { GuildSettingsRepository } from "../db/repositories/GuildSettingsRepository.js";
import type { PlayerThreadRepository } from "../db/repositories/PlayerThreadRepository.js";
import type { PokedexRepository } from "../db/repositories/PokedexRepository.js";
import type { PokemonRepository } from "../db/repositories/PokemonRepository.js";
import type { RoomRepository } from "../db/repositories/RoomRepository.js";
import type { TrainerRepository } from "../db/repositories/TrainerRepository.js";
import type { EmojiRegistry } from "../modules/emojis/EmojiRegistry.js";
import type { GameData } from "../modules/gamedata/GameData.js";
import type { Translations } from "../modules/i18n/Translations.js";
import type { AccessList } from "../modules/access/access.js";
import type { Moderation } from "../modules/moderation/moderation.js";
import type { Permissions } from "../modules/permissions/Permissions.js";
import type { SpawnService } from "../modules/spawns/SpawnService.js";
import type { SpriteRenderer } from "../modules/sprites/SpriteRenderer.js";
import type { SpriteRepository } from "../modules/sprites/SpriteRepository.js";
import type { TrainerService } from "../modules/trainers/TrainerService.js";
import type { Activity } from "../modules/activity/activity.js";
import type { Logger } from "./logger.js";
import type { Backups } from "../modules/ops/backup.js";
import type { Pauses } from "../modules/ops/pause.js";
import type { ChatRepository } from "../db/repositories/ChatRepository.js";
import type { MissionRepository } from "../db/repositories/MissionRepository.js";
import type { SeasonRepository } from "../db/repositories/SeasonRepository.js";
import type { UsageTracker } from "../modules/usage/tracker.js";
import type { MysteryGiftRepository } from "../modules/mysteryGift/repository.js";
import type { ProgressEvent } from "../modules/missions/rules.js";
import type { Raid } from "../modules/raid/rules.js";
import type { Guild } from "discord.js";
import type { QuietChannels } from "./quiet.js";

export interface Container {
  config: AppConfig;
  logger: Logger;
  gameData: GameData;
  emojis: EmojiRegistry;
  text: Translations;
  sprites: SpriteRepository;
  spriteRenderer: SpriteRenderer;
  trainers: TrainerRepository;
  pokemon: PokemonRepository;
  guildSettings: GuildSettingsRepository;
  /** O tópico de jogo de cada jogador em cada servidor. */
  playerThreads?: PlayerThreadRepository;
  bag: BagRepository;
  battles: BattleRepository;
  teamBattles: TeamBattleRepository;
  campaigns: CampaignRepository;
  /** O save ativo de cada pessoa (db/saves.ts). */
  saves?: SaveRepository;
  pokedex?: PokedexRepository;
  /** Trocas e salas de minijogo guardadas no banco (sobrevivem ao reinício). */
  rooms?: RoomRepository;
  /** A posse dos relógios que pagam e anunciam: só a instância que segura roda (no deploy, duas ficam ligadas um pouco). */
  clock?: ClockLease;
  /** A conversa como motor: a sequência de dias e os pontos da semana. */
  chat?: ChatRepository;
  /** Missões e conquistas. */
  missions?: MissionRepository;
  /** A temporada (o ranking do mês): os pontos de cada jogador e os pódios premiados. */
  seasons?: SeasonRepository;
  /** A contagem de uso (o .adm uso): comandos, botões e pedidos do site por dia. */
  usage?: UsageTracker;
  /** Mystery Gift: as distribuições do dono do bot e o que cada jogador recebeu. */
  mysteryGifts?: MysteryGiftRepository;
  /** O dono do bot começa uma raid agora no servidor (no mapa dado, se der para batalhar lá). */
  startRaid?: (guild: Guild, map: string | undefined) => Promise<Raid | undefined>;
  /** Um acontecimento que conta para as missões e conquistas: devolve as linhas para mostrar a quem jogou. */
  progress?: (event: ProgressEvent) => Promise<string[]>;
  game: TrainerService;
  spawns: SpawnService;
  permissions: Permissions;
  /** Onde o bot pode escrever (sem ela, nos testes, em qualquer canal). */
  quiet?: QuietChannels;
  /** A moderação: quem está banido do bot e os canais bloqueados de cada servidor. */
  moderation?: Moderation;
  /** As pausas de emergência do dono (.adm pausar). */
  pauses?: Pauses;
  /** Quem pode usar o bot, a waitlist e se as portas estão abertas para todo mundo (sem ela, nos testes, todo mundo pode). */
  access?: AccessList;
  /** Alguém entrou na waitlist: os donos recebem o aviso. */
  onWaitlist?: (entry: { userId: string; number: number; reason: string }) => void;
  /** Cópia dos saves (só com banco em arquivo): o .adm backup manda uma na hora. */
  backups?: Backups;
  /** Manda ao site a lista inteira de quem tem jogo: os apagados somem de lá. */
  syncSite?: () => Promise<unknown>;
  /** Conta no canal de atividade (o logdex) o que os jogadores fazem: capturas, evoluções, insígnias, trocas… */
  activity?: (event: Activity) => void;
}
