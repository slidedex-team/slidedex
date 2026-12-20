import { EMOJI_SEQUENCE, isPixelEmoji, pixelEmojiName } from "../../modules/emojis/pixel.js";

/**
 * Os emojis em pixel no site (os mesmos do bot): cada emoji do texto vira a imagem do app emoji
 * (/img/emoji/<nome>.png), do tamanho da letra e sem borrar. Sem a imagem, o navegador mostra o emoji de antes (alt).
 */
export const emojiSrc = (emoji: string) => "/img/emoji/" + pixelEmojiName(emoji) + ".png";

/** O texto em pedaços: os trechos de texto e os emojis. */
export function emojiPieces(text: string): (string | { emoji: string })[] {
  const out: (string | { emoji: string })[] = [];
  let last = 0;
  for (const match of text.matchAll(EMOJI_SEQUENCE)) {
    if (!isPixelEmoji(match[0])) continue;
    if (match.index! > last) out.push(text.slice(last, match.index));
    out.push({ emoji: match[0] });
    last = match.index! + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** O mesmo num HTML já pronto (o texto do Acontecendo): os emojis ficam fora das tags. */
export function emojiHtml(html: string): string {
  return html.replace(EMOJI_SEQUENCE, (emoji) => (isPixelEmoji(emoji) ? '<img class="px-emo" src="' + emojiSrc(emoji) + '" alt="' + emoji + '" draggable="false">' : emoji));
}
