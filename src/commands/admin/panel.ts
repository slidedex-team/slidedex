import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { discordId, gameOf, regionOf } from "../../db/saves.js";
import { EDITIONS } from "../../domain/games.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { MAX_LEVEL, type PokemonInstance } from "../../domain/pokemon/types.js";
import { decideAccess, inviteCommand } from "../../modules/access/commands.js";
import { withCampaignLock } from "../../modules/campaign/lock.js";
import { mapLabel } from "../../modules/campaign/world.js";
import { giftsOf, sendGift, type GiftContent } from "../../modules/gifts/gifts.js";
import { botItemNote, giveBotItem } from "../../modules/items/bagSpace.js";
import { GLOBAL } from "../../modules/moderation/moderation.js";
import { adminLog, noteAdmin, plainLine } from "../../modules/ops/adminLog.js";
import { BROADCAST_MAX, broadcastTargets, changeBroadcast, lastBroadcast, sendBroadcast } from "../../modules/ops/broadcast.js";
import { healthData } from "../../modules/ops/health.js";
import { memorySnapshot } from "../../modules/ops/memory.js";
import { PAUSABLE, type Pausable } from "../../modules/ops/pause.js";
import { usageData } from "../../modules/usage/report.js";
import { usageLabel } from "../../modules/usage/tracker.js";
import { refreshAnnouncements } from "../../modules/waitlist/card.js";
import { LAUNCH_AT, leaveWaitlist, waitlistEntries, waitlistPeople, waitlistTotal } from "../../modules/waitlist/waitlist.js";
import { confirm, durationOf, identity, money, NeedsYes, people, personId, readable, refuse, Refused, untilNote, whole, words, type Answer, type Desk, type Input } from "./desk.js";
import { backupTime, compareSave, restoreSave } from "./ops.js";
import { EVENT_ACTIONS, EVENT_READS } from "./panelEvents.js";
import { SERVER_ACTIONS, SERVER_READS } from "./panelServer.js";
import { releasePlayer } from "./release.js";
import { resetPlan, runReset } from "./reset.js";
import { givePokemonBack, takenFrom, takePokemon } from "./takePokemon.js";

/**
 * O painel dos donos no site (/admin): as leituras de cada aba e o que cada botão faz. O site só repassa; quem confere
 * se é dono, se o pedido faz sentido e se foi confirmado é o bot, aqui.
 */
const PAGE = 24;
const MAX_MONEY = 999_999;
const GIFT_PEOPLE = 25;
const GIFT_ITEMS = 10;

const monView = ({ gameData }: Container, data: PokemonInstance) => {
  const species = gameData.species(data.species);
  return { slug: species?.name ?? "", nome: data.isEgg ? "Ovo" : (species?.displayName ?? "?"), nivel: data.level, ...(data.nickname && !data.isEgg ? { apelido: data.nickname } : {}), ...(data.shiny ? { shiny: true } : {}), ...(data.isEgg ? { ovo: true } : {}) };
};

async function home({ container, client, now }: Desk) {
  const [health, registered, hoenn, waitlist] = await Promise.all([
    healthData(container, client, fetch, now),
    container.trainers.ids(),
    container.access?.hoennOpen(),
    waitlistEntries(container),
  ]);
  const { pauses, lastBackup, last, ...parts } = health;
  return {
    saude: { ...parts, ...(last ? { ultimoErro: { em: last.at, texto: plainLine(last.line).slice(0, 200) } } : {}), ...(lastBackup ? { backup: lastBackup.getTime() } : {}), memoria: memorySnapshot().rssMb, limite: container.config.memoryLimitMb },
    pausas: Object.entries(PAUSABLE).map(([id, { label, what }]) => {
      const pause = pauses?.get(id as Pausable);
      return { id, nome: label, para: what, ...(pause ? { pausado: { ...(pause.until ? { ate: pause.until } : {}), ...(pause.reason ? { motivo: pause.reason } : {}) } } : {}) };
    }),
    hoenn: Boolean(hoenn),
    fila: waitlist.length,
    cadastrados: new Set(registered.map(discordId)).size,
  };
}

