import { defineCommand } from "../../core/commands/types.js";

export default defineCommand({
  name: "ping",
  description: "Mostra a latência do bot.",
  async execute({ message }) {
    const reply = await message.reply("Pong!");
    await reply.edit(`Pong! ${reply.createdTimestamp - message.createdTimestamp}ms (gateway ${message.client.ws.ping}ms)`);
  },
});
