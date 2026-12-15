import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { Collection } from "discord.js";
import { busyImage, trackBusy } from "./busy.js";
import type { ComponentInteraction } from "./types.js";

const png = await sharp({ create: { width: 60, height: 40, channels: 4, background: "#3a7" } }).png().toBuffer();

function fakeInteraction(withImage = true) {
  const calls: { kind: string; files?: string[]; urls?: string[] }[] = [];
  const attachments = new Collection(withImage ? [["1", { id: "1", name: "batalha.png", url: "https://cdn.test/attachments/9/1/batalha.png?ex=1" }]] : []);
  const card = {
    type: 17,
    components: [
      { type: 12, items: [{ media: { url: "https://cdn.test/attachments/9/1/batalha.png?ex=2" } }] },
      { type: 1, components: [{ type: 2, custom_id: "bt:1:move:0" }] },
    ],
  };
  const record = (kind: string) => async (payload?: { files?: { name: string }[]; components?: unknown[] }) => {
    const json = JSON.stringify(payload?.components ?? []);
    calls.push({ kind, ...(payload?.files ? { files: payload.files.map((file) => file.name) } : {}), urls: [...json.matchAll(/"url":"([^"]+)"/g)].map((match) => match[1]!) });
    await sleep(5);
    if (kind === "update") interaction.replied = true;
    if (kind === "deferUpdate") interaction.deferred = true;
  };
  const interaction = {
    deferred: false,
    replied: false,
    message: { attachments, components: [{ toJSON: () => card }] },
    update: record("update"),
    editReply: record("editReply"),
    reply: record("reply"),
    followUp: record("followUp"),
    deferUpdate: record("deferUpdate"),
    showModal: record("showModal"),
  };
  return { interaction: interaction as unknown as ComponentInteraction, calls };
}

const download = async () => png;

test("ampulheta: a imagem escurece e continua do mesmo tamanho", async () => {
  const meta = await sharp(await busyImage(png)).metadata();
  assert.deepEqual([meta.width, meta.height], [60, 40]);
});

test("ampulheta: resposta rápida não mostra nada", async () => {
  const { interaction, calls } = fakeInteraction();
  const busy = trackBusy(interaction, 30, download);
  await interaction.update({ components: [] });
  await sleep(50);
  await busy.finish();
  assert.deepEqual(calls.map((call) => call.kind), ["update"]);
});

test("ampulheta: handler lento mostra a imagem de espera e a tela nova chega depois dela", async () => {
  const { interaction, calls } = fakeInteraction();
  const busy = trackBusy(interaction, 10, download);
  await interaction.deferUpdate();
  await sleep(40);
  await interaction.editReply({ components: [] });
  await busy.finish();
  assert.deepEqual(calls.map((call) => call.kind), ["deferUpdate", "editReply", "editReply"]);
  assert.deepEqual(calls[1]!.files, ["carregando-batalha.png"]);
  assert.deepEqual(calls[1]!.urls, ["attachment://carregando-batalha.png"]);
});

test("ampulheta: sem resposta no fim (ou resposta em mensagem nova), a imagem original volta", async () => {
  const { interaction, calls } = fakeInteraction();
  const busy = trackBusy(interaction, 5, download);
  await sleep(30);
  await interaction.reply({ components: [] });
  await busy.finish();
  assert.deepEqual(calls.map((call) => call.kind), ["update", "followUp", "editReply"]);
  assert.deepEqual(calls[2]!.files, ["batalha.png"]);
  assert.deepEqual(calls[2]!.urls, ["attachment://batalha.png"]);

  const other = fakeInteraction();
  const idle = trackBusy(other.interaction, 5, download);
  assert.equal(await idle.now(), true);
  await idle.finish();
  assert.deepEqual(other.calls.map((call) => call.kind), ["update", "editReply"]);
});

test("ampulheta: mensagem sem imagem fica como está", async () => {
  const { interaction, calls } = fakeInteraction(false);
  const busy = trackBusy(interaction, 5, download);
  assert.equal(await busy.now(), false);
  await sleep(20);
  await busy.finish();
  assert.deepEqual(calls, []);
});
