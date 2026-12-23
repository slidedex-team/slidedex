import { continueScript, formatText, setFlag, type MapEntry, type ScriptHost } from "../script.js";
import type { CampaignState, ScriptPause, SecretBase } from "../state.js";
import type { World } from "../world.js";
import { currentBaseIndex, ownerType, playerBase } from "./secretBase.js";

/** As Secret Bases dos outros treinadores (secret_base.c): a mistura de registros, que no bot é com quem está no servidor, e o registro do PC. */

export type RegistryPause = Extract<ScriptPause, { kind: "registry" }>;

/** SECRET_BASES_COUNT, contando a do jogador. */
const SECRET_BASES_COUNT = 20;
const MAX_REGISTERED = 10;

/**
 * SaveRecordMixBases: cada treinador tem uma base só, a mais nova; as registradas entram primeiro, e em cada lugar do
 * mapa cabe uma (a do jogador ganha sempre). Uma base registrada só some se o dono a mudou de lugar; as outras saem
 * quando o dono fica sem base ou não é deste servidor.
 */
export function mixSecretBases(state: CampaignState, friends: readonly SecretBase[]): void {
  const own = playerBase(state);
  const known = (state.secretBases ?? []).slice(1).filter((base) => base?.id);
  const knownBy = new Map(known.map((base) => [base.userId, base]));
  const incoming = friends.map((friend): SecretBase => {
    const before = knownBy.get(friend.userId);
    return { ...friend, ...(before?.registered ? { registered: true } : {}), ...(before?.battled ? { battled: true } : {}) };
  });
  const present = new Set(friends.map((friend) => friend.userId));
  const kept = known.filter((base) => base.registered && !present.has(base.userId));
  const bases: SecretBase[] = [];
  for (const base of [...incoming.filter((entry) => entry.registered), ...kept, ...incoming.filter((entry) => !entry.registered)]) {
    if (bases.length >= SECRET_BASES_COUNT - 1) break;
    if (base.id && base.id !== own.id && !bases.some((entry) => entry.id === base.id)) bases.push(base);
  }
  state.secretBases = [own, ...bases];
}

/** As registradas, com a posição em secretBases. */
export const registeredBases = (state: CampaignState): { index: number; base: SecretBase }[] => (state.secretBases ?? []).flatMap((base, index) => (index && base?.registered ? [{ index, base }] : []));

/** GetSecretBaseName */
export const baseName = (base: SecretBase): string => "Base de " + base.name;

/** O mapa em que fica a entrada da base. */
export const entranceMapOf = (world: World, base: SecretBase): string => Object.values(world.maps).find((map) => map.bgs.some((bg) => bg.secretBase === base.id))?.id ?? "";

/** GetCurSecretBaseRegistrationValidity: 1 já está registrada, 2 não cabe mais. */
export function registrationValidity(state: CampaignState): number {
  if (state.secretBases?.[currentBaseIndex(state)]?.registered) return 1;
  return registeredBases(state).length >= MAX_REGISTERED ? 2 : 0;
}

export function toggleRegistry(state: CampaignState): void {
  const base = state.secretBases?.[currentBaseIndex(state)];
  if (!base) return;
  if (base.registered) delete base.registered;
  else base.registered = true;
  setFlag(state, "FLAG_SECRET_BASE_REGISTRY_ENABLED");
}

/** gBattleResources->secretBase: o dono da base em que o jogador está, e o que ele diz ao perder (GetSecretBaseTrainerLoseText). */
export function secretBaseOwner(host: ScriptHost): { owner: { userId: string; name: string; type: number }; defeat: string } | undefined {
  const base = host.state.secretBases?.[currentBaseIndex(host.state)];
  if (!base?.userId) return undefined;
  const type = ownerType(base);
  return { owner: { userId: base.userId, name: base.name, type }, defeat: formatText(host, host.world.texts["SecretBase_Text_Trainer" + type + "Defeated"] ?? "") };
}

/** GoToSecretBasePCRegisterMenu: de volta ao menu do PC da própria base ou ao da base visitada. */
export const registryExit = (state: CampaignState) => [{ label: currentBaseIndex(state) ? "SecretBase_EventScript_ShowRegisterMenu" : "SecretBase_EventScript_PCCancel", pc: 0 }];

/** A fala do registro agora. */
export function registryText(host: ScriptHost, pause: RegistryPause): string | undefined {
  return pause.text ? formatText(host, host.world.texts[pause.text] ?? "") : undefined;
}

/** Um botão do registro. */
export async function registryInput(host: ScriptHost, pause: RegistryPause, op: string, arg: string | undefined, entry: MapEntry): Promise<void> {
  const { state } = host;
  const chosen = pause.base === undefined ? undefined : state.secretBases?.[pause.base];
  if (pause.ask) {
    if (op !== "yes" && op !== "no") return;
    delete pause.ask;
    delete pause.text;
    delete pause.base;
    if (op === "yes" && chosen) {
      delete chosen.registered;
      pause.text = "gText_RegisteredDataDeleted";
    }
    return;
  }
  delete pause.text;
  if (op === "pick" && registeredBases(state).some((row) => row.index === Number(arg))) pause.base = Number(arg);
  else if (op === "delete" && chosen) {
    state.strVars.STR_VAR_1 = baseName(chosen);
    Object.assign(pause, { ask: true, text: "gText_OkayToDeleteFromRegistry" });
  } else if (op === "back") {
    if (chosen) delete pause.base;
    else {
      state.script!.stack = registryExit(state);
      await continueScript(host, entry);
    }
  }
}
