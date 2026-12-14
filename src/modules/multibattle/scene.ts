import type { Container } from "../../core/container.js";
import type { TeamBattleRow } from "../../db/schema.js";
import type { TrainerBattleView } from "../../domain/battle/index.js";
import type { BattlerId, Side } from "../../domain/battle/types.js";
import type { SpriteVersionGroup } from "../../domain/games.js";
import { doubleSceneFromTrainerView, renderDoubleBattleScene, type DoubleBattleScene, type DoubleViewSceneOptions, type SceneTextbox } from "../battle-render/index.js";

export interface TeamSceneOptions {
  textbox?: SceneTextbox | { mode: "moves"; position: BattlerId; cursor?: number };
  /** Lado de quem vê (o time dele fica de costas, embaixo). */
  perspectiveSide?: Side;
  /** Posição que está escolhendo a ação. */
  active?: BattlerId | null;
}

/** Cena da batalha dupla como no jogo; o cenário é o de link battle (BATTLE_TERRAIN_LINK / prédio com a paleta do Frontier). */
export async function renderTeamScene(container: Container, battle: TeamBattleRow, view: TrainerBattleView, options: TeamSceneOptions): Promise<Buffer | undefined> {
  return renderDoubleBattleScene(teamScene(container, battle, view, options), { scale: 3 });
}

/**
 * A cena da batalha multi. Pokémon desmaiado não fica em campo, como no jogo (fainted: true mantém, para saber quem
 * entrou numa troca e caiu no mesmo turno).
 */
export function teamScene(container: Container, battle: TeamBattleRow, view: TrainerBattleView, options: TeamSceneOptions, fainted = false): DoubleBattleScene {
  const sceneOptions: DoubleViewSceneOptions = {
    versionGroup: battle.versionGroup as SpriteVersionGroup,
    environment: "link",
    data: { move: (query) => container.gameData.move(query) },
    perspectiveSide: options.perspectiveSide ?? "player",
    ...(options.active !== undefined ? { active: options.active } : {}),
    ...(options.textbox ? { textbox: options.textbox } : {}),
  };
  const scene = doubleSceneFromTrainerView(view, sceneOptions);
  if (fainted) return scene;
  return { ...scene, mons: Object.fromEntries(Object.entries(scene.mons).map(([position, mon]) => [position, mon && mon.hp > 0 ? mon : null])) };
}
