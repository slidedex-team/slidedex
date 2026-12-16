import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { Collection } from "discord.js";
import { busyImage, trackBusy } from "./busy.js";
import type { ComponentInteraction } from "./types.js";

const png = await sharp({ create: { width: 60, height: 40, channels: 4, background: "#3a7" } }).png().toBuffer();

/** full: anexos e mídia; components: só a mídia nos componentes (como chega no clique); none: sem imagem. */
function fakeInteraction(mode: boolean | "components" = true) {
  const withImage = mode === true;
  const calls: { kind: string; files?: string[]; urls?: string[] }[] = [];
  const attachments = new Collection(withImage ? [["1", { id: "1", name: "batalha.png", url: "https://cdn.test/attachments/9/1/batalha.png?ex=1" }]] : []);
  const card = {
    type: 17,
    components: [
      ...(mode === false ? [] : [{ type: 12, items: [{ media: { url: "https://cdn.test/attachments/9/1/batalha.png?ex=2" } }] }]),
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
  const busy = trackBusy(interaction, 60_000, download);
  await interaction.deferUpdate();
  assert.equal(await busy.now(), true);
  await interaction.editReply({ components: [] });
  await busy.finish();
  assert.deepEqual(calls.map((call) => call.kind), ["deferUpdate", "editReply", "editReply"]);
  assert.deepEqual(calls[1]!.files, ["carregando-batalha.png"]);
  assert.deepEqual(calls[1]!.urls, ["attachment://carregando-batalha.png"]);
});

test("ampulheta: a mídia vai só com a url nova (sem o id e o tamanho do anexo antigo) e edição recusada não trava", async () => {
  const { interaction, calls } = fakeInteraction();
  const card = (interaction.message.components[0] as unknown as { toJSON(): { components: { items?: { media: Record<string, unknown> }[] }[] } }).toJSON();
  card.components[0]!.items![0]!.media = { url: "https://cdn.test/attachments/9/1/batalha.png?ex=2", proxy_url: "https://media.test/x", width: 60, height: 40, attachment_id: "1" };
  const sent: unknown[] = [];
  const original = interaction.editReply.bind(interaction);
  (interaction as unknown as { editReply(payload: unknown): Promise<unknown> }).editReply = async (payload: unknown) => {
    sent.push(payload);
    return original(payload as never);
  };
  await interaction.deferUpdate();
  const busy = trackBusy(interaction, 60_000, download);
  assert.equal(await busy.now(), true);
  assert.deepEqual(JSON.parse(JSON.stringify((sent[0] as { components: { components: { items?: { media: unknown }[] }[] }[] }).components[0]!.components[0]!.items![0]!.media)), { url: "attachment://carregando-batalha.png" });
  assert.equal(calls.length, 2);

  const broken = fakeInteraction();
  const errors: unknown[] = [];
  (broken.interaction as unknown as { update(): Promise<unknown> }).update = async () => {
    throw new Error("Invalid Form Body");
  };
  const failing = trackBusy(broken.interaction, 60_000, download, (error) => errors.push(error));
  assert.equal(await failing.now(), false);
  assert.equal(errors.length, 1, "um aviso só por edição recusada");
  assert.match(String(errors[0]), /Invalid Form Body/);
});

test("ampulheta: com o deferUpdate do handler a caminho ela vai como edição, e o clique já respondido não é erro", async () => {
  const { interaction, calls } = fakeInteraction();
  const errors: unknown[] = [];
  const busy = trackBusy(interaction, 60_000, download, (error) => errors.push(error));
  const deferred = interaction.deferUpdate();
  assert.equal(await busy.now(), true);
  await deferred;
  assert.deepEqual(calls.map((call) => call.kind), ["deferUpdate", "editReply"]);
  assert.equal(errors.length, 0);

  const raced = fakeInteraction();
  (raced.interaction as unknown as { update(): Promise<unknown> }).update = async () => {
    throw Object.assign(new Error("Interaction has already been acknowledged."), { code: 40060 });
  };
  const quiet = trackBusy(raced.interaction, 60_000, download, (error) => errors.push(error));
  assert.equal(await quiet.now(), false);
  assert.equal(errors.length, 0, "a tela nova chegou antes: nada no log");
});

test("ampulheta: sem resposta no fim (ou resposta em mensagem nova), a imagem original volta", async () => {
  const { interaction, calls } = fakeInteraction();
  const busy = trackBusy(interaction, 60_000, download);
  assert.equal(await busy.now(), true);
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

test("ampulheta: o clique traz a mensagem sem a lista de anexos e a imagem é achada pela mídia dos componentes", async () => {
  const { interaction, calls } = fakeInteraction("components");
  assert.equal(interaction.message.attachments.size, 0);
  const busy = trackBusy(interaction, 60_000, download);
  assert.equal(await busy.now(), true);
  assert.deepEqual(calls[0]!.files, ["carregando-batalha.png"]);
  assert.deepEqual(calls[0]!.urls, ["attachment://carregando-batalha.png"]);
  await busy.finish();
  assert.deepEqual(calls.at(-1)!.files, ["batalha.png"]);
});