/** Quem usou e o que mais usaram nos últimos dias (o .adm uso). */
async function usage({ container, now }: Desk, input: Input) {
  const data = (await usageData(container, input.dias === undefined ? 14 : whole(input.dias, 1, 90, "O período"), now)) ?? refuse("A contagem de uso está desligada neste bot.");
  const top = (rows: { key: string; count: number }[]) => rows.slice(0, 15).map(({ key, count }) => ({ nome: plainLine(usageLabel(key, container.config.discord.prefix)).replace(/^Site: /, ""), vezes: count }));
  return {
    dias: data.byDay.map(({ day, users }) => ({ dia: day, pessoas: users })),
    hoje: data.today,
    media: data.average,
    diferentes: data.distinct,
    conversa: data.chat,
    comandos: top(data.commands),
    botoes: top(data.buttons),
    site: top(data.site),
    nunca: data.unused.map((name) => container.config.discord.prefix + name),
  };
}

async function player({ container, client, now }: Desk, input: Input) {
  const id = personId(input.id);
  const [who, trainer, row, ban, gifts, waitlist] = await Promise.all([identity(client, id), container.trainers.find(id), container.access?.get(id), container.moderation?.banOf(id, null, now), giftsOf(container.rooms, id), container.rooms ? waitlistPeople(container, container.rooms) : ([] as string[])]);
  const access = { ...who, dono: container.permissions.isOwner(id), ...(row ? { acesso: row.status, ...(row.number ? { inscricao: row.number } : {}), ...(row.reason ? { motivo: row.reason } : {}) } : {}), ...(ban ? { banido: { ...(ban.until ? { ate: ban.until } : {}), ...(ban.reason ? { motivo: ban.reason } : {}) } } : {}), presentes: gifts.length, naWaitlist: waitlist.includes(id) };
  if (!trainer) return { ...access, joga: false };
  const page = input.pagina === undefined ? 0 : whole(input.pagina, 0, 1000, "A página");
  const [campaign, badges, party, pokemon, taken, bag, backups] = await Promise.all([
    container.campaigns.get(id),
    container.campaigns.badges(id),
    container.game.party(id),
    container.pokemon.page(id, page, PAGE),
    takenFrom(container, id),
    container.bag.get(id),
    container.backups?.names() ?? [],
  ]);
  const edition = campaign?.state.edition;
  return {
    ...access,
    joga: true,
    dinheiro: trainer.money,
    regiao: regionOf(id),
    ...(edition ? { versao: "Pokémon " + EDITIONS[edition].label } : {}),
    ...(campaign ? { lugar: mapLabel(campaign.state.map, trainer.gender === "female"), visto: campaign.updatedAt.getTime() } : {}),
    insignias: badges.filter(Boolean).length,
    equipe: party.map((owned) => ({ numero: owned.index, ...monView(container, owned.data) })),
    pokemon: { total: pokemon.total, pagina: page, paginas: Math.max(1, Math.ceil(pokemon.total / PAGE)), lista: pokemon.items.map((owned) => ({ numero: owned.index, equipe: owned.partySlot !== null, desde: owned.caughtAt.getTime(), ...monView(container, owned.data) })) },
    tirados: taken.slice(0, 20).map((entry) => ({ numero: entry.index, em: entry.at, ...monView(container, entry.data) })),
    mochila: Object.entries(bag).filter(([, quantity]) => quantity > 0).map(([slug, quantidade]) => ({ slug, nome: container.gameData.item(slug)?.displayName ?? slug, quantidade })),
    backups: backups.map((nome) => ({ nome, em: backupTime(nome) })),
  };
}

