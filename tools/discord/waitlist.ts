import { readFile } from "node:fs/promises";
import path from "node:path";
import { REST, Routes, type APIMessage } from "discord.js";
import { announcementCard } from "../../src/modules/waitlist/card.js";
import { EmojiRegistry } from "../../src/modules/emojis/EmojiRegistry.js";
import { installPixelEmojis } from "../../src/modules/emojis/pixel.js";

/**
 * Manda o anúncio do lançamento, com o trailer e o botão da waitlist, num canal:
 * npx tsx tools/discord/waitlist.ts <canal> <vídeo> [total que já está na waitlist]
 *
 * O vídeo é o endereço dele no site (https://slidedex.site/trailer/<nome>.mp4, em 1080p em qualquer servidor) ou um arquivo,
 * que vai como anexo e tem o limite de tamanho do servidor (10 MB sem boost).
 */
const [channel, video, total] = process.argv.slice(2);
const token = process.env.DISCORD_BOT_TOKEN;
if (!channel || !video || !token) throw new Error("Uso: DISCORD_BOT_TOKEN=… npx tsx tools/discord/waitlist.ts <canal> <vídeo> [total]");

const hosted = video.startsWith("https://");
const name = path.basename(video);
const rest = new REST({ version: "10", timeout: 180_000 }).setToken(token);
const emojis = await EmojiRegistry.load();
installPixelEmojis(rest, (emoji) => emojis.pixel(emoji));
const card = announcementCard({ videoUrl: hosted ? video : "attachment://" + name, siteUrl: "https://slidedex.site", total: Number(total) || 0 });
const message = (await rest.post(Routes.channelMessages(channel), {
  body: { components: card.components.map((component) => component.toJSON()), flags: card.flags, allowed_mentions: { parse: [] } },
  ...(hosted ? {} : { files: [{ name, data: await readFile(video), contentType: "video/mp4" }] }),
})) as APIMessage;
console.log("Mensagem " + message.id + " enviada no canal " + message.channel_id);
