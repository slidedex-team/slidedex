import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { DiscordAPIError } from "discord.js";
import type { ButtonHandler } from "../interactions/types.js";
import type { SlideDexClient } from "../SlideDexClient.js";
import { CLICK_HOLD_MS, claimClick } from "../interactions/inflight.js";
import interactionCreate, { STALE_MODAL, STALE_SCREEN } from "./interactionCreate.js";

function fakeClient(handlers: ButtonHandler[]) {
  const logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
  return { buttons: new Map(handlers.map((handler) => [handler.prefix, handler])), container: { trainers: { touch: async () => undefined }, logger } } as unknown as SlideDexClient;
}

function click(customId: string, userId = "u1", messageId = "m1") {
  const calls: string[] = [];
  const interaction = {
    customId,
    user: { id: userId },
    guildId: null,
    message: { id: messageId, components: [], attachments: new Map() },
    deferred: false,
    replied: false,
    isChatInputCommand: () => false,
    isAutocomplete: () => false,
    isButton: () => true,
    isStringSelectMenu: () => false,
    isUserSelectMenu: () => false,
    isModalSubmit: () => false,
    async deferUpdate() {
      calls.push("deferUpdate");
      this.deferred = true;
    },
    async update() {
      calls.push("update");
      this.replied = true;
    },
    async reply() {
      calls.push("reply");
      this.replied = true;
    },
    async editReply() {
      calls.push("editReply");
    },
    async followUp() {
      calls.push("followUp");
    },
    async showModal() {
      calls.push("showModal");
    },
  };
  return { interaction, calls };
}

const run = (client: SlideDexClient, interaction: unknown) => interactionCreate.execute(client, interaction as never);

test("clique duplo: o segundo clique na mesma tela, enquanto o primeiro roda, só confirma e não repete a ação", async () => {
  let runs = 0;
  const handler: ButtonHandler = {
    prefix: "jg",
    async execute(interaction) {
      runs++;
      await sleep(30);
      await interaction.update({});
    },
  };
  const client = fakeClient([handler]);
  const first = click("jg:u1:ans:1");
  const second = click("jg:u1:ans:1");
  await Promise.all([run(client, first.interaction), run(client, second.interaction)]);
  assert.equal(runs, 1, "o Sim do clique duplo não responde a pergunta seguinte");
  assert.deepEqual(first.calls, ["update"]);
  assert.deepEqual(second.calls, ["deferUpdate"], "o segundo clique é confirmado (sem 'a interação falhou')");
  // depois que a tela nova chegou, o próximo clique vale
  const third = click("jg:u1:ans:0");
  await run(client, third.interaction);
  assert.equal(runs, 2);
});

test("clique duplo: outra pessoa, outra mensagem e os minijogos (cada clique conta) seguem valendo", async () => {
  let runs = 0;
  let jumps = 0;
  const slow: ButtonHandler = {
    prefix: "jg",
    async execute(interaction) {
      runs++;
      await sleep(30);
      await interaction.deferUpdate();
    },
  };
  const minigame: ButtonHandler = {
    prefix: "mg",
    busy: false,
    async execute(interaction) {
      jumps++;
      await sleep(30);
      await interaction.deferUpdate();
    },
  };
  const client = fakeClient([slow, minigame]);
  await Promise.all([run(client, click("jg:u1:next").interaction), run(client, click("jg:u2:next", "u2").interaction), run(client, click("jg:u1:next", "u1", "m2").interaction)]);
  assert.equal(runs, 3);
  await Promise.all([run(client, click("mg:r1:jump").interaction), run(client, click("mg:r1:jump").interaction)]);
  assert.equal(jumps, 2);
});

test("clique duplo: o handler que deu erro solta a tela, e um clique preso não segura a mensagem para sempre", async () => {
  let runs = 0;
  const failing: ButtonHandler = {
    prefix: "jg",
    async execute() {
      runs++;
      throw new Error("falhou");
    },
  };
  const client = fakeClient([failing]);
  await run(client, click("jg:u1:x").interaction);
  await run(client, click("jg:u1:x").interaction);
  assert.equal(runs, 2);
  const release = claimClick("u9", "m9", 1_000);
  assert.ok(release);
  assert.equal(claimClick("u9", "m9", 1_500), undefined);
  assert.ok(claimClick("u9", "m9", 1_000 + CLICK_HOLD_MS), "passou do limite: vale de novo");
});

function submit(customId: string, userId = "u1") {
  const calls: string[] = [];
  const sent: string[] = [];
  const interaction = {
    ...click(customId, userId).interaction,
    isButton: () => false,
    isModalSubmit: () => true,
    async reply(payload: { content?: string }) {
      calls.push("reply");
      sent.push(payload.content ?? "");
      this.replied = true;
    },
    async deferUpdate() {
      calls.push("deferUpdate");
      this.deferred = true;
    },
  };
  return { interaction, calls, sent };
}

test("janela enviada: se o handler não respondeu (a tela já mudou), quem enviou recebe um aviso em vez de 'algo deu errado'", async () => {
  const quiet: ButtonHandler = { prefix: "jg", execute: async () => undefined, modal: async () => undefined };
  const answering: ButtonHandler = {
    prefix: "ok",
    execute: async () => undefined,
    async modal(interaction) {
      await interaction.deferUpdate();
    },
  };
  const client = fakeClient([quiet, answering, { prefix: "sem", execute: async () => undefined }]);
  const stale = submit("jg:u1:nickset");
  await run(client, stale.interaction);
  assert.deepEqual(stale.calls, ["reply"]);
  assert.equal(stale.sent[0], STALE_MODAL);
  const fine = submit("ok:u1:x");
  await run(client, fine.interaction);
  assert.deepEqual(fine.calls, ["deferUpdate"], "quem já respondeu não ganha aviso a mais");
  const none = submit("sem:u1");
  await run(client, none.interaction);
  assert.deepEqual(none.calls, ["reply"], "o handler sem janela também responde");
});

test("a tela foi trocada por outra no meio do clique (Unknown Message): avisa que mudou e não conta como erro", async () => {
  const unknown = (code: number) => new DiscordAPIError({ code, message: "x" }, code, 404, "PATCH", "https://discord.com", { body: undefined, files: undefined });
  const client = fakeClient([{ prefix: "some", execute: async (interaction) => { await interaction.deferUpdate(); throw unknown(10008); } }, { prefix: "erro", execute: async (interaction) => { await interaction.deferUpdate(); throw unknown(50035); } }]);
  const errors: string[] = [];
  client.container.logger.error = (text: string) => void errors.push(text);
  const texts = async (customId: string) => {
    const sent: { content?: string; components?: unknown }[] = [];
    await run(client, Object.assign(click(customId).interaction, { followUp: async (payload: never) => void sent.push(payload) }));
    return JSON.stringify(sent);
  };
  assert.ok((await texts("some:u1")).includes(STALE_SCREEN));
  assert.deepEqual(errors, []);
  assert.ok((await texts("erro:u1")).includes("Algo deu errado"));
  assert.equal(errors.length, 1);
});
