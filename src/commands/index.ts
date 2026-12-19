import type { Command } from "../core/commands/types.js";
import type { ButtonHandler } from "../core/interactions/types.js";
import bag, { bagButton, bagCloseButton, bagGiveButton, bagItemSelect, bagPickSelect, bagUseButton } from "./bag/bag.js";
import { teachyTvButton } from "./bag/teachyTv.js";
import { mailButton } from "./bag/mail.js";
import { fameCheckerButton } from "./bag/fameChecker.js";
import { townMapButton } from "../modules/region-map-render/townMap.js";
import battle, { battleButton, battleItemSelect } from "./battle/battle.js";
import { multiBattleButton } from "./battle/colosseum.js";
import { challengeButton } from "./battle/challenge.js";
import { minigameButton } from "./game/minigame.js";
import { unionChatButton } from "./game/unionChat.js";
import play, { playButton } from "./game/play.js";
import journey from "./game/journey.js";
import pokedex, { pokedexButton } from "./pokemon/pokedex.js";
import party, { heldItemButton, partyActionButton, partyButton, summaryButton } from "./pokemon/party.js";
import { bagSelectMenu, evolutionReplayButton, evolveButton, learnButton, useButton, useCancelButton, useCursorButton, useSelectMenu } from "./bag/use.js";
import profile, { trainerCardButton } from "./trainer/profile.js";
import register from "./trainer/register.js";
import ranking, { rankingButton } from "./trainer/ranking.js";
import chat from "./trainer/chat.js";
import missions from "./trainer/missions.js";
import achievements, { achievementsButton } from "./trainer/achievements.js";
import { chatWildButton } from "../modules/chat/wild.js";
import { helpButton } from "../modules/help/index.js";
import { clockButton, registerGenderButton } from "../modules/registration/flow.js";
import clock from "./trainer/clock.js";
import { tradeButton } from "./trade/trade.js";
import { createHelpButton, createHelpCommand, type CommandSection } from "./general/help.js";
import site from "./general/site.js";
import admin from "./admin/admin.js";
import evento, { eventButton } from "./admin/evento.js";
import { mysteryGiftButton } from "../modules/mysteryGift/player.js";
import { playSlash } from "./game/playSlash.js";
import { adminSlash, eventSlash } from "./admin/adminSlash.js";

// os comandos de barra do .jogar e dos comandos do dono ficam em arquivos próprios
play.slash ??= playSlash;
admin.slash ??= adminSlash;
evento.slash ??= eventSlash;

export function buildCommandSections(): CommandSection[] {
  const sections: CommandSection[] = [
    { title: "Jogo", commands: [play, journey] },
    { title: "Treinador", commands: [register, profile, clock, ranking, chat, missions, achievements] },
    { title: "Pokémon", commands: [pokedex, party] },
    { title: "Batalha", commands: [battle] },
    { title: "Mochila", commands: [bag] },
  ];
  sections.push({ title: "Geral", commands: [site, createHelpCommand(() => sections, () => [admin, evento])] });
  return sections;
}

export function buildCommands(): Command[] {
  // o .adm fica fora da ajuda: só o dono do bot usa
  return [...buildCommandSections().flatMap((section) => section.commands), admin, evento];
}

export function buildButtons(): ButtonHandler[] {
  return [registerGenderButton, clockButton, trainerCardButton, summaryButton, partyButton, partyActionButton, heldItemButton, pokedexButton, bagButton, bagCloseButton, bagGiveButton, bagPickSelect, bagItemSelect, bagUseButton, playButton, battleButton, battleItemSelect, bagSelectMenu, useButton, useCursorButton, useCancelButton, useSelectMenu, learnButton, evolveButton, evolutionReplayButton, tradeButton, teachyTvButton, fameCheckerButton, townMapButton, mailButton, rankingButton, multiBattleButton, challengeButton, minigameButton, unionChatButton, chatWildButton, achievementsButton, helpButton, eventButton, mysteryGiftButton, createHelpButton(buildCommandSections, () => [admin, evento])];
}