async function access({ container, client, now }: Desk) {
  const list = container.access ?? refuse("A lista de acesso está desligada neste bot.");
  const [rows, joined, open, hoenn, invite, playing, counted] = await Promise.all([list.list(), waitlistEntries(container), list.isOpen(), list.hoennOpen(), list.invite(), container.trainers.ids(), container.rooms ? waitlistTotal(container.rooms) : 0]);
  const started = new Set(playing.map(discordId));
  const view = async ({ userId, at, row }: { userId: string; at?: number | undefined; row?: (typeof rows)[number] }) => ({ ...(await identity(client, userId)), ...(row?.number ? { inscricao: row.number } : {}), ...(at ? { em: at } : {}), ...(row?.reason ? { motivo: row.reason } : {}), joga: started.has(userId), situacao: row?.status ?? "waiting" });
  const among = (statuses: string[]) => rows.filter((row) => statuses.includes(row.status));
  const of = (limit: number, ...statuses: string[]) => Promise.all(among(statuses).slice(0, limit).map((row) => view({ userId: row.userId, at: row.requestedAt?.getTime(), row })));
  const [fila, liberados, fora] = await Promise.all([Promise.all(joined.slice(0, 500).map(view)), of(200, "allowed"), of(100, "refused", "removed")]);
  return { portas: open, fixas: list.forcedOpen, hoenn, ...(invite ? { convite: invite } : {}), fila, liberados, fora, totais: { fila: joined.length, liberados: among(["allowed"]).length, fora: among(["refused", "removed"]).length }, anuncio: counted, zerar: now < LAUNCH_AT };
}

async function news({ container, client }: Desk) {
  const [targets, last] = await Promise.all([broadcastTargets(client, container), lastBroadcast(container)]);
  return { servidores: targets.channels.length, sem: targets.without, limite: BROADCAST_MAX, ...(last ? { ultimo: { texto: last.text, em: last.at, canais: last.messages.length } } : {}) };
}

async function history({ container, client }: Desk) {
  const entries = (await adminLog(container)).slice(0, 100);
  const names = new Map<string, string>();
  for (const id of new Set(entries.map((entry) => entry.by))) names.set(id, (await identity(client, id)).nome);
  return { itens: await Promise.all(entries.map(async ({ at, by, via, texto }) => ({ em: at, quem: names.get(by)!, via, texto: await readable(client, texto) }))) };
}

const READS: Record<string, (desk: Desk, input: Input) => Promise<unknown>> = { inicio: home, uso: usage, jogador: player, acesso: access, avisos: news, historico: history, ...SERVER_READS, ...EVENT_READS };

