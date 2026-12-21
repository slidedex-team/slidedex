import assert from "node:assert/strict";
import { test } from "node:test";
import { rememberTurnReplay, turnReplay, TURN_REPLAYS_MAX } from "../../modules/battle/BattleService.js";
import { bumpPublicVersion, PUBLIC_VERSIONS_MAX, publicVersionsSize } from "./colosseum.js";

test("Colosseum: a versão da mensagem pública de cada sala tem limite (a sala abandonada não fica para sempre)", () => {
  for (let index = 0; index < PUBLIC_VERSIONS_MAX + 100; index++) bumpPublicVersion("sala" + index);
  assert.ok(publicVersionsSize() <= PUBLIC_VERSIONS_MAX);
  assert.equal(bumpPublicVersion("sala" + (PUBLIC_VERSIONS_MAX + 99)), 2, "a sala recente continua contando");
});

test("batalha: o último turno guardado para o Rever tem limite de jogadores (cada um é um GIF)", () => {
  const replay = (version: number) => ({ animated: { components: [] }, still: { components: [] }, durationMs: 1, bytes: 1, version }) as never;
  for (let index = 0; index < TURN_REPLAYS_MAX + 20; index++) rememberTurnReplay("u" + index, replay(index));
  assert.equal(turnReplay("u0"), undefined, "quem jogou há mais tempo sai");
  assert.ok(turnReplay("u" + (TURN_REPLAYS_MAX + 19)), "o recente fica");
});
