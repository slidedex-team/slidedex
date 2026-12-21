import type { RegionId, SpriteVersionGroup } from "../../domain/games.js";

export interface MartSection {
  label: string;
  items: string[];
}

export const BAG_ITEM_LIMIT = 999;

export const MARTS: Record<RegionId, MartSection[]> = {
  kanto: [
    { label: "Poké Balls", items: ["poke-ball", "great-ball", "ultra-ball"] },
    {
      label: "Remédios",
      items: ["potion", "super-potion", "hyper-potion", "max-potion", "full-restore", "revive", "antidote", "paralyze-heal", "awakening", "burn-heal", "ice-heal", "full-heal"],
    },
    { label: "Bebidas (máquina do terraço)", items: ["fresh-water", "soda-pop", "lemonade"] },
    { label: "Itens de batalha", items: ["x-attack", "x-defense", "x-speed", "x-sp-atk", "x-accuracy", "guard-spec", "dire-hit", "poke-doll"] },
    { label: "Vitaminas", items: ["hp-up", "protein", "iron", "calcium", "zinc", "carbos"] },
    { label: "Pedras evolutivas", items: ["fire-stone", "thunder-stone", "water-stone", "leaf-stone"] },
  ],
  hoenn: [
    { label: "Poké Balls", items: ["poke-ball", "great-ball", "ultra-ball", "net-ball", "nest-ball", "dive-ball", "repeat-ball", "timer-ball"] },
    {
      label: "Remédios",
      items: ["potion", "super-potion", "hyper-potion", "max-potion", "full-restore", "revive", "antidote", "paralyze-heal", "awakening", "burn-heal", "ice-heal", "full-heal"],
    },
    { label: "Ervas (Lavaridge)", items: ["energy-powder", "energy-root", "heal-powder", "revival-herb"] },
    { label: "Bebidas (máquina do terraço)", items: ["fresh-water", "soda-pop", "lemonade"] },
    { label: "Itens de batalha", items: ["x-attack", "x-defense", "x-speed", "x-sp-atk", "x-accuracy", "guard-spec", "dire-hit", "fluffy-tail"] },
    { label: "Vitaminas", items: ["hp-up", "protein", "iron", "calcium", "zinc", "carbos"] },
  ],
};

export function martItems(region: RegionId): Set<string> {
  return new Set(MARTS[region].flatMap((section) => section.items));
}

export function sellPrice(price: number): number {
  return Math.floor(price / 2);
}

/**
 * Ruby/Sapphire/Emerald: 10 ou mais Poké Balls numa compra ganham uma Premier Ball (Task_ReturnToItemListAfterItemPurchase,
 * pokeemerald shop.c:1153). O FireRed/LeafGreen não tem esse brinde (BuyMenuSubtractMoney, pokefirered shop.c:995).
 */
export function premierBallBonus(versionGroup: SpriteVersionGroup, item: string, quantity: number): number {
  if (versionGroup === "firered-leafgreen") return 0;
  return item === "poke-ball" && quantity >= 10 ? 1 : 0;
}
