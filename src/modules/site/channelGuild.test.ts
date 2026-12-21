import assert from "node:assert/strict";
import { test } from "node:test";
import { channelGuilds, type ChannelLookup } from "./channelGuild.js";

function discord(channels: Record<string, unknown>, cached: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const lookup: ChannelLookup = {
    cache: { get: (id) => cached[id] },
    async fetch(id) {
      calls.push(id);
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (!(id in channels)) throw new Error("Unknown Channel");
      return channels[id];
    },
  };
  return { lookup, calls };
}

test("servidor do canal: o cache do discord.js não vai à API", async () => {
  const { lookup, calls } = discord({}, { c1: { guildId: "g1" } });
  const guildOf = channelGuilds(async () => lookup);
  assert.equal(await guildOf("c1"), "g1");
  assert.deepEqual(calls, []);
});

test("servidor do canal: cada canal vai à API uma vez só, mesmo com o envio de todos ao mesmo tempo", async () => {
  const { lookup, calls } = discord({ t1: { guildId: "g1" }, dm: { recipientId: "u1" } });
  const guildOf = channelGuilds(async () => lookup);
  assert.deepEqual(await Promise.all([guildOf("t1"), guildOf("t1"), guildOf("t1"), guildOf("dm")]), ["g1", "g1", "g1", null]);
  assert.equal(await guildOf("t1"), "g1");
  assert.equal(await guildOf("dm"), null, "a DM não tem servidor");
  assert.deepEqual(calls.sort(), ["dm", "t1"]);
});

test("servidor do canal: o canal que falhou (apagado, sem acesso) só é buscado de novo depois de um tempo", async () => {
  const { lookup, calls } = discord({});
  let now = 0;
  const guildOf = channelGuilds(async () => lookup, 60_000, () => now);
  assert.equal(await guildOf("gone"), null);
  now = 59_999;
  assert.equal(await guildOf("gone"), null);
  assert.equal(calls.length, 1);
  now = 60_000;
  assert.equal(await guildOf("gone"), null);
  assert.equal(calls.length, 2);
});
