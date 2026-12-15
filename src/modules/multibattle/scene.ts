import type { Container } from "../../core/container.js";
import type { TeamBattleRow } from "../../db/schema.js";
import type { TrainerBattleView } from "../../domain/battle/index.js";
import type { BattlerId, Side } from "../../domain/battle/types.js";
import type { SpriteVersionGroup } from "../../domain/games.js";
import { doubleSceneFromTrainerView, renderDoubleBattleScene, type DoubleBattleScene, type DoubleViewSceneOptions, type SceneTextbox } from "../battle-render/index.js";
import { renderBattleScene, type BattleScene } from "../battle-render/scene.js";
import { singleSceneFromTrainerView } from "../battle-render/view.js";

export interface TeamSceneOptions {
  textbox?: SceneTextbox | { mode: "moves"; position: BattlerId; cursor?: number };
  /** Lado de quem vê (o time dele fica de costas, embaixo). */
  perspectiveSide?: Side;
  /** Posição que está escolhendo a ação. */
  active?: BattlerId | null;
}

/** Cena da batalha como no jogo (simples ou dupla); o cenário é o de link battle (BATTLE_TERRAIN_LINK / prédio com a paleta do Frontier). */
export async function renderTeamScene(container: Container, battle: TeamBattleRow, view: TrainerBattleView, options: TeamSceneOptions): Promise<Buffer | undefined> {
  const scene = teamScene(container, battle, view, options);
  return "mons" in scene ? renderDoubleBattleScene(scene, { scale: 3 }) : renderBattleScene(scene, { scale: 3 });
}

/**
 * A cena da batalha entre jogadores. Pokémon desmaiado não fica em campo, como no jogo (fainted: true mantém, para
 * saber quem entrou numa troca e caiu no mesmo turno).
 */
export function teamScene(container: Container, battle: TeamBattleRow, view: TrainerBattleView, options: TeamSceneOptions, fainted = false): DoubleBattleScene | BattleScene {
  const sceneOptions: DoubleViewSceneOptions = {
    versionGroup: battle.versionGroup as SpriteVersionGroup,
    environment: "link",
    data: { move: (query) => container.gameData.move(query) },
    perspectiveSide: options.perspectiveSide ?? "player",
    ...(options.active !== undefined ? { active: options.active } : {}),
    ...(options.textbox ? { textbox: options.textbox } : {}),
  };
  if (view.format === "single") {
    const scene = singleSceneFromTrainerView(view, sceneOptions);
    if (fainted) return scene;
    const alive = <T extends { hp: number } | null | undefined>(mon: T) => (mon && mon.hp > 0 ? mon : null);
    return { ...scene, player: alive(scene.player), foe: alive(scene.foe) };
  }
  const scene = doubleSceneFromTrainerView(view, sceneOptions);
  if (fainted) return scene;
  return { ...scene, mons: Object.fromEntries(Object.entries(scene.mons).map(([position, mon]) => [position, mon && mon.hp > 0 ? mon : null])) };
}
