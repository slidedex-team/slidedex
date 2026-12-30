import type { Command } from "../core/commands/types.js";
import type { ButtonHandler } from "../core/interactions/types.js";
import bag, { bagButton, bagCloseButton, bagGiveButton, bagItemSelect, bagPickSelect, bagTossButton, bagUseButton } from "./bag/bag.js";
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
import region, { regionButton } from "./game/region.js";
import edition, { editionButton } from "./game/edition.js";
import pokedex, { pokedexButton } from "./pokemon/pokedex.js";
import party, { heldItemButton, partyActionButton, partyButton, summaryButton } from "./pokemon/party.js";
import exportPokemon, { exportButton } from "./pokemon/export.js";
import { bagSelectMenu, evolutionReplayButton, evolveButton, learnButton, learnOpenButton, useButton, useCancelButton, useCursorButton, useSelectMenu } from "./bag/use.js";
import profile, { trainerCardButton } from "./trainer/profile.js";
import register from "./trainer/register.js";
import ranking, { rankingButton } from "./trainer/ranking.js";
import season from "./trainer/season.js";
import guide from "./trainer/guide.js";
import tournament from "./trainer/tournament.js";
import chat from "./trainer/chat.js";
import missions from "./trainer/missions.js";
import events from "./trainer/events.js";
import achievements, { achievementsButton } from "./trainer/achievements.js";
import { hubButton, infoButton } from "./trainer/hub.js";
import { chatWildButton } from "../modules/chat/wild.js";
import { helpButton } from "../modules/help/index.js";
import { clockButton, registerGenderButton } from "../modules/registration/flow.js";
import clock from "./trainer/clock.js";
import status from "./trainer/status.js";
import { tradeButton } from "./trade/trade.js";
import { createHelpButton, createHelpCommand, IN_GAME, type CommandSection } from "./general/help.js";
import site from "./general/site.js";
import { createOakCommand } from "./general/oak.js";
import admin from "./admin/admin.js";
import evento, { eventButton } from "./admin/evento.js";
import teaser from "./admin/teaser.js";
import { mysteryGiftButton } from "../modules/mysteryGift/player.js";
import { waitlistButton } from "../modules/waitlist/card.js";
import { playSlash } from "./game/playSlash.js";
import { adminSlash, eventSlash } from "./admin/adminSlash.js";

// os comandos de barra do .jogar e dos comandos do dono ficam em arquivos próprios
play.slash ??= playSlash;
admin.slash ??= adminSlash;
evento.slash ??= eventSlash;

/** O Prof. Oak (uma instância só: os limites de perguntas ficam nela). Ele conhece os comandos e o que tem no jogo. */
const oak = createOakCommand({
  commands: () => buildCommands(),
  extra: () => IN_GAME.map((line) => ({ source: "ajuda", title: "Dentro do jogo (.jogar)", text: line.replace(/\*\*/g, "") })),
});

/** Os comandos do dono do bot: aparecem na ajuda só para ele. */
function ownerSections(): CommandSection[] {
  return [{ title: "Dono do bot", emoji: "🛠️", summary: "Só o dono do bot usa.", commands: [admin, evento, teaser] }];
}

export function buildCommandSections(): CommandSection[] {
  const sections: CommandSection[] = [
    { title: "Jogo", emoji: "🎮", summary: "Jogar, ver as versões, trocar de região, acompanhar a viagem e voltar para a batalha.", commands: [play, edition, region, journey, battle] },
    { title: "Pokémon e mochila", emoji: "🐾", summary: "A sua equipe, os efeitos valendo (Repel, veneno, ovos), a Pokédex, os itens e o arquivo .pk3 dos seus Pokémon.", commands: [party, status, pokedex, bag, exportPokemon] },
    { title: "Treinador", emoji: "🧢", summary: "O cartão, o que fazer agora, as missões e as conquistas, em abas na mesma mensagem. E o cadastro e o relógio.", commands: [register, guide, profile, clock, missions, achievements] },
  ];
  sections.push({ title: "Servidor", emoji: "🏆", summary: "O ranking, a temporada, o torneio, os eventos e a conversa, em abas na mesma mensagem. E o site, o Prof. Oak e esta ajuda.", commands: [ranking, season, tournament, events, chat, site, oak, createHelpCommand(() => sections, ownerSections)] });
  return sections;
}

export function buildCommands(): Command[] {
  // o .adm, o .evento e o .teaser ficam fora da ajuda: só o dono do bot usa
  return [...buildCommandSections().flatMap((section) => section.commands), admin, evento, teaser];
}

export function buildButtons(): ButtonHandler[] {
  return [registerGenderButton, clockButton, trainerCardButton, summaryButton, partyButton, partyActionButton, heldItemButton, exportButton, pokedexButton, bagButton, bagCloseButton, bagGiveButton, bagPickSelect, bagItemSelect, bagUseButton, bagTossButton, playButton, battleButton, battleItemSelect, bagSelectMenu, useButton, useCursorButton, useCancelButton, useSelectMenu, learnButton, learnOpenButton, evolveButton, evolutionReplayButton, tradeButton, teachyTvButton, fameCheckerButton, townMapButton, mailButton, rankingButton, multiBattleButton, challengeButton, minigameButton, unionChatButton, chatWildButton, achievementsButton, hubButton, infoButton, helpButton, eventButton, mysteryGiftButton, waitlistButton, regionButton, editionButton, createHelpButton(buildCommandSections, ownerSections)];
}
