import { Fragment, type ReactNode } from "react";
import { emojiPieces as pieces, emojiSrc } from "../emoji.js";

export { emojiHtml, emojiSrc } from "../emoji.js";

/** Um texto com os emojis em pixel. */
export function EmojiText({ text }: { text: string }): ReactNode {
  return (
    <>
      {pieces(text).map((piece, index) =>
        typeof piece === "string" ? <Fragment key={index}>{piece}</Fragment> : <img key={index} className="px-emo" src={emojiSrc(piece.emoji)} alt={piece.emoji} draggable={false} />,
      )}
    </>
  );
}

/** O mesmo para quem monta o DOM na mão (o mapa): o texto e as imagens, para pôr num elemento. */
export function emojiNodes(text: string): (string | HTMLImageElement)[] {
  return pieces(text).map((piece) => {
    if (typeof piece === "string") return piece;
    const img = document.createElement("img");
    img.className = "px-emo";
    img.src = emojiSrc(piece.emoji);
    img.alt = piece.emoji;
    img.draggable = false;
    return img;
  });
}
