import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { MysteryGiftRepository } from "../../modules/mysteryGift/repository.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import evento, { eventButton } from "./evento.js";

const data = await GameData.load();
const sprites = await SpriteRepository.load();
const OWNER = "100000000000000001";
const PLAYER = "200000000000000002";

type Raw = { type: number; custom_id?: string; label?: string; disabled?: boolean; components?: Raw[] };
function controls(payload: { components: unknown[] }): Raw[] {
  const out: Raw[] = [];
  const walk = (node: Raw) => {
    if (node.type === 2 || node.type === 3) out.push(node);
    for (const child of node.components ?? []) walk(child);
  };
  for (const component of payload.components) walk((component as { toJSON(): Raw }).toJSON());
  return out;
}

async function setup() {
  const db = await openDatabase("file::memory:");
  const repo = new MysteryGiftRepository(db);
  const container = { gameData: data, sprites, mysteryGifts: repo, permissions: { isOwner: (id: string) => id === OWNER }, logger: { info() {}, warn() {} } } as unknown as Container;
  return { repo, container };
}

function modal(user: string, customId: string, fields: Record<string, string>) {
  const sent: { components: unknown[]; files?: unknown[]; content?: string }[] = [];
  const interaction = {
    user: { id: user },
    customId,
    fields: { getTextInputValue: (name: string) => fields[name] ?? "" },
    isModalSubmit: () => true,
    isFromMessage: () => true,
    deferred: false,
    replied: false,
    update: async (payload: never) => sent.push(payload),
    reply: async (payload: never) => sent.push(payload),
  };
  return { interaction, sent };
}

function click(user: string, customId: string, values?: string[]) {
  const sent: { components: unknown[]; files?: unknown[]; content?: string }[] = [];
  const modals: unknown[] = [];
  const interaction = {
    user: { id: user },
    customId,
    values,
    isModalSubmit: () => false,
    isStringSelectMenu: () => Boolean(values),
    deferred: false,
    replied: false,
    update: async (payload: never) => sent.push(payload),
    reply: async (payload: never) => sent.push(payload),
    showModal: async (built: unknown) => modals.push(built),
  };
  return { interaction, sent, modals };
}

test(".evento: só o dono; cria o Wonder Card, escolhe o prêmio e publica", async () => {
  const { repo, container } = await setup();
  const replies: { content?: string; components: unknown[] }[] = [];
  const message = (author: string) => ({ author: { id: author }, reply: async (payload: never) => replies.push(payload) });
  await evento.execute({ message: message(PLAYER), args: [], prefix: ".", container } as never);
  assert.match(replies[0]!.content ?? "", /Só o dono do bot/);
  await evento.execute({ message: message(OWNER), args: [], prefix: ".", container } as never);
  assert.deepEqual(controls(replies[1]!).map((control) => control.label), ["Novo Wonder Card", "Nova Wonder News"]);

  const stranger = click(PLAYER, "evento:" + OWNER + ":new:card");
  await eventButton.execute(stranger.interaction as never, ["", ...stranger.interaction.customId.split(":").slice(1)].slice(1), container);
  assert.equal(stranger.modals.length, 0, "outro jogador não mexe");

  const opened = click(OWNER, "evento:" + OWNER + ":new:card");
  await eventButton.execute(opened.interaction as never, [OWNER, "new", "card"], container);
  assert.equal(opened.modals.length, 1, "o modal do texto");

  const long = modal(OWNER, "", { title: "UM TÍTULO QUE NÃO CABE NO CABEÇALHO DO CARTÃO", body: "Oi" });
  await eventButton.modal!(long.interaction as never, [OWNER, "text", "card", "0"], container);
  assert.match(long.sent[0]!.content ?? "", /título não cabe/);

  const created = modal(OWNER, "", { title: "MEW DO EVENTO", subtitle: "SlideDex", body: "Um Mew espera por você no Centro Pokémon!", days: "7" });
  await eventButton.modal!(created.interaction as never, [OWNER, "text", "card", "0"], container);
  const [gift] = await repo.list();
  assert.equal(gift!.status, "draft");
  assert.equal(gift!.validDays, 7);
  const draft = controls(created.sent[0]!);
  assert.equal(draft.find((control) => control.label === "Publicar")?.disabled, true, "sem prêmio não publica");
  assert.equal(created.sent[0]!.files?.length, 1, "a prévia do cartão");

  const mon = modal(OWNER, "", { species: "Mew", level: "10", moves: "Psychic", ot: "EVENTO", otid: "" });
  await eventButton.modal!(mon.interaction as never, [OWNER, "mon", String(gift!.id)], container);
  assert.deepEqual((await repo.find(gift!.id))!.reward, { kind: "pokemon", species: 151, level: 10, moves: ["psychic"], otName: "EVENTO", otId: gift!.id });

  const pub = click(OWNER, "");
  await eventButton.execute(pub.interaction as never, [OWNER, "pub", String(gift!.id)], container);
  assert.equal((await repo.find(gift!.id))!.status, "active");
  assert.deepEqual(controls(pub.sent[0]!).map((control) => control.label), ["Encerrar", "Voltar"]);

  const end = click(OWNER, "");
  await eventButton.execute(end.interaction as never, [OWNER, "end", String(gift!.id)], container);
  assert.deepEqual(controls(end.sent[0]!).map((control) => control.label), ["Sim, encerrar", "Não"]);
  await eventButton.execute(click(OWNER, "").interaction as never, [OWNER, "endok", String(gift!.id)], container);
  assert.equal((await repo.find(gift!.id))!.status, "ended");
});

test(".evento: a Wonder News é só texto e publica sem prêmio", async () => {
  const { repo, container } = await setup();
  const created = modal(OWNER, "", { title: "NOTÍCIAS", body: "Evento de dezembro no Safari Zone!" });
  await eventButton.modal!(created.interaction as never, [OWNER, "text", "news", "0"], container);
  const labels = controls(created.sent[0]!).map((control) => control.label);
  assert.ok(!labels.includes("Prêmio: item") && labels.includes("Publicar"));
  const [gift] = await repo.list();
  await eventButton.execute(click(OWNER, "").interaction as never, [OWNER, "pub", String(gift!.id)], container);
  assert.equal((await repo.find(gift!.id))!.status, "active");
});
