import { photoUrl, spriteOf } from "../account.js";
import { boot } from "../boot.js";

/** As imagens do jogo: todas com versão na URL (o Cloudflare guarda até o 404 por 31 dias) e em pixels nítidos. */
export const pokemonImg = (slug: string, kind = "front") => "/img/pokemon/" + slug + "/" + kind + ".png?v=" + boot.config.img;
export const itemImg = (slug: string) => "/img/item/" + slug + ".png?v=" + boot.config.img;

/** O Pokémon (frente, costas, brilhante, animado do Emerald ou o ícone pequeno). */
export function PokemonSprite({ slug, kind = "front", size = 96, alt = "", className = "", lazy = true }: { slug: string; kind?: string; size?: number; alt?: string; className?: string; lazy?: boolean }) {
  return <img className={"px " + className} src={pokemonImg(slug, kind)} alt={alt} width={size} height={size} loading={lazy ? "lazy" : undefined} decoding="async" />;
}

/** O ícone do item da mochila. */
export function ItemIcon({ slug, size = 24, alt = "", className = "" }: { slug: string; size?: number; alt?: string; className?: string }) {
  return <img className={"px " + className} src={itemImg(slug)} alt={alt} width={size} height={size} loading="lazy" decoding="async" />;
}

/** A cabeça do boneco do mapa num círculo (com o visual escolhido no site). */
export function Avatar({ player, size = 36, className = "" }: { player: { menina: boolean; visual?: string; regiao?: string; online?: boolean }; size?: number; className?: string }) {
  return <span className={"av" + (player.online ? " on" : "") + (className ? " " + className : "")} aria-hidden="true" style={{ backgroundImage: "url(" + spriteOf(player.menina, "down", player.visual, player.regiao) + ")", ["--s" as string]: size + "px" }} />;
}

/** A foto de frente do cartão de treinador. */
export function TrainerPhoto({ player, size = 96, className = "" }: { player: { menina: boolean; foto?: string }; size?: number; className?: string }) {
  return <img className={"px " + className} src={photoUrl(player)} alt="" width={size} height={size} />;
}
