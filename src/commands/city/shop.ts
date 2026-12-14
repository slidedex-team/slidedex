import { ContainerBuilder } from "discord.js";
import { defineCommand, type CommandContext } from "../../core/commands/types.js";
import { REGIONS } from "../../domain/games.js";
import { BAG_ITEM_LIMIT, MARTS, martItems, premierBallBonus, sellPrice } from "../../modules/shop/catalog.js";
import { COLORS, errorNotice, notice, separator, text, v2 } from "../../modules/ui/v2.js";

const money = (value: number) => `₽${value.toLocaleString("pt-BR")}`;

function parseItemAndQuantity(args: string[]): { query: string; quantity: number } {
  const last = Number(args.at(-1));
  if (args.length > 1 && Number.isInteger(last) && last > 0) return { query: args.slice(0, -1).join(" "), quantity: last };
  return { query: args.join(" "), quantity: 1 };
}

async function requireTrainer({ message, prefix, container }: CommandContext) {
  const trainer = await container.trainers.find(message.author.id);
  if (!trainer) await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
  return trainer;
}

export const shop = defineCommand({
  name: "loja",
  description: "Mostra a Poké Mart da região do servidor.",
  aliases: ["mart", "shop", "pokemart"],
  async execute(context) {
    const { message, prefix, container } = context;
    const trainer = await requireTrainer(context);
    if (!trainer) return;
    const { region } = await container.guildSettings.get(message.guildId);
    const card = new ContainerBuilder()
      .setAccentColor(COLORS.neutral)
      .addTextDisplayComponents(text(`## 🏪 Poké Mart · ${REGIONS[region].label}`, "*Olá! Posso ajudar?*"));
    for (const section of MARTS[region]) {
      const lines = section.items.map((name) => {
        const item = container.gameData.item(name)!;
        return `${container.emojis.item(name, "▫️")} **${item.displayName}** · ${money(item.price)}`;
      });
      card.addSeparatorComponents(separator()).addTextDisplayComponents(text(`**${section.label}**`, ...lines));
    }
    card
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          `-# Seu dinheiro: ${money(trainer.money)} · \`${prefix}comprar <item> [qtd]\` · \`${prefix}vender <item> [qtd]\` (metade do preço) · comprando 10+ Poké Balls de uma vez você ganha 1 Premier Ball`,
        ),
      );
    await message.reply(v2(card));
  },
});

export const buy = defineCommand({
  name: "comprar",
  description: "Compra itens na Poké Mart.",
  aliases: ["buy"],
  usage: "<item> [quantidade]",
  async execute(context) {
    const { message, args, prefix, container } = context;
    const trainer = await requireTrainer(context);
    if (!trainer) return;
    const { query, quantity } = parseItemAndQuantity(args);
    const item = query ? container.gameData.item(query) : undefined;
    const { region } = await container.guildSettings.get(message.guildId);
    if (!item || !martItems(region).has(item.name)) {
      await message.reply(errorNotice(`${item ? `**${item.displayName}** não é vendido aqui.` : `Uso: \`${prefix}comprar <item> [quantidade]\`.`} Veja a \`${prefix}loja\`.`));
      return;
    }
    const owned = (await container.bag.get(trainer.userId))[item.name] ?? 0;
    const bonus = premierBallBonus(item.name, quantity);
    if (owned + quantity > BAG_ITEM_LIMIT) {
      await message.reply(errorNotice(`Você só pode carregar ${BAG_ITEM_LIMIT} de cada item (tem ${owned}).`));
      return;
    }
    const total = item.price * quantity;
    if (!(await container.trainers.spend(trainer.userId, total))) {
      await message.reply(errorNotice(`Você não tem dinheiro suficiente: custa ${money(total)} e você tem ${money(trainer.money)}.`));
      return;
    }
    await container.bag.add(trainer.userId, item.name, quantity);
    if (bonus) await container.bag.add(trainer.userId, "premier-ball", bonus);
    const emoji = container.emojis.item(item.name, "");
    await message.reply(
      notice(
        [
          `🛒 Você comprou ${quantity}× ${emoji} **${item.displayName}** por ${money(total)}.`,
          bonus ? `🎁 De brinde, você ganhou 1 ${container.emojis.item("premier-ball", "")} **Premier Ball**!` : null,
          `-# Dinheiro restante: ${money(trainer.money - total)}`,
        ]
          .filter(Boolean)
          .join("\n"),
        COLORS.success,
      ),
    );
  },
});

export const sell = defineCommand({
  name: "vender",
  description: "Vende itens da mochila pela metade do preço.",
  aliases: ["sell"],
  usage: "<item> [quantidade]",
  async execute(context) {
    const { message, args, prefix, container } = context;
    const trainer = await requireTrainer(context);
    if (!trainer) return;
    const { query, quantity } = parseItemAndQuantity(args);
    const item = query ? container.gameData.item(query) : undefined;
    if (!item) {
      await message.reply(errorNotice(`Uso: \`${prefix}vender <item> [quantidade]\`.`));
      return;
    }
    const unit = sellPrice(item.price);
    if (item.pocket === "key-items" || unit <= 0) {
      await message.reply(errorNotice(`Não dá para vender **${item.displayName}**.`));
      return;
    }
    if (!(await container.bag.take(trainer.userId, item.name, quantity))) {
      await message.reply(errorNotice(`Você não tem ${quantity}× **${item.displayName}**.`));
      return;
    }
    const total = unit * quantity;
    await container.trainers.earn(trainer.userId, total);
    await message.reply(notice(`💰 Você vendeu ${quantity}× ${container.emojis.item(item.name, "")} **${item.displayName}** por ${money(total)}.`, COLORS.success));
  },
});
