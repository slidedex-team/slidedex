import type { Container } from "../../core/container.js";
import type { TeamBattleRow } from "../../db/schema.js";
import type { TrainerBattleView } from "../../domain/battle/index.js";
import type { BattlerId, Side } from "../../domain/battle/types.js";
import type { SpriteVersionGroup } from "../../domain/games.js";
import { doubleSceneFromTrainerView, renderDoubleBattleScene, type DoubleViewSceneOptions, type SceneTextbox } from "../battle-render/index.js";

export interface TeamSceneOptions {
  textbox?: SceneTextbox | { mode: "moves"; position: BattlerId; cursor?: number };
  /** Lado de quem vê (o time dele fica de costas, embaixo). */
  perspectiveSide?: Side;
  /** Posição que está escolhendo a ação. */
  active?: BattlerId | null;
}

/** Cena da batalha dupla como no jogo; o cenário é o de link battle (BATTLE_TERRAIN_LINK / prédio com a paleta do Frontier). */
export async function renderTeamScene(container: Container, battle: TeamBattleRow, view: TrainerBattleView, options: TeamSceneOptions): Promise<Buffer | undefined> {
  const scene: DoubleViewSceneOptions = {
    versionGroup: battle.versionGroup as SpriteVersionGroup,
    environment: "link",
    data: { move: (query) => container.gameData.move(query) },
    perspectiveSide: options.perspectiveSide ?? "player",
    ...(options.active !== undefined ? { active: options.active } : {}),
    ...(options.textbox ? { textbox: options.textbox } : {}),
  };
  return renderDoubleBattleScene(doubleSceneFromTrainerView(view, scene), { scale: 3 });
}
