import { ButtonBuilder, ButtonStyle, ContainerBuilder, ActionRowBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { customId } from "../../core/interactions/types.js";
import { encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { loadDefaultBattleAssets, wrapBattleText } from "../battle-render/scene.js";
import { trainerCatalog, RIVAL_NAME } from "../battle/npcBattle.js";
import { lookCode } from "../look/catalog.js";
import { hpOf } from "../trainers/presentParty.js";
import { attachment, COLORS, gallery, text, v2, type V2Payload } from "../ui/v2.js";
import { composeOverworld } from "./render.js";
import { sceneObjects } from "./script.js";
import { itemNameOf, PREFIX, type Session } from "./service.js";
import type { CampaignState, FieldMove } from "./state.js";
import type { World } from "./world.js";
import { mapsecOf, questLogScenes, questLogText, recordQuestLog, savedGameText, type HpFraction, type QuestLogNames, type QuestLogScene } from "./questLog.js";

/** Os nomes dos textos do Quest Log com os dados do jogo (espécie, item, insígnias). */
export function questLogNames(session: Session): QuestLogNames {
  const { container, state } = session;
  return {
    player: session.playerName,
    rival: session.host.rivalName ?? RIVAL_NAME,
    species: (dex) => container.gameData.species(dex)?.displayName ?? "???",
    item: (constant) => container.gameData.item(itemNameOf(constant))?.displayName ?? itemNameOf(constant),
    badges: Array.from({ length: 8 }, (_, index) => state.flags.includes("FLAG_BADGE0" + (index + 1) + "_GET")),
  };
}

/**
 * TrySetQuestLogBattleEvent (quest_log_battle.c): venceu um treinador ou derrotou/capturou um selvagem. O Pokémon do
 * jogador é o primeiro de pé da equipe no fim (o da frente da batalha, gBattleMons[0]) e o hpFractionId vem do HP dele.
 */
export async function noteQuestLogBattle(session: Session, battle: CampaignState["battle"], result: CampaignState["battleResult"]): Promise<void> {
  const { container, userId, state } = session;
  const world = session.host.world;
  if (!battle || !result) return;
  if (battle.kind === "wild") {
    // B_OUTCOME_WON (1) ou B_OUTCOME_CAUGHT (7)
    if (!battle.species || (result.outcome !== 1 && result.outcome !== 7)) return;
    const won = result.outcome === 1;
    recordQuestLog(state, { id: "wild", ...(won ? { defeated: battle.species } : { caught: battle.species }), defeatedCount: won ? 1 : 0, caughtCount: won ? 0 : 1, mapsec: mapsecOf(world, state.map) });
    return;
  }
  const pause = state.script?.pause;
  if (result.outcome !== 1 || pause?.kind !== "battle" || pause.tower || pause.ereader) return;
  const trainer = (await trainerCatalog()).trainer("firered-leafgreen", pause.trainer);
  const opponent = trainer?.party.at(-1)?.species;
  if (!trainer || !opponent) return;
  const party = (await container.pokemon.party(userId)).filter((owned) => !owned.data.isEgg);
  const lead = party.find((owned) => (owned.data.hp ?? 1) > 0) ?? party[0];
  if (!lead) return;
  const { hp, maxHp } = hpOf(container, lead.data);
  const fraction = ((hp < Math.floor(maxHp / 3) * 2 ? 1 : 0) + (hp < Math.floor(maxHp / 3) ? 1 : 0)) as HpFraction;
  recordQuestLog(state, { id: "trainer", trainer: trainer.id, cls: trainer.trainerClass, name: trainer.displayName, opponent, player: lead.data.species, mapsec: mapsecOf(world, state.map), hp: fraction });
}

/** Golpes de campo do menu que viram evento na hora (o Fly só ao escolher o destino). */
export const QUEST_LOG_FIELD_MOVES: ReadonlySet<FieldMove> = new Set<FieldMove>(["flash", "cut", "strength", "surf", "rock-smash", "waterfall", "teleport", "dig", "sweet-scent"]);

/**
 * SetUsedFieldMoveQuestLogEvent / SetUsedFlyQuestLogEvent (party_menu.c): o Pokémon que sabe o golpe. O Teleport
 * guarda a região do último Centro (lastHealLocation), o Dig a de onde saiu e o Fly a do destino.
 */
export async function noteQuestLogFieldMove(session: Session, move: FieldMove, destination?: string): Promise<void> {
  const { container, userId, state } = session;
  const world = session.host.world;
  const mon = (await container.pokemon.party(userId)).find((owned) => !owned.data.isEgg && owned.data.moves.some((slot) => slot.move === move));
  if (!mon) return;
  const heal = world.healLocations.find((entry) => entry.id === state.respawn);
  const map = move === "teleport" ? heal?.map : move === "dig" ? state.map : move === "fly" ? destination : undefined;
  recordQuestLog(state, { id: "field-move", species: mon.data.species, move, ...(map ? { mapsec: mapsecOf(world, map) } : {}) });
}

// --- A tela (quest_log.c: sWindowTemplates, sTextColors, DrawPreviouslyOnQuestHeader, DrawSceneDescription) ---

/** graphics/text_window/stdpal_4.pal (GetTextWindowPalette(4), carregada no slot 15 sem o tom cinza do mapa). */
const SLATE: Rgb = [65, 90, 106];
const WHITE: Rgb = [255, 255, 255];
/** Cores 0xB e 0xC: as linhas de cima e de baixo de graphics/quest_log/description_window.png. */
const LINE_DARK: Rgb = [131, 131, 131];
const LINE_LIGHT: Rgb = [164, 164, 164];
/** sTextColors = {TEXT_DYNAMIC_COLOR_6 (fundo), TEXT_COLOR_WHITE, TEXT_DYNAMIC_COLOR_3 (sombra)}. */
const TEXT_COLORS = { fg: WHITE, shadow: LINE_LIGHT, bg: SLATE };
/** sQuestLogTextLineYCoords: o y da primeira linha pela quantidade de quebras (0, 1 ou 2). */
const LINE_Y = [17, 10, 3];
const SCREEN_W = 240;
const SCREEN_H = 160;
/** WIN_DESCRIPTION: 30 × 6 tiles a partir da linha 14. */
const DESC_Y = 14 * 8;
const DESC_H = 6 * 8;

/** TintPalette_GrayScale: cinza = R × 0,3 + G × 0,59 + B × 0,1133 (Q_8_8) nas cores de 5 bits do GBA. */
export function grayscale(image: RgbaImage): void {
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const gray = ((data[i]! >> 3) * 76 + (data[i + 1]! >> 3) * 151 + (data[i + 2]! >> 3) * 29) >> 8;
    const value = (gray << 3) | (gray >> 2);
    data[i] = data[i + 1] = data[i + 2] = value;
  }
}

/** Uma cena como o jogo repassa: o mapa em cinza (QL_TINT_GRAYSCALE), "Da última vez…N" em cima e o texto embaixo. */
export async function renderQuestLogScene(world: World, state: CampaignState, scene: QuestLogScene, number: number, description: string, options: { female: boolean; look?: string; scale?: number }): Promise<Buffer> {
  // SetPlayerInitialCoordsAtScene + QL_RecordObjects: o jogador onde a cena começou e as pessoas do mapa
  const objects = sceneObjects(world, { ...state, map: scene.map, session: { objects: {}, hidden: [], shown: [] } });
  const frame = { map: scene.map, player: { x: scene.x, y: scene.y, facing: scene.facing }, objects, ...(scene.surf ? { avatar: "surf" as const } : {}) };
  // a tela do GBA inteira com o jogador no bloco (7, 4), mesmo num cômodo pequeno (o resto é a borda do mapa)
  const camera = { originX: scene.x * 16 + 8 - SCREEN_W / 2, originY: scene.y * 16 + 16 - SCREEN_H / 2, viewW: SCREEN_W, viewH: SCREEN_H };
  const canvas = await composeOverworld(world, frame, camera, { female: options.female, ...(options.look ? { look: options.look } : {}) });
  grayscale(canvas);
  const fonts = await (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
  const print = (line: string, x: number, y: number) => drawText(canvas, encodeText(line, fonts.charmap), { fonts: fonts.faces, font: "normal", x, y, colors: TEXT_COLORS });
  // WIN_TOP_BAR: 30 × 2 tiles, o texto em (2, 2)
  fillRect(canvas, 0, 0, SCREEN_W, 16, SLATE);
  print(questLogText("PreviouslyOnYourQuest") + (number > 0 ? number : ""), 2, 2);
  // WIN_DESCRIPTION por cima da WIN_BOTTOM_BAR: CopyDescriptionWindowTiles (linhas 0xB e 0xC em cima e embaixo)
  fillRect(canvas, 0, DESC_Y, SCREEN_W, DESC_H, SLATE);
  fillRect(canvas, 0, DESC_Y, SCREEN_W, 1, LINE_DARK);
  fillRect(canvas, 0, DESC_Y + 1, SCREEN_W, 1, LINE_LIGHT);
  fillRect(canvas, 0, DESC_Y + DESC_H - 2, SCREEN_W, 1, LINE_LIGHT);
  fillRect(canvas, 0, DESC_Y + DESC_H - 1, SCREEN_W, 1, LINE_DARK);
  const fits = (line: string) => measureText(encodeText(line, fonts.charmap), fonts.faces, "normal") <= SCREEN_W - 4;
  const lines = wrapBattleText(description, fits, 3).split("\n");
  const height = fonts.faces.normal!.maxLetterHeight;
  lines.forEach((line, index) => print(line, 2, DESC_Y + LINE_Y[lines.length - 1]! + index * height));
  return encodePng(canvas, options.scale ?? 3);
}

/**
 * O Continuar depois de um tempo fora: "📜 Da última vez…" com as cenas (lugar e texto do jogo) e as telas em cinza, e
 * um botão que segue para o jogo.
 */
export async function questLogScreen(session: Session, notice?: string): Promise<V2Payload> {
  const { state, userId, container } = session;
  const world = session.host.world;
  const names = questLogNames(session);
  const scenes = questLogScenes(state, names);
  const look = lookCode(session.host.female, state.look);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  card.addTextDisplayComponents(text("### 📜 " + questLogText("PreviouslyOnYourQuest")));
  const files = [];
  const images = [];
  for (const [index, entry] of scenes.entries()) {
    const number = scenes.length - index;
    const png = await renderQuestLogScene(world, state, entry.scene, number, entry.texts[0]!, { female: session.host.female, ...(look ? { look } : {}) }).catch((error: unknown) => {
      container.logger?.warn("Falha ao desenhar a cena do Quest Log", error);
      return undefined;
    });
    if (!png) continue;
    const image = attachment(png, "cena-" + number + ".png");
    files.push(image.file);
    images.push({ url: image.url, description: entry.place });
  }
  if (images.length) card.addMediaGalleryComponents(gallery(...images));
  card.addTextDisplayComponents(text(...scenes.map((entry) => "📍 **" + entry.place + "** · " + entry.texts.join(" ")), "-# " + savedGameText(world, state, names.player), notice ? "-# " + notice : null));
  const go = new ButtonBuilder().setCustomId(customId(PREFIX, userId, "qlgo")).setLabel("Continuar").setStyle(ButtonStyle.Primary).setEmoji("▶️");
  card.addActionRowComponents(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(go));
  return v2(card, files);
}
