import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { editionOf } from "../domain/games.js";
import { cellCollision, cellElevation, liveCell, mapLabel, type WorldMap, type WorldObject } from "../modules/campaign/world.js";
import { maskSpan, walks } from "./client/map/actors.js";
import { paths } from "../shared/paths.js";
import { DARK_SIGHT, isDark, objectGfx, objectPosition, objectVisible } from "../modules/campaign/script.js";
import { DARK_RADIUS } from "../modules/campaign/render.js";
import { journeyClears, planJourney } from "../modules/campaign/journey.js";
import type { CampaignState, Facing } from "../modules/campaign/state.js";
import { achievement } from "../modules/missions/rules.js";
import { avatarUrl, type SiteUser } from "./auth.js";
import type { SiteContext } from "./context.js";
import { createCurrentCases } from "./interact.js";
import { photoOf, visualOf, type PlayerRecord } from "./players.js";
import { seenInDark } from "./client/map/dark.js";
import { darkMap, litFor, startState, type Marker, type MapView } from "./map.js";
import { darknessOf, groundVersion, isOnline, playerStatus, START_VERSION, stateVersion } from "./status.js";
import { storyStates } from "./story.js";
import type { Condition } from "../modules/campaign/condition.js";
import { aboveRoofs, feetCover, heightAt, hideTrail, hostOf, type Roof, trail, type TrailPoint } from "./travel.js";

/** A Arvorezinha e a pedra rachada não viram nem andam (os outros quadros são a animação do Cut e do Rock Smash). */
const STILL_GFX = new Set(["OBJ_EVENT_GFX_CUT_TREE", "OBJ_EVENT_GFX_ROCK_SMASH_ROCK", "OBJ_EVENT_GFX_CUTTABLE_TREE", "OBJ_EVENT_GFX_BREAKABLE_ROCK"]);

/** Um bloco do caminho de quem andou: e e m como no TrailPoint. */
type StepPoint = Pick<TrailPoint, "x" | "y" | "e" | "m">;

/** Até quantos passos o boneco anda pelo caminho de verdade (mais que isso, entrou numa porta ou viajou: pula). */
const WALK_STEPS = 30;

const FACINGS: Facing[] = ["down", "up", "left", "right"];
const BADGE_FLAGS = Array.from({ length: 8 }, (_, index) => "FLAG_BADGE0" + (index + 1) + "_GET");

/** As insígnias de Kanto que o jogador já tem (pelas flags do save). */
export const badgesOf = (record: PlayerRecord) => BADGE_FLAGS.map((flag) => record.state.flags.includes(flag));

/**
 * O que o site mostra de cada jogador para cada pessoa: onde está no mapa (todo mundo vê), o nome e o cartão (só quem
 * divide um servidor do Discord com ele) e, para quem entrou, o próprio progresso e a viagem.
 */