function giftFrom({ container }: Desk, input: Input): GiftContent {
  const title = words(input.motivo, 60).replace(/[*_`~|<>@#[\]\\]/g, "") || refuse("Escreva o motivo: é ele que aparece no PC da pessoa.");
  const value = input.dinheiro === undefined || input.dinheiro === "" ? 0 : whole(input.dinheiro, 0, MAX_MONEY, "O dinheiro");
  const items = new Map<string, number>();
  for (const entry of Array.isArray(input.itens) ? (input.itens as Input[]) : []) {
    const item = container.gameData.item(words(entry?.item, 40)) ?? refuse("Não achei o item " + (words(entry?.item, 40) || "em branco") + ".");
    items.set(item.name, (items.get(item.name) ?? 0) + whole(entry.quantidade, 1, 999, "A quantidade"));
  }
  if (items.size > GIFT_ITEMS || [...items.values()].some((quantity) => quantity > 999)) refuse("Um presente leva até " + GIFT_ITEMS + " itens diferentes, com 999 de cada.");
  if (!value && !items.size) refuse("Ponha dinheiro ou pelo menos um item.");
  return { title, ...(value ? { money: value } : {}), items: [...items].map(([name, quantity]) => ({ name, quantity })) };
}

const giftText = ({ container }: Desk, gift: GiftContent) => [...(gift.money ? [money(gift.money)] : []), ...gift.items.map(({ name, quantity }) => quantity + "× " + (container.gameData.item(name)?.displayName ?? name))].join(", ");

const playing = async ({ container }: Desk, id: string) => (await container.trainers.find(id)) ?? refuse("Essa pessoa ainda não começou o jogo.");

/** Cada ação devolve o que aconteceu, que vai para a tela e para o histórico. */
const ACTIONS: Record<string, (desk: Desk, input: Input) => Promise<string | { text: string; id: number }>> = {
  ...SERVER_ACTIONS,
  ...EVENT_ACTIONS,
  async item(desk, input) {
    const { container } = desk;
    const id = personId(input.id);
    await playing(desk, id);
    const item = container.gameData.item(words(input.item, 40)) ?? refuse("Não achei esse item.");
    const quantity = whole(input.quantidade, 1, 999, "A quantidade");
    if (input.tirar !== true) {
      const where = await giveBotItem(container, id, item.name, quantity);
      if (where === "full") refuse("Não cabe na mochila: o bolso está cheio ou passaria de 999.");
      return "Dei " + quantity + "× " + item.displayName + " para <@" + id + ">" + botItemNote(where) + ".";
    }
    const have = (await container.bag.get(id))[item.name] ?? 0;
    const gone = Math.min(have, quantity);
    if (!gone || !(await container.bag.take(id, item.name, gone))) refuse("Essa pessoa não tem " + item.displayName + ".");
    return "Tirei " + gone + "× " + item.displayName + " de <@" + id + "> (sobrou " + (have - gone) + ").";
  },
  async dinheiro(desk, input) {
    const { container } = desk;
    const id = personId(input.id);
    const trainer = await playing(desk, id);
    const value = whole(input.valor, 0, MAX_MONEY, "O valor");
    const next = input.modo === "dar" ? trainer.money + value : input.modo === "tirar" ? trainer.money - value : input.modo === "definir" ? value : refuse("Escolha dar, tirar ou definir.");
    await container.trainers.setMoney(id, next);
    return "Dinheiro de <@" + id + ">: " + money(trainer.money) + " → " + money((await container.trainers.find(id))?.money ?? 0) + ".";
  },
  async pokemon(desk, input) {
    const { container } = desk;
    const id = personId(input.id);
    const trainer = await playing(desk, id);
    const species = container.gameData.species(words(input.especie, 40).toLowerCase().replace(/\s+/g, "-")) ?? refuse("Não achei esse Pokémon.");
    const level = whole(input.nivel, 1, MAX_LEVEL, "O nível");
    return withCampaignLock(id, async () => {
      if (!(await container.game.roomFor(id))) refuse("A equipe e as 14 caixas do PC estão cheias.");
      const edition = (await container.campaigns.get(id))?.state.edition;
      const pokemon = createPokemon(container.gameData, { species: species.dex, level, versionGroup: gameOf(id), edition, otId: container.game.otId(trainer), shiny: input.shiny === true || "roll", ball: "poke-ball", metLocation: "Presente", heldItem: null });
      const { location } = await container.game.addPokemon(id, pokemon, null);
      container.game.onPartyOrder?.(id);
      return "Dei " + species.displayName + " Nv. " + level + (pokemon.shiny ? " ✨" : "") + " para <@" + id + ">" + (location === "pc" ? " (foi para o PC)." : ".");
    });
  },
  async tirar(desk, input) {
    const { container, by, now } = desk;
    const id = personId(input.id);
    const number = whole(input.numero, 1, 1_000_000_000, "O número");
    const owned = (await container.pokemon.findByIndex(id, number)) ?? refuse("Esse Pokémon não está mais com a pessoa.");
    const view = monView(container, owned.data);
    confirm(desk, input, "Tirar " + view.nome + " Nv. " + view.nivel + "?", ["Ele sai do jogo da pessoa e fica guardado: dá para devolver depois."]);
    const result = await takePokemon(container, id, number, by, container.config.discord.prefix, now);
    return result.ok ? "Tirei " + view.nome + " Nv. " + view.nivel + " de <@" + id + ">. Ele está guardado." : refuse(await readable(desk.client, result.text));
  },
  async devolver(desk, input) {
    const result = await givePokemonBack(desk.container, personId(input.id), whole(input.numero, 1, 1_000_000_000, "O número"), desk.container.config.discord.prefix);
    return result.ok ? result.text : refuse(await readable(desk.client, result.text));
  },
  async curar(desk, input) {
    const id = personId(input.id);
    await playing(desk, id);
    return "Curei os " + (await desk.container.game.healParty(id)) + " Pokémon da equipe de <@" + id + ">.";
  },
  async soltar(desk, input) {
    const result = await releasePlayer(desk.container, personId(input.id), null);
    return result.ok ? result.text : refuse(await readable(desk.client, result.text));
  },
  async save(desk, input) {
    const { container } = desk;
    const id = personId(input.id);
    await playing(desk, id);
    const name = (await container.backups?.names())?.find((entry) => entry === input.backup) ?? refuse("Esse backup não existe mais. Atualize a ficha.");
    const compared = (await compareSave(container, id, name)) ?? refuse("Essa pessoa não estava nesse backup.");
    const line = (label: string, save: { badges: number; pokemon: number; money: number }) => label + ": " + save.badges + (save.badges === 1 ? " insígnia, " : " insígnias, ") + save.pokemon + " Pokémon, " + money(save.money);
    const when = untilNote(backupTime(name)).replace(/^até /, "");
    confirm(desk, input, "Voltar o save para " + when + "?", [line("No backup", compared.saved) + ", em " + mapLabel(compared.saved.map), line("Agora", compared.now), "Tudo o que a pessoa fez depois dessa hora se perde. O que ela trocou depois continua com o dono novo.", "Antes de voltar, um backup de agora fica guardado."]);
    const result = (await restoreSave(container, id, compared.snapshot, null)) ?? refuse("Não consegui voltar esse save.");
    return "O save de <@" + id + "> voltou para " + when + ", com " + result.pokemon + " Pokémon." + (result.traded ? " " + result.traded + " não voltaram porque foram trocados depois." : "") + (result.kept ? " " + result.kept + " que chegaram por troca continuam com a pessoa." : "");
  },
  async banir(desk, input) {
    const { container, by, now } = desk;
    const id = personId(input.id);
    const moderation = container.moderation ?? refuse("A moderação não está ligada neste bot.");
    if (container.permissions.isOwner(id)) refuse("Um dono do bot não pode ser banido.");
    const duration = durationOf(input.tempo);
    const reason = words(input.motivo, 300);
    const until = duration ? now + duration : undefined;
    const guild = input.servidor === undefined ? undefined : (desk.client.guilds.cache.get(String(input.servidor)) ?? refuse("O bot não está nesse servidor."));
    confirm(desk, input, "Banir do SlideDex?", [(guild ? "Vale só em " + guild.name + ", " : "Vale no bot e no site, em todos os servidores, ") + (duration ? "por " + words(input.tempo, 10) : "sem prazo") + ".", reason ? "A pessoa vê este motivo: " + reason : "A pessoa não vê nenhum motivo.", "O save continua guardado."]);
    await moderation.ban({ userId: id, guildId: guild?.id ?? GLOBAL, by, at: now, ...(until ? { until } : {}), ...(reason ? { reason } : {}) });
    return "Bani <@" + id + "> em " + (guild?.name ?? "todos os servidores e no site") + ", " + untilNote(until) + "." + (reason ? " Motivo: " + reason : "");
  },
  async desbanir(desk, input) {
    const id = personId(input.id);
    const guild = input.servidor === undefined ? undefined : (desk.client.guilds.cache.get(String(input.servidor)) ?? refuse("O bot não está nesse servidor."));
    if (!(await desk.container.moderation?.unban(guild?.id ?? GLOBAL, id, desk.by, desk.now))) refuse(guild ? "Essa pessoa não está banida em " + guild.name + "." : "Essa pessoa não está banida em todos os servidores. O ban de um servidor só sai na aba Servidor.");
    return "<@" + id + "> pode usar o SlideDex de novo" + (guild ? " em " + guild.name : "") + ".";
  },
  async presente(desk, input) {
    const { container, now } = desk;
    const rooms = container.rooms ?? refuse("Os presentes não estão ligados neste bot.");
    const gift = giftFrom(desk, input);
    if (input.quem === "todos" || input.quem === "ativos") {
      const active = input.quem === "ativos";
      const span = (active && durationOf(input.tempo)) || 86_400_000;
      const ids = [...new Set((active ? await container.trainers.activeSince(now - span) : await container.trainers.ids()).map(discordId))];
      if (!ids.length) refuse("Ninguém se encaixa agora.");
      confirm(desk, input, "Mandar para " + people(ids.length) + "?", [giftText(desk, gift), active ? "Vai para quem jogou " + untilNote(now - span).replace("até", "desde") + "." : "Vai para todo mundo que tem cadastro.", "Quem já recebeu um presente com o motivo “" + gift.title + "” não recebe de novo."]);
      let sent = 0;
      for (const id of ids) if (await sendGift(rooms, id, gift, "todos:" + gift.title.toLowerCase())) sent++;
      return "Presente “" + gift.title + "” (" + giftText(desk, gift) + ") no PC de " + people(sent) + "." + (ids.length > sent ? " Outras " + (ids.length - sent) + " já tinham recebido." : "");
    }
    const ids = [...new Set((Array.isArray(input.ids) ? input.ids : []).map(personId))];
    if (!ids.length || ids.length > GIFT_PEOPLE) refuse("Escolha de 1 a " + GIFT_PEOPLE + " pessoas.");
    for (const id of ids) await sendGift(rooms, id, gift);
    return "Presente “" + gift.title + "” (" + giftText(desk, gift) + ") no PC de " + ids.map((id) => "<@" + id + ">").join(", ") + ".";
  },
  async acesso(desk, input) {
    const { container, client, by, now } = desk;
    if (!container.access) refuse("A lista de acesso está desligada neste bot.");
    const action = input.modo === "permitir" || input.modo === "remover" || input.modo === "recusar" ? input.modo : refuse("Escolha liberar, recusar ou tirar o acesso.");
    const ids = [...new Set(Array.isArray(input.ids) ? input.ids.map(personId) : [personId(input.id)])];
    if (!ids.length || ids.length > GIFT_PEOPLE) refuse("Escolha de 1 a " + GIFT_PEOPLE + " pessoas.");
    if (action === "remover") confirm(desk, input, "Tirar o acesso?", ["A pessoa deixa de usar o bot e o site enquanto as portas estiverem fechadas. O save continua guardado."]);
    const results = [];
    for (const id of ids) results.push(await decideAccess(container, client, by, id, action, now));
    const text = results.map((result) => result.text).join("\n");
    return results.some((result) => result.done) ? text : refuse(await readable(client, text));
  },
  async waitlist(desk, input) {
    const { container, client } = desk;
    const rooms = container.rooms ?? refuse("A waitlist não está ligada neste bot.");
    const id = personId(input.id);
    if (!(await waitlistPeople(container, rooms)).includes(id)) refuse("Essa pessoa não está na waitlist.");
    const allowed = (await container.access?.get(id))?.status === "allowed";
    confirm(desk, input, "Tirar da waitlist?", [(await identity(client, id)).nome + " perde a inscrição, o número e o presente.", "Pode entrar de novo depois, com outro número." + (allowed ? " O acesso ao teste continua." : "")]);
    await leaveWaitlist(container, rooms, [id]);
    refreshAnnouncements(client, container);
    return "Tirei <@" + id + "> da waitlist, com o número e o presente.";
  },
  async convite(desk, input) {
    const list = desk.container.access ?? refuse("A lista de acesso está desligada neste bot.");
    const result = await inviteCommand(list, desk.client, desk.container.config.discord.prefix, words(input.link, 200) || "tirar");
    return result.ok ? result.text : refuse(await readable(desk.client, result.text));
  },
  async zerar(desk, input) {
    const { container, client, by, now } = desk;
    const what = input.parte === "waitlist" || input.parte === "jogos" || input.parte === "tudo" ? input.parte : personId(input.id);
    const plan = await resetPlan(container, what, now);
    if ("error" in plan) return refuse(await readable(client, plan.error));
    confirm(desk, input, (await readable(client, plan.title)) + "?", await Promise.all(plan.lines.map((line) => readable(client, line))), true);
    const done = await runReset(container, client, by, plan, null);
    return plan.title.replace("Zerar", "Zerei") + ".\n" + done.map((line) => line.replace(/^-#? /, "")).join("\n");
  },
  async portas(desk, input) {
    const { container, by, now } = desk;
    const list = container.access ?? refuse("A lista de acesso está desligada neste bot.");
    const open = input.abrir === true;
    if (!open && list.forcedOpen) refuse("O jogo está aberto pela configuração SLIDEDEX_ABERTO=1 do bot. Tire ela para as portas voltarem a fechar.");
    if ((await list.isOpen()) === open) refuse(open ? "As portas já estão abertas." : "As portas já estão fechadas.");
    const queue = (await list.list("waiting")).length;
    confirm(desk, input, open ? "Abrir o SlideDex para todo mundo?" : "Fechar as portas?", open ? ["O bot e o site abrem na hora, para qualquer pessoa" + (queue ? " (" + people(queue) + " na waitlist)" : "") + ".", "Quem foi banido continua de fora."] : ["Quem não está na lista sai do jogo. Ninguém perde o progresso.", "Se for só para arrumar algo, pausar avisa melhor quem está jogando."]);
    await list.setOpen(open, by, now);
    return open ? "Abri o SlideDex para todo mundo." : "Fechei as portas: só entra quem está na lista.";
  },
  async hoenn(desk, input) {
    const { container, by, now } = desk;
    const list = container.access ?? refuse("A lista de acesso está desligada neste bot.");
    const open = input.abrir === true;
    if ((await list.hoennOpen()) === open) refuse(open ? "Hoenn já está liberada." : "Hoenn já está trancada.");
    confirm(desk, input, open ? "Liberar Hoenn para todo mundo que joga?" : "Trancar Hoenn?", open ? ["Cada pessoa fica com um save em cada região e troca quando quiser."] : ["Quem já está lá continua jogando e pode voltar para Kanto. Ninguém perde o save."]);
    await list.setHoenn(open, by, now);
    return open ? "Liberei Hoenn para todo mundo que joga." : "Tranquei Hoenn.";
  },
  async pausar(desk, input) {
    const { container, by, now } = desk;
    const pauses = container.pauses ?? refuse("As pausas não estão ligadas neste bot.");
    const name = typeof input.parte === "string" && Object.hasOwn(PAUSABLE, input.parte) ? (input.parte as Pausable) : refuse("Escolha o que pausar.");
    const duration = durationOf(input.tempo);
    const reason = words(input.motivo, 200).replace(/[`*_~|<>]/g, "");
    const until = duration ? now + duration : undefined;
    if (name === "tudo") confirm(desk, input, "Pôr o SlideDex em manutenção?", ["Para " + PAUSABLE.tudo.what + ".", "Vocês dois continuam usando, para testar."]);
    await pauses.pause(name, { by, at: now, ...(until ? { until } : {}), ...(reason ? { reason } : {}) });
    return "Pausei: " + PAUSABLE[name].label + ", " + untilNote(until) + "." + (reason ? " Motivo: " + reason : "");
  },
  async voltar({ container, now }, input) {
    const name = typeof input.parte === "string" && Object.hasOwn(PAUSABLE, input.parte) ? (input.parte as Pausable) : refuse("Escolha o que volta.");
    const gone = (await container.pauses?.resume(name, now)) ?? [];
    if (!gone.length) refuse("Isso não estava pausado.");
    return "Voltou: " + gone.map((entry) => PAUSABLE[entry].label).join(", ") + ".";
  },
  async anunciar(desk, input) {
    const { container, client, now } = desk;
    const text = typeof input.texto === "string" ? input.texto.trim() : "";
    if (!text || text.length > BROADCAST_MAX) refuse("O aviso vai de 1 a " + BROADCAST_MAX + " letras.");
    const { channels, without } = await broadcastTargets(client, container);
    if (!channels.length) refuse("Nenhum servidor escolheu um canal de avisos. Use .adm canais avisos #canal no Discord antes.");
    const servers = (count: number) => count + (count === 1 ? " servidor" : " servidores");
    confirm(desk, input, "Mandar o aviso para " + servers(channels.length) + "?", ["Sai no canal de avisos, sem marcar ninguém.", ...(without ? [servers(without) + (without === 1 ? " não recebe: não escolheu" : " não recebem: não escolheram") + " um canal de avisos."] : [])]);
    const { sent, failed } = await sendBroadcast(client, container, text, now);
    if (!sent) refuse("Não consegui mandar em nenhum canal: o bot está sem permissão.");
    return "Mandei um aviso em " + servers(sent) + (failed ? " (" + failed + " falharam)" : "") + ": " + text;
  },
  async corrigir({ container, client }, input) {
    const text = typeof input.texto === "string" ? input.texto.trim() : "";
    if (!text || text.length > BROADCAST_MAX) refuse("O aviso vai de 1 a " + BROADCAST_MAX + " letras.");
    const result = (await changeBroadcast(client, container, text)) ?? refuse("Não há nenhum aviso para corrigir.");
    return "Corrigi o aviso em " + result.done + (result.done === 1 ? " canal" : " canais") + (result.failed ? " (" + result.failed + " falharam)" : "") + ": " + text;
  },
  async apagar(desk, input) {
    confirm(desk, input, "Apagar o último aviso?", ["Ele some do canal de avisos de cada servidor."]);
    const result = (await changeBroadcast(desk.client, desk.container, undefined)) ?? refuse("Não há nenhum aviso para apagar.");
    return "Apaguei o aviso em " + result.done + (result.done === 1 ? " canal" : " canais") + (result.failed ? " (" + result.failed + " falharam)" : "") + ".";
  },
  async backup({ container, client, by }) {
    const result = (await container.backups?.run()) ?? refuse("O backup não está ligado neste bot.");
    const size = Math.round(result.bytes / 1024).toLocaleString("pt-BR") + " KB";
    const user = await client.users.fetch(by).catch(() => undefined);
    const sent = await user?.send({ content: "💾 **Backup dos saves** (pedido pelo site): " + size + ".", files: [{ attachment: result.gzip, name: result.name }] }).then(() => true, () => false);
    return "Fiz um backup dos saves (" + size + ")" + (sent ? " e mandei na DM de quem pediu." : ". Não consegui mandar por DM: ele ficou guardado no bot.");
  },
};

