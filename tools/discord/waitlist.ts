import { readFile } from "node:fs/promises";
import path from "node:path";
import { REST, Routes, type APIMessage } from "discord.js";
import { announcementCard } from "../../src/modules/waitlist/card.js";
import { EmojiRegistry } from "../../src/modules/emojis/EmojiRegistry.js";
import { installPixelEmojis } from "../../src/modules/emojis/pixel.js";
import { GameData } from "../../src/modules/gamedata/GameData.js";

/**
 * Manda o anúncio do lançamento, com o trailer e o botão da waitlist, num canal:
 * npx tsx tools/discord/waitlist.ts <canal> <vídeo> [total que já está na waitlist]
 */
const [channel, video, total] = process.argv.slice(2);
const token = process.env.DISCORD_BOT_TOKEN;
if (!channel || !video || !token) throw new Error("Uso: DISCORD_BOT_TOKEN=… npx tsx tools/discord/waitlist.ts <canal> <vídeo> [total]");

const emojis = await EmojiRegistry.load();
const rest = new REST({ version: "10", timeout: 180_000 }).setToken(token);
installPixelEmojis(rest, (emoji) => emojis.pixel(emoji));
const name = path.basename(video);
const card = announcementCard({ gameData: await GameData.load(), emojis }, { videoUrl: "attachment://" + name, siteUrl: "https://slidedex.site", total: Number(total) || 0 });
const message = (await rest.post(Routes.channelMessages(channel), {
  body: { components: card.components.map((component) => component.toJSON()), flags: card.flags, allowed_mentions: { parse: [] } },
  files: [{ name, data: await readFile(video), contentType: "video/mp4" }],
})) as APIMessage;
console.log("Mensagem " + message.id + " enviada no canal " + message.channel_id);
