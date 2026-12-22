import { defineCommand } from "../../core/commands/types.js";
import { regionOf } from "../../db/saves.js";
import { REGIONS, type RegionId } from "../../domain/games.js";
import { switchRegion } from "../../modules/region/switch.js";
import { genderStep } from "../../modules/registration/flow.js";
import { COLORS, errorNotice, notice } from "../../modules/ui/v2.js";

const isRegion = (value: string): value is RegionId => Object.hasOwn(REGIONS, value);

export default defineCommand({
  name: "regiao",
  description: "Mostra em que região você está jogando e troca de uma para a outra. Cada região tem o seu próprio save.",
  aliases: ["região", "region"],
  usage: "[kanto|hoenn]",
  async execute({ message, args, prefix, container }) {
    const userId = message.author.id;
    // Hoenn em construção: para os outros o comando ainda não existe
    if (!container.permissions.isOwner(userId)) return;
    const wanted = args[0]?.trim().toLowerCase() ?? "";
    if (!isRegion(wanted)) {
      await message.reply(notice("🗺️ Você está jogando em **" + REGIONS[regionOf(userId)].label + "**. Para trocar, use `" + prefix + "regiao kanto` ou `" + prefix + "regiao hoenn`.", COLORS.brand));
      return;
    }
    const result = await switchRegion(container, userId, wanted);
    if ("error" in result) {
      await message.reply(errorNotice(result.error));
      return;
    }
    if (!result.started) {
      await message.reply(await genderStep(container, userId, message.author.username, result.region));
      return;
    }
    await message.reply(notice("🗺️ Agora você está em **" + REGIONS[result.region].label + "**. Use `" + prefix + "jogar` para continuar de onde parou.", COLORS.success));
  },
});