export function createViews(ctx: SiteContext) {
  const { catalog, maps, players, requests } = ctx;

  /** Cada mapa no momento da história de quem entrou (storyStates), dos últimos que pediram. */
  const stories = new Map<string, Promise<Map<string, CampaignState>>>();
  const storiesOf = (record: PlayerRecord, state: CampaignState) => {
    const key = record.userId + "/" + stateVersion(record);
    let hit = stories.get(key);
    if (!hit) {
      hit = storyStates(catalog.world, state, Object.keys(catalog.world.maps));
      stories.set(key, hit);
      hit.catch(() => stories.delete(key));
      if (stories.size > 20) stories.delete(stories.keys().next().value!);
    }
    return hit;
  };

  /**
   * A versão das imagens do mapa no jogo de alguém: só os blocos trocados e a caverna acesa. Falar com alguém, vencer uma
   * batalha ou pegar um item muda a história, mas não o chão: o endereço continua o mesmo e o navegador não baixa de novo.
   */
  const grounds = new Map<string, Promise<string>>();
  const groundOf = (record: PlayerRecord | undefined): Promise<string> => {
    if (!record) return Promise.resolve(START_VERSION);
    const key = record.userId + "/" + stateVersion(record);
    let hit = grounds.get(key);
    if (!hit) {
      const state = players.stateOf(record);
      hit = storiesOf(record, state).then((story) =>
        groundVersion(
          [...story].flatMap(([id, there]) => {
            const map = catalog.world.maps[id];
            const lit = darkMap(map) && litFor(map!, state);
            const tiles = there.session.tiles && Object.keys(there.session.tiles).length ? there.session.tiles : undefined;
            return tiles || lit ? [[id, lit, tiles ?? null]] : [];
          }),
        ),
      );
      grounds.set(key, hit);
      hit.catch(() => grounds.delete(key));
      if (grounds.size > 200) grounds.delete(grounds.keys().next().value!);
    }
    return hit;
  };

  const currentCases = createCurrentCases(catalog);
  /** As situações de cada marcador em texto, para comparar com as de agora (os marcadores não mudam). */
  const markerCases = new WeakMap<Marker, string[]>();
  const casesOf = (marker: Marker) => {
    let list = markerCases.get(marker);
    if (!list) markerCases.set(marker, (list = marker.info!.cases.map((entry) => JSON.stringify(entry.steps))));
    return list;
  };

  /** Os itens escondidos que o Itemfinder já mostrou no mapa em que o jogador está (o bot mostra "Ver: Item escondido"). */
  const hiddenItems = (state: CampaignState) => {
    const map = catalog.world.maps[state.map];
    const place = maps.place(state.map);
    if (!map || !place) return [];
    return (state.session.revealed ?? []).flatMap((index) => {
      const bg = map.bgs[index];
      if (!bg || bg.type !== "hidden_item" || (bg.flag && state.flags.includes(bg.flag))) return [];
      return [{ view: place.view, x: place.ox + bg.x * 16, y: place.oy + bg.y * 16 }];
    });
  };

  /**
   * O que dá para ver de cada vista no jogo de quem entrou. Numa caverna escura (fora do /api/mapa de todos), só quem
   * está nela vê alguma coisa: com Flash, tudo; sem Flash, só o que está a até DARK_SIGHT blocos dele (o menu do bot).
   */
  const seenMarkers = (view: MapView, state: CampaignState): Marker[] => {
    const map = catalog.world.maps[view.id];
    if (!darkMap(map)) return view.markers;
    if (!map || state.map !== map.id) return [];
    if (litFor(map, state)) return view.markers;
    const place = maps.place(map.id)!;
    const me = { x: place.ox + state.player.x * 16, y: place.oy + state.player.y * 16 };
    return view.markers.filter((marker) => seenInDark(marker, me, DARK_SIGHT));
  };

  /** Os mapas de cada vista (a região tem vários; cada cômodo, o seu). */
  const mapsOfView = new Map<string, string[]>();
  for (const id of Object.keys(catalog.world.maps)) {
    const place = maps.place(id);
    if (place) mapsOfView.set(place.view, [...(mapsOfView.get(place.view) ?? []), id]);
  }
  const actorCache = new Map<string, Promise<unknown>>();
  /**
   * Quem aparece numa vista no momento da história de quem pede (sem jogo: o começo do jogo), para o site desenhar por
   * cima do mapa: o desenho, o bloco, o lado, como anda sozinho no jogo (movement_type e a área) e o pedaço de cima de
   * cada mapa (o que cobre as pessoas, como telhados e copas). Numa caverna escura sem luz, ninguém.
   */
  async function viewActors(record: PlayerRecord | undefined, viewId: string) {
    const ids = mapsOfView.get(viewId);
    if (!ids) return undefined;
    const version = record ? stateVersion(record) : START_VERSION;
    const journey = record?.state.journey?.until !== undefined ? record.state.journey : undefined;
    const key = (record?.userId ?? "") + "/" + version + "/" + viewId + (journey ? "/" + journey.key + "," + journey.clock + "," + journey.until : "");
    let hit = actorCache.get(key);
    if (!hit) {
      hit = (async () => {
        const state = record ? players.stateOf(record) : undefined;
        const story = record && state ? await storiesOf(record, state) : undefined;
        const scenes = sceneMoves(state, ids);
        const cuts = record && journey ? journeyCuts(record, journey, ids) : new Map<string, [number, number?]>();
        const atores: { id: string; x: number; y: number; parado?: true; corte?: [number, number?]; [field: string]: unknown }[] = [];
        const mapas: Record<string, { x: number; y: number; acima: string }> = {};
        // a árvore (ou pedra) da divisa existe nos dois mapas, no mesmo bloco (o jogo só carrega as do mapa em que você
        // está): cortada de um lado, a cópia do outro some junto
        const cleared = new Set<string>();
        for (const mapId of ids) {
          const map = catalog.world.maps[mapId]!;
          const place = maps.place(mapId)!;
          if (darkMap(map) && !(state && litFor(map, state))) continue;
          const there = story?.get(mapId) ?? startState(catalog, mapId);
          // com blocos trocados pela história (as portas do Silph Co), o pedaço de cima também é o do jogo de quem vê
          const swapped = there.session.tiles && Object.keys(there.session.tiles).length ? createHash("sha1").update(JSON.stringify(there.session.tiles)).digest("hex").slice(0, 8) : "";
          if (swapped) mapas[mapId] = { x: place.ox, y: place.oy, acima: aboveUrl(map) + "-" + swapped + "&jogo=1" };
          for (const object of map.objects) {
            if (object.movement === "MOVEMENT_TYPE_INVISIBLE") continue;
            const id = mapId + ":" + object.id;
            const scene = scenes.get(id);
            const visible = objectVisible(there, object);
            // sumiu no fim da cena (o Oak entrando no laboratório): anda o caminho e some com fade
            if (!visible && !scene) {
              if (STILL_GFX.has(object.gfx)) {
                const spot = objectPosition(there, object);
                cleared.add(place.ox + spot.x * 16 + "," + (place.oy + spot.y * 16));
              }
              continue;
            }
            const gfx = objectGfx(there, object);
            // a planta na fase dela ("BERRY_TREE_ORAN/5") sai como um desenho só; a terra vazia não tem desenho
            const info = gfx.includes("/") ? { width: 16, height: 32, frames: 1 } : catalog.world.graphics[gfx];
            if (!info) continue;
            const end = scene?.path.at(-1);
            const spot = visible || !end ? objectPosition(there, object) : { x: end[0], y: end[1], facing: scene!.facing };
            const cut = cuts.get(id);
            const cover = feetCover(catalog.world, map, spot.x, spot.y);
            // SetUpTrainerMovement: o treinador que te viu (ou com quem a batalha começou) fica te encarando até você sair do mapa
            const movement = visible && there.session.facing?.includes(object.id) ? "FACE_" + spot.facing.toUpperCase() : object.movement.replace(/^MOVEMENT_TYPE_/, "");
            atores.push({
              id,
              g: (catalog.world.region === "hoenn" ? "hoenn/" : "") + gfx.replace(/^OBJ_EVENT_GFX_/, "").toLowerCase().replace(/[_/]/g, "-"),
              x: place.ox + spot.x * 16,
              y: place.oy + spot.y * 16,
              l: spot.facing,
              w: info.width,
              h: info.height,
              n: info.frames,
              m: movement,
              ...(object.rangeX ? { rx: object.rangeX } : {}),
              ...(object.rangeY ? { ry: object.rangeY } : {}),
              ...(aboveRoofs(heightAt(map, spot.x, spot.y, object.elevation || 3)) ? { alto: true } : {}),
              ...(cover ? { mato: cover } : {}),
              ...(STILL_GFX.has(gfx) ? { parado: true } : {}),
              ...(visible && walks(movement) ? { a: walkMask(map, object, spot, there, state && state.map === mapId ? state.player : undefined) } : {}),
              ...(scene ? { cena: { n: scene.n, p: scene.path.map(([x, y]) => [place.ox + x * 16, place.oy + y * 16]) } } : {}),
              ...(visible ? {} : { sai: true }),
              ...(cut ? { corte: cut } : {}),
              // o VS Seeker achou revanche: o treinador fica com o balão "!!" até a batalha (ou até sair do mapa)
              ...(visible && there.session.rematches?.[object.id] ? { revanche: true } : {}),
            });
            mapas[mapId] ??= { x: place.ox, y: place.oy, acima: aboveUrl(map) };
          }
        }
        const cutAt = new Map(atores.flatMap((actor) => (actor.parado && actor.corte ? [[actor.x + "," + actor.y, actor.corte] as const] : [])));
        const shown = atores.filter((actor) => !(actor.parado && cleared.has(actor.x + "," + actor.y)));
        for (const actor of shown) if (actor.parado && !actor.corte && cutAt.has(actor.x + "," + actor.y)) actor.corte = cutAt.get(actor.x + "," + actor.y)!;
        return { vista: viewId, versao: version, chao: await groundOf(record), atores: shown, mapas };
      })();
      actorCache.set(key, hit);
      hit.catch(() => actorCache.delete(key));
      if (actorCache.size > 200) actorCache.delete(actorCache.keys().next().value!);
    }
    return hit;
  }
  /**
   * Os caminhos das cenas (applymovement, o treinador que vem até você) de cada pessoa das vistas pedidas, emendados
   * na ordem: o site anda com ela por eles (os que ele ainda não mostrou, pelo n).
   */
  const sceneMoves = (state: CampaignState | undefined, ids: string[]) => {
    const scenes = new Map<string, { n: number; path: [number, number][]; facing: Facing }>();
    for (const move of state?.session.moves ?? []) {
      if (!ids.includes(move.map)) continue;
      const id = move.map + ":" + move.id;
      const known = scenes.get(id);
      const tail = known?.path.at(-1);
      const path = known ? [...known.path, ...(tail && tail[0] === move.path[0]?.[0] && tail[1] === move.path[0]?.[1] ? move.path.slice(1) : move.path)] : move.path;
      scenes.set(id, { n: move.n, path: path.slice(-64), facing: move.facing });
    }
    return scenes;
  };

  /**
   * As árvores e pedras que a viagem andando corta ou quebra nas vistas pedidas: quando some e quando volta (o relógio
   * do servidor, em ms). Só as que o boneco alcança antes da próxima parada.
   */
  const clearCache = new Map<string, { at: number; clears: ReturnType<typeof journeyClears> }>();
  const journeyCuts = (record: PlayerRecord, journey: NonNullable<PlayerRecord["state"]["journey"]>, ids: string[]) => {
    const cuts = new Map<string, [number, number?]>();
    let hit = clearCache.get(record.userId);
    if (hit?.at !== record.updatedAt) {
      const host = hostOf(catalog.world, players, record);
      const plan = planJourney(host, journey);
      hit = { at: record.updatedAt, clears: plan ? journeyClears(host, plan) : [] };
      clearCache.set(record.userId, hit);
    }
    for (const clear of hit.clears) {
      const at = journey.clock + clear.t;
      if (!ids.includes(clear.map) || at > journey.until!) continue;
      const back = clear.until !== undefined && journey.clock + clear.until <= journey.until! ? journey.clock + clear.until : undefined;
      cuts.set(clear.map + ":" + clear.id, back === undefined ? [at] : [at, back]);
    }
    return cuts;
  };

  /**
   * Onde quem anda sozinho pode pisar (GetCollisionAtCoords): dentro do mapa, sem colisão, na mesma altura e fora do
   * bloco do jogador. As outras pessoas o site confere na hora (elas também andam).
   */
  const walkMask = (map: WorldMap, object: WorldObject, spot: { x: number; y: number }, there: CampaignState, player?: { x: number; y: number }) => {
    const span = maskSpan({ ...(object.rangeX ? { rx: object.rangeX } : {}), ...(object.rangeY ? { ry: object.rangeY } : {}) });
    let mask = "";
    for (let dy = -span.y; dy <= span.y; dy++) {
      for (let dx = -span.x; dx <= span.x; dx++) {
        const x = spot.x + dx;
        const y = spot.y + dy;
        const cell = liveCell(map, there.session.tiles, x, y);
        const elevation = cell === undefined ? 0 : cellElevation(cell);
        const mismatch = object.elevation !== 0 && elevation !== 0 && elevation !== 15 && elevation !== object.elevation;
        mask += cell !== undefined && !cellCollision(cell) && !mismatch && !(player && player.x === x && player.y === y) ? "1" : "0";
      }
    }
    return mask;
  };
  const aboveUrl = (map: { id: string; above: string }) => "/img/mapa/acima/" + map.id.toLowerCase() + ".png?v=" + aboveVersion(map);
  const aboveVersions = new Map<string, string>();
  const aboveVersion = (map: { id: string; above: string }) => {
    let version = aboveVersions.get(map.id);
    if (!version) {
      try {
        version = createHash("sha1").update(readFileSync(paths.resolve(map.above))).digest("hex").slice(0, 8);
      } catch {
        version = "0";
      }
      aboveVersions.set(map.id, version);
    }
    return version;
  };

  /** O pedaço de cima de cada mapa de uma vista: cobre quem passa atrás dos telhados e das copas. */
  const roofsOfView = new Map<string, Roof[]>();
  const roofsIn = (viewId: string): Roof[] => {
    let roofs = roofsOfView.get(viewId);
    if (!roofs) {
      roofs = (mapsOfView.get(viewId) ?? []).flatMap((id) => {
        const map = catalog.world.maps[id]!;
        const place = maps.place(id);
        return place ? [{ v: viewId, x: place.ox, y: place.oy, w: map.width * 16, h: map.height * 16, src: aboveUrl(map) }] : [];
      });
      roofsOfView.set(viewId, roofs);
    }
    return roofs;
  };
  /** Os pedaços de cima que alcançam o boneco nestes blocos (o canto de cima de cada um na vista): o do mapa dele e, na divisa, o do vizinho. */
  const roofsOver = (points: { v: string; x: number; y: number }[]): Roof[] => [
    ...new Set(points.flatMap(({ v, x, y }) => roofsIn(v).filter((roof) => x + 24 > roof.x && x - 8 < roof.x + roof.w && y + 16 > roof.y && y - 24 < roof.y + roof.h))),
  ];

  /** O que muda no mapa para quem entrou: onde ele está, quem aparece e o que vale agora em cada personagem. */
  async function personalMap(user: SiteUser, record: PlayerRecord | undefined) {
    const base = { logado: true, nome: user.name, avatar: avatarUrl(user) };
    if (!record) return { ...base, jogo: null };
    const state = players.stateOf(record);
    const story = await storiesOf(record, state);
    const where = maps.place(state.map);
    const objects: Record<string, { x: number; y: number; visible: boolean }> = {};
    const now: Record<string, Record<number, number[]>> = {};
    const escuro = darknessOf(catalog.world, record);
    const escondidos = hiddenItems(state).filter((spot) => !escuro || !where || seenInDark({ ...spot, w: 16, h: 16 }, { x: where.ox + state.player.x * 16, y: where.oy + state.player.y * 16 }, escuro.alcance));
    const marcadores: Record<string, Marker[]> = {};
    const still: string[] = [];
    for (const view of maps.views) {
      const seen = seenMarkers(view, state);
      if (darkMap(catalog.world.maps[view.id]) && seen.length) marcadores[view.id] = seen;
      seen.forEach((marker, index) => {
        if (marker.oid) {
          const [mapId, objectId] = marker.oid.split(":") as [string, string];
          const template = catalog.world.maps[mapId]?.objects.find((object) => object.id === objectId);
          const place = maps.place(mapId);
          const there = story.get(mapId);
          if (template && place && there) {
            const position = objectPosition(there, template);
            objects[marker.oid] = { x: place.ox + position.x * 16, y: place.oy + position.y * 16, visible: objectVisible(there, template) };
            if (STILL_GFX.has(template.gfx)) still.push(marker.oid);
          }
        }
        if (!marker.script || !marker.info) return;
        const current = currentCases(marker.script, state);
        const matches = casesOf(marker).flatMap((entry, caseIndex) => (current.has(entry) ? [caseIndex] : []));
        if (matches.length) (now[view.id] ??= {})[index] = matches;
      });
    }
    // a cópia da árvore cortada no mapa vizinho (o mesmo bloco da divisa) some junto
    const cut = new Set(still.flatMap((oid) => (objects[oid]!.visible ? [] : [objects[oid]!.x + "," + objects[oid]!.y])));
    for (const oid of still) if (cut.has(objects[oid]!.x + "," + objects[oid]!.y)) objects[oid]!.visible = false;
    return {
      ...base,
      jogo: {
        edicao: editionOf(record.state),
        versao: stateVersion(record),
        chao: await groundOf(record),
        lugar: mapLabel(state.map, record.female),
        mapa: state.map,
        menina: record.female,
        ...(record.region ? { regiao: record.region } : {}),
        ...(visualOf(record) ? { visual: visualOf(record) } : {}),
        ...playerStatus(catalog.world, record),
        atualizado: record.updatedAt,
        viagem: tripSig(record),
        voce: where ? { view: where.view, x: where.ox + state.player.x * 16, y: where.oy + state.player.y * 16 } : null,
        objetos: objects,
        agora: now,
        ...(Object.keys(marcadores).length ? { marcadores } : {}),
        ...(escondidos.length ? { escondidos } : {}),
        ...(escuro ? { escuro } : {}),
        ...(record.userId === user.id && record.travel?.condition ? { condicao: conditionView(record.travel.condition) } : {}),
        ...(record.userId === user.id && record.travel?.closed?.length ? { fechados: record.travel.closed } : {}),
      },
    };
  }

  /** O caminho da viagem andando de cada um (o mesmo do bot), guardado até o próximo envio dele. */
  const trails = new Map<string, { at: number; caminho: TrailPoint[] | null }>();
  const trailOf = (record: PlayerRecord): TrailPoint[] | null => {
    const hit = trails.get(record.userId);
    if (hit && hit.at === record.updatedAt) return hit.caminho;
    const journey = record.state.journey;
    const host = hostOf(catalog.world, players, record);
    const plan = journey ? planJourney(host, journey) : null;
    const caminho = plan ? trail(host, plan, maps) : null;
    trails.set(record.userId, { at: record.updatedAt, caminho });
    return caminho;
  };

  /**
   * O caminho de verdade entre o lugar de antes e o de agora de quem andou sem viajar (o boneco anda por ele, contornando
   * paredes e árvores, em vez de ir em linha reta), também de um mapa para o do lado. Só na mesma vista e perto (até 30
   * passos); sem caminho, o boneco pula.
   */
  const spots = new Map<string, { at: number; map: string; x: number; y: number; passos?: StepPoint[] }>();
  const stepsOf = (record: PlayerRecord): StepPoint[] | undefined => {
    const last = spots.get(record.userId);
    if (last?.at === record.updatedAt) return last.passos;
    const { map, player } = record.state;
    let passos: StepPoint[] | undefined;
    const where = maps.place(map);
    const before = last && maps.place(last.map);
    const far = last && where && before?.view === where.view ? Math.abs(before.ox / 16 + last.x - where.ox / 16 - player.x) + Math.abs(before.oy / 16 + last.y - where.oy / 16 - player.y) : 0;
    if (last && where && far > 0 && far <= WALK_STEPS && !record.state.journey) {
      const host = hostOf(catalog.world, players, record);
      const from = { ...host, state: { ...host.state, map: last.map, player: { ...host.state.player, x: last.x, y: last.y } } };
      const plan = planJourney(from, { map, x: player.x, y: player.y });
      if (plan && plan.steps <= WALK_STEPS + 10 && plan.legs.every((leg) => maps.place(leg.map)?.view === where.view)) {
        let height = record.state.player.elevation || 3;
        const path = plan.legs.flatMap((leg) => {
          const there = catalog.world.maps[leg.map]!;
          const { ox, oy } = maps.place(leg.map)!;
          return leg.path.map((node) => {
            height = heightAt(there, node.x, node.y, height);
            const cover = node.water ? undefined : feetCover(catalog.world, there, node.x, node.y);
            return { x: ox + node.x * 16, y: oy + node.y * 16, ...(aboveRoofs(height) ? { e: 1 as const } : {}), ...(cover ? { m: cover } : {}) };
          });
        });
        if (path.length) passos = path;
      }
    }
    spots.set(record.userId, { at: record.updatedAt, map, x: player.x, y: player.y, ...(passos ? { passos } : {}) });
    return passos;
  };

  /** O cartão do jogador no mapa (o título, as insígnias e a equipe), só para quem pode ver o nome dele. */
  const cardOf = (record: PlayerRecord) => {
    const profile = record.profile;
    const title = achievement(profile?.title)?.title;
    return {
      insignias: badgesOf(record).filter(Boolean).length,
      ...(title ? { titulo: title } : {}),
      equipe: (profile?.team ?? []).map((mon) => (mon.egg ? "egg" : (catalog.data.species(mon.species)?.name ?? ""))).filter(Boolean),
    };
  };

  /**
   * Um jogador no mapa: onde está, com qual personagem, como (a pé, de Bicycle, surfando), se está jogando agora e,
   * viajando, o caminho e os horários para o boneco andar nele (todo mundo vê). O nome e o cartão só vão para quem
   * divide algum servidor do Discord com ele; os servidores em si nunca saem do site.
   */
  function playerEntry(record: PlayerRecord, viewer: string | undefined, mine: Set<string>, now = Date.now()) {
    const self = viewer === record.userId;
    const shared = ctx.shares(record, viewer, mine);
    const online = isOnline(record, now);
    if (self) return buildEntry(record, self, shared, online);
    // para os outros só há dois jeitos de ver a mesma pessoa (com o nome ou sem): monta uma vez por save, não uma por página aberta
    let known = entries.get(record);
    if (!known) entries.set(record, (known = new Map()));
    const key = (shared ? "nome" : "") + (online ? "+" : "");
    if (!known.has(key)) known.set(key, buildEntry(record, self, shared, online));
    return known.get(key);
  }
  const entries = new WeakMap<PlayerRecord, Map<string, ReturnType<typeof buildEntry>>>();

  function buildEntry(record: PlayerRecord, self: boolean, shared: boolean, online: boolean) {
    const where = maps.place(record.state.map);
    if (!where) return undefined;
    const journey = record.state.journey;
    const whole = journey?.until !== undefined ? trailOf(record) : null;
    // a viagem de outra pessoa não entrega o caminho de dentro de uma caverna escura (o boneco some lá dentro e volta na saída)
    const caminho = whole && !self ? hideTrail(whole, (point) => darkMap(catalog.world.maps[point.v])) : whole;
    const map = catalog.world.maps[record.state.map];
    // numa caverna escura, cada um aparece para os outros só como o círculo aceso em volta dele (mesmo com Flash)
    const dark = map && darkMap(map) && (!self || isDark(map, record.state as CampaignState));
    const passos = journey ? undefined : stepsOf(record);
    const cover = map && !record.state.surfing ? feetCover(catalog.world, map, record.state.player.x, record.state.player.y) : undefined;
    const luz = dark ? { src: "/img/mapa/luz/" + ctx.publicId(record.userId) + ".png?v=" + record.state.player.x + "_" + record.state.player.y + "_" + stateVersion(record), x: where.ox + record.state.player.x * 16 + 8 - DARK_RADIUS, y: where.oy + record.state.player.y * 16 + 8 - DARK_RADIUS, raio: DARK_RADIUS } : undefined;
    const canto = { v: where.view, x: where.ox + record.state.player.x * 16, y: where.oy + record.state.player.y * 16 };
    const tetos = roofsOver([canto, ...(passos ?? []).map((point) => ({ v: where.view, ...point })), ...(caminho ?? []).map((point) => ({ v: point.v, x: point.x - 8, y: point.y - 8 }))]);
    return {
      id: ctx.publicId(record.userId),
      view: where.view,
      x: where.ox + record.state.player.x * 16,
      y: where.oy + record.state.player.y * 16,
      lado: FACINGS.includes(record.state.player.facing) ? record.state.player.facing : "down",
      menina: record.female,
      foto: photoOf(record),
      ...(visualOf(record) ? { visual: visualOf(record) } : {}),
      ...(record.region ? { regiao: record.region } : {}),
      ...playerStatus(catalog.world, record),
      lugar: mapLabel(record.state.map, self ? record.female : undefined),
      online,
      atualizado: record.updatedAt,
      ...(journey && caminho?.length ? { viagem: { destino: journey.label, saida: journey.clock, ...(journey.until !== undefined ? { ate: journey.until } : {}), ...(journey.eta !== undefined ? { chegada: journey.eta } : {}), caminho } } : {}),
      ...(tetos.length ? { tetos } : {}),
      ...(map && aboveRoofs(heightAt(map, record.state.player.x, record.state.player.y, record.state.player.elevation || 3)) ? { alto: true } : {}),
      ...(cover ? { mato: cover } : {}),
      ...(luz ? { luz } : {}),
      ...(passos && !dark ? { passos } : {}),
      ...(self ? { voce: true } : {}),
      ...(shared && record.name ? { nome: record.name, cartao: cardOf(record) } : {}),
    };
  }

  function playersFor(viewer: string | undefined, records = players.all()) {
    const mine = ctx.guildsOf(viewer);
    const now = Date.now();
    return records.flatMap((record) => playerEntry(record, viewer, mine, now) ?? []);
  }

  /** A viagem andando agora (muda ao partir, parar e seguir): as árvores que ela corta vêm com as pessoas. */
  const tripSig = (record: PlayerRecord) => (record.state.journey ? [record.state.journey.key, record.state.journey.clock, record.state.journey.until ?? null, record.state.journey.steps].join("|") : null);

  /** O .estado de quem entrou, com o nome de cada espécie (a imagem do ícone). */
  const conditionView = (condition: Condition) => ({
    ...condition,
    party: condition.party.map((mon) => ({ ...mon, slug: catalog.data.species(mon.species)?.name ?? "" })),
    daycare: condition.daycare.map((mon) => ({ ...mon, slug: catalog.data.species(mon.species)?.name ?? "" })),
  });

  /** O que muda a cada passo de quem entrou (a imagem do mapa só muda com a versão). */
  const selfUpdate = (record: PlayerRecord) => {
    const where = maps.place(record.state.map);
    return {
      versao: stateVersion(record),
      atualizado: record.updatedAt,
      lugar: mapLabel(record.state.map, record.female),
      mapa: record.state.map,
      menina: record.female,
      ...(record.region ? { regiao: record.region } : {}),
      ...(visualOf(record) ? { visual: visualOf(record) } : {}),
      voce: where ? { view: where.view, x: where.ox + record.state.player.x * 16, y: where.oy + record.state.player.y * 16 } : null,
      ...playerStatus(catalog.world, record),
      escuro: darknessOf(catalog.world, record) ?? null,
      viagem: tripSig(record),
      condicao: record.travel?.condition ? conditionView(record.travel.condition) : null,
      fechados: record.travel?.closed ?? [],
    };
  };

  /** Um pedido de viagem (partir, cancelar, Repel…) de quem entrou: pelo POST /api/eu/viagem ou pelo WebSocket. */
  const travelRequest = (userId: string | undefined, body: unknown): { status: number; body: unknown } => {
    if (!userId) return { status: 401, body: { erro: "Entre com o Discord para viajar." } };
    if (!players.get(userId)) return { status: 404, body: { erro: "Você ainda não começou o jogo no Discord." } };
    const { acao, com } = (body ?? {}) as { acao?: unknown; com?: unknown };
    let asked = body;
    if (acao === "batalhar" || acao === "trocar") {
      // o navegador só conhece o id público: aqui ele vira a pessoa, se quem pede divide um servidor com ela
      const other = typeof com === "string" && com ? ctx.subject(userId, com) : null;
      if (!other?.name || other.userId === userId) return { status: 404, body: { erro: "Esse treinador não está mais no mapa." } };
      asked = { ...(body as object), com: other.userId };
    }
    const added = requests.add(userId, asked);
    return "erro" in added ? { status: 400, body: added } : { status: 200, body: { ok: true, pedido: added.pedido } };
  };

  return { groundOf, personalMap, viewActors, playerEntry, playersFor, selfUpdate, travelRequest };
}

export type SiteViews = ReturnType<typeof createViews>;
