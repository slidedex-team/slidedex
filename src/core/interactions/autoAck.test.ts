import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { autoAcknowledge } from "./autoAck.js";
import type { ComponentInteraction } from "./types.js";
import { until } from "../../testing/until.js";

function fakeInteraction() {
  const calls: string[] = [];
  const interaction = {
    deferred: false,
    replied: false,
    async reply() {
      calls.push("reply");
      this.replied = true;
    },
    async update() {
      calls.push("update");
      this.replied = true;
    },
    async deferUpdate() {
      calls.push("deferUpdate");
      await sleep(5);
      this.deferred = true;
    },
    async showModal() {
      calls.push("showModal");
    },
    async editReply() {
      calls.push("editReply");
    },
    async followUp() {
      calls.push("followUp");
    },
  };
  return { interaction: interaction as unknown as ComponentInteraction, calls };
}

test("resposta rápida passa direto, sem reservar nada", async () => {
  const { interaction, calls } = fakeInteraction();
  const stop = autoAcknowledge(interaction, undefined, 20);
  await interaction.update({});
  await sleep(40);
  stop();
  assert.deepEqual(calls, ["update"]);
});

test("handler lento: o bot reserva a resposta e o que vem depois vira editReply/followUp", async () => {
  const { interaction, calls } = fakeInteraction();
  let warned = false;
  const stop = autoAcknowledge(interaction, () => (warned = true), 20);
  await until(() => warned);
  await interaction.deferUpdate();
  await interaction.update({});
  await interaction.reply({});
  stop();
  assert.ok(warned);
  assert.deepEqual(calls, ["deferUpdate", "editReply", "followUp"]);
});

test("resposta já a caminho quando o tempo acaba não é reservada de novo", async () => {
  const { interaction, calls } = fakeInteraction();
  const stop = autoAcknowledge(interaction, undefined, 1);
  const pending = interaction.deferUpdate();
  await sleep(20);
  await pending;
  await interaction.editReply({});
  stop();
  assert.deepEqual(calls, ["deferUpdate", "editReply"]);
});
