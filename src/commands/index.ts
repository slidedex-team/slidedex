import type { Command } from "../core/commands/types.js";
import type { ButtonHandler } from "../core/interactions/types.js";
import { starterButton } from "../modules/trainers/starters.js";
import config from "./admin/config.js";
import forceSpawn from "./admin/forceSpawn.js";
import give from "./admin/give.js";
import npc, { npcSpawnButton } from "./admin/npc.js";
import bag, { bagButton } from "./bag/bag.js";
import battle, { battleButton, battleItemSelect, battleStartButton } from "./battle/battle.js";
import multi, { multiBattleButton } from "./battle/multi.js";
import center from "./city/center.js";
import info, { summaryButton } from "./pokemon/info.js";
import pokemon, { pokemonListButton } from "./pokemon/pokemon.js";
import party, { partyButton } from "./pokemon/party.js";
import select from "./pokemon/select.js";
import { buy, sell, shop } from "./city/shop.js";
import use, { bagSelectMenu, evolveButton, learnButton, useButton, useCursorButton, useSelectMenu } from "./bag/use.js";
import profile, { trainerCardButton } from "./trainer/profile.js";
import register from "./trainer/register.js";
import { clockButton, registerGenderButton } from "../modules/registration/flow.js";
import clock from "./trainer/clock.js";
import { createHelpCommand, type CommandSection } from "./general/help.js";
import ping from "./general/ping.js";
import dex from "./pokedex/dex.js";
import item from "./pokedex/item.js";
import move from "./pokedex/move.js";
import sprite from "./pokedex/sprite.js";

export function buildCommandSections(): CommandSection[] {
  const sections: CommandSection[] = [
    { title: "Treinador", commands: [register, profile, clock] },
    { title: "Pokémon", commands: [pokemon, info, select, party] },
    { title: "Batalha", commands: [battle, multi] },
    { title: "Mochila", commands: [bag, use] },
    { title: "Cidade", commands: [center, shop, buy, sell] },
    { title: "Pokédex", commands: [dex, sprite, move, item] },
    { title: "Administração", commands: [config, forceSpawn, give, npc] },
  ];
  sections.push({ title: "Geral", commands: [createHelpCommand(() => sections), ping] });
  return sections;
}

export function buildCommands(): Command[] {
  return buildCommandSections().flatMap((section) => section.commands);
}

export function buildButtons(): ButtonHandler[] {
  return [registerGenderButton, clockButton, trainerCardButton, summaryButton, partyButton, starterButton, pokemonListButton, bagButton, battleStartButton, battleButton, battleItemSelect, multiBattleButton, bagSelectMenu, useButton, useCursorButton, useSelectMenu, learnButton, evolveButton, npcSpawnButton];
}