/** Um pedido do painel. O site já conferiu a conta; o bot confere de novo antes de olhar o resto. */
export async function ownerPanel(client: Client, container: Container, by: string, input: Input | undefined, now = Date.now()): Promise<Answer> {
  if (!container.permissions.isOwner(by)) return { erro: "Só os donos do bot usam o painel." };
  const desk: Desk = { container, client, by, now };
  const data = input ?? {};
  try {
    if (typeof data.ver === "string" && Object.hasOwn(READS, data.ver)) return { adm: await READS[data.ver]!(desk, data) };
    if (typeof data.fazer !== "string" || !Object.hasOwn(ACTIONS, data.fazer)) return { erro: "O painel pediu algo que o bot não conhece. Atualize a página." };
    const result = await ACTIONS[data.fazer]!(desk, data);
    const { text: done, ...extra } = typeof result === "string" ? { text: result } : result;
    container.logger.info("[adm] " + by + " pelo site, " + data.fazer + ": " + plainLine(done).slice(0, 300));
    await noteAdmin(container, by, done, "site", now);
    return { aviso: (await readable(client, done)).slice(0, 600), adm: { feito: true, ...extra } };
  } catch (error) {
    if (error instanceof NeedsYes) return error.answer;
    if (error instanceof Refused) return { erro: error.message };
    throw error;
  }
}
