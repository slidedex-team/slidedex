import { byId, el, getJson, icon } from "../dom.js";
import * as live from "../live.js";
import { toast } from "../shell.js";

/** GET /api/eu/visual: as opções do visual da Leaf (na ordem do código curto) e o visual de quem entrou. */
interface Piece {
  id: string;
  nome: string;
  cores?: Record<string, string>;
}
interface Color {
  id: string;
  nome: string;
  cor: string;
}
interface LookData {
  logado: boolean;
  jogo?: boolean;
  menina: boolean;
  visual: string;
  padrao: string;
  pecas: { parte: string; nome: string; itens: Piece[] }[];
  cores: { parte: string; nome: string; itens: Color[] }[];
  bot?: boolean;
  pedido?: { id: string } | null;
  resultado?: { id: string; erro?: string; aviso?: string } | null;
}

type Look = { pecas: Record<string, string>; cores: Record<string, string> };

/** Onde cada miniatura olha na foto de 64×64 (tamanho da foto e deslocamento, em px da miniatura de 72). */
const THUMB: Record<string, string> = {
  roupa: "background-size:86px 86px;background-position:-7px -12px",
  cabelo: "background-size:150px 150px;background-position:-39px -8px",
  chapeu: "background-size:150px 150px;background-position:-39px -6px",
  sapato: "background-size:140px 140px;background-position:-34px -66px",
};

const version = () => (document.body.dataset.look ? "?v=" + document.body.dataset.look : "");
const photoOf = (code: string) => "/img/foto/leaf-frente-" + code + ".png" + version();
/** O boneco do mapa andando (a tira da caminhada, como no mapa do site). */
const walkOf = (code: string, side: string) => "/img/personagem/leaf-" + code + "-" + side + "-andando.png" + version();
const SIDES: [string, string][] = [
  ["down", "de frente"],
  ["up", "de costas"],
  ["left", "para a esquerda"],
  ["right", "para a direita"],
];

/** A tela Personagem: a foto de frente da Leaf ao vivo, as peças, as cores, Salvar e Voltar ao padrão. */
export async function startCharacter(): Promise<void> {
  const root = byId("personagem");
  // sem login a API responde logado: false com as opções (dá para experimentar sem salvar)
  const fallback = await fetch("/api/eu/visual", { credentials: "same-origin", cache: "no-store" })
    .then((reply) => reply.json() as Promise<LookData>)
    .catch(() => null);
  if (!fallback?.pecas) {
    root.replaceChildren(el("div", { class: "empty" }, el("b", null, "Personagem"), el("span", null, "Não deu para abrir a personalização agora. Tente de novo em instantes.")));
    return;
  }
  const info = fallback;
  if (info.logado && info.jogo && !info.menina) {
    root.replaceChildren(
      el("div", { class: "empty look-red" }, el("img", { class: "px", src: "/img/foto/red-frente.png", alt: "", width: 128, height: 128 }), el("b", null, "A personalização do Red chega depois"), el("span", null, "Por enquanto, só quem joga com a Leaf monta a própria foto de treinadora. O Red continua com o visual do jogo."), el("br"), el("a", { class: "btn btn-ghost", href: "/perfil" }, icon("arrow-left"), "Voltar ao perfil")),
    );
    return;
  }

  const decode = (code: string): Look => {
    const pecas: Record<string, string> = {};
    const cores: Record<string, string> = {};
    info.pecas.forEach((part, index) => (pecas[part.parte] = (part.itens[parseInt(code[index] ?? "0", 36)] ?? part.itens[0]!).id));
    info.cores.forEach((part, index) => (cores[part.parte] = (part.itens[parseInt(code[info.pecas.length + index] ?? "0", 36)] ?? part.itens[0]!).id));
    return { pecas, cores };
  };
  const encode = (look: Look) =>
    info.pecas.map((part) => Math.max(0, part.itens.findIndex((item) => item.id === look.pecas[part.parte])).toString(36)).join("") +
    info.cores.map((part) => Math.max(0, part.itens.findIndex((item) => item.id === look.cores[part.parte])).toString(36)).join("");
  /** Vestir a peça traz as cores em que ela foi desenhada (dá para trocar depois). */
  const wear = (look: Look, part: string, item: Piece): Look => ({ pecas: { ...look.pecas, [part]: item.id }, cores: { ...look.cores, ...(item.cores ?? {}) } });

  const canSave = info.logado && info.jogo && info.menina;
  let saved = info.visual;
  let look = decode(saved);
  let tab = info.pecas[0]!.parte;
  let saving: { id: string; since: number } | null = null;
  let stopListening: (() => void) | undefined;

  const photo = el("img", { class: "px", src: photoOf(saved), alt: "Foto de treinadora da Leaf com o visual escolhido", width: 256, height: 256 });
  const walkers = SIDES.map(([, label]) => el("span", { class: "look-walk", role: "img", "aria-label": "O boneco do mapa andando " + label }));
  const map = el("div", { class: "look-map", title: "O boneco do mapa" }, ...walkers);
  const summary = el("p", { class: "look-sum" });
  const status = el("p", { class: "look-status", role: "status", "aria-live": "polite" });
  const save = el("button", { type: "button", class: "btn btn-red" }, icon("check"), el("span", null, "Salvar"));
  const reset = el("button", { type: "button", class: "btn btn-ghost" }, icon("rotate-ccw"), el("span", null, "Voltar ao padrão"));
  const tabs = el("div", { class: "seg", role: "tablist", "aria-label": "Vestimenta" });
  const grid = el("div", { class: "look-grid", role: "tabpanel" });
  const colors = el("div", { class: "look-colors" });

  function render(): void {
    const code = encode(look);
    photo.src = photoOf(code);
    walkers.forEach((walker, index) => (walker.style.backgroundImage = 'url("' + walkOf(code, SIDES[index]![0]) + '")'));
    summary.textContent = info.pecas.map((part) => part.nome + ": " + (part.itens.find((item) => item.id === look.pecas[part.parte])?.nome ?? "")).join(" · ");
    const changed = code !== saved;
    save.disabled = !canSave || !changed || !!saving;
    reset.disabled = code === info.padrao || !!saving;
    tabs.replaceChildren(
      ...info.pecas.map((part) =>
        el("button", { type: "button", role: "tab", "aria-selected": String(part.parte === tab), onclick: () => ((tab = part.parte), render()) }, part.nome),
      ),
    );
    const part = info.pecas.find((entry) => entry.parte === tab)!;
    grid.setAttribute("aria-label", part.nome);
    grid.replaceChildren(
      ...part.itens.map((item) => {
        const preview = wear(look, part.parte, item);
        const chosen = look.pecas[part.parte] === item.id;
        return el(
          "button",
          { type: "button", class: "look-item", "aria-pressed": String(chosen), title: item.nome, onclick: () => ((look = wear(look, part.parte, item)), render()) },
          el("span", { class: "look-thumb", style: "background-image:url(" + photoOf(encode(preview)) + ");" + THUMB[part.parte] }),
          el("span", { class: "look-name" }, item.nome),
        );
      }),
    );
    colors.replaceChildren(
      ...info.cores.map((part) =>
        el(
          "div",
          { class: "look-row", role: "group", "aria-label": "Cor: " + part.nome },
          el("span", { class: "look-label" }, part.nome),
          el(
            "div",
            { class: "look-swatches" },
            part.itens.map((item) =>
              el("button", {
                type: "button",
                class: "look-swatch",
                style: "--c:" + item.cor,
                title: item.nome,
                "aria-label": part.nome + ": " + item.nome,
                "aria-pressed": String(look.cores[part.parte] === item.id),
                onclick: () => ((look = { ...look, cores: { ...look.cores, [part.parte]: item.id } }), render()),
              }),
            ),
          ),
        ),
      ),
    );
    if (!saving && canSave) status.textContent = changed ? "Alterações ainda não salvas." : "Este é o visual salvo.";
  }

  function finish(result: { erro?: string; aviso?: string }, code: string): void {
    saving = null;
    stopListening?.();
    if (result.erro) {
      status.textContent = result.erro;
      toast(result.erro, { icon: "ban" });
    } else {
      saved = code;
      toast(result.aviso ?? "Visual salvo.", { img: photoOf(code) });
    }
    render();
    if (result.aviso && !result.erro) status.textContent = result.aviso;
  }

  async function submit(): Promise<void> {
    const code = encode(look);
    saving = { id: "", since: Date.now() };
    status.textContent = "Salvando… o bot está guardando o visual no seu jogo.";
    render();
    const reply = await fetch("/api/eu/visual", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ visual: code }) })
      .then(async (response) => (await response.json()) as { ok?: boolean; erro?: string; pedido?: { id: string } })
      .catch(() => ({ erro: "Não deu para falar com o site. Tente de novo." }) as { erro: string; pedido?: undefined });
    if (!reply.pedido) return finish({ erro: reply.erro ?? "Não deu para salvar agora." }, code);
    saving = { id: reply.pedido.id, since: Date.now() };
    const waiting = saving;
    // a resposta do bot chega pelo ao vivo; sem ele, o site pergunta de tempos em tempos
    const poll = async (): Promise<void> => {
      if (saving !== waiting) return;
      const state = await getJson<LookData>("/api/eu/visual");
      if (saving !== waiting) return;
      if (state?.resultado?.id === waiting.id) return finish(state.resultado, code);
      if (Date.now() - waiting.since > 45_000) return finish({ erro: "O bot não respondeu. Ele pode estar reiniciando: tente de novo em instantes." }, code);
      window.setTimeout(poll, 2000);
    };
    window.setTimeout(poll, 2000);
    stopListening = live.on("result", (result) => {
      if (saving === waiting && result.id === waiting.id) finish(result, code);
    });
  }

  save.addEventListener("click", () => void submit());
  reset.addEventListener("click", () => {
    look = decode(info.padrao);
    render();
  });

  const actions = canSave
    ? el("div", { class: "look-acts" }, save, reset)
    : el("div", { class: "look-acts" }, info.logado ? el("a", { class: "btn btn-ink", href: "/comandos" }, icon("sparkles"), "Começar a jogar") : el("a", { class: "btn btn-ink", href: "/entrar" }, icon("log-in"), "Entrar para salvar"), reset);
  const note = !canSave
    ? el("p", { class: "look-note" }, info.logado ? "Você ainda não começou o jogo no Discord. Dá para experimentar o visual aqui; para salvar, mande .cadastro e escolha a Leaf." : "Dá para experimentar à vontade. Para salvar, entre com o Discord (só quem joga com a Leaf muda o visual).")
    : info.bot === false
      ? el("p", { class: "look-note" }, "O bot não está respondendo agora: dá para montar o visual, mas ele só salva quando o bot voltar.")
      : null;

  root.replaceChildren(
    el("a", { class: "back", href: "/perfil" }, icon("arrow-left"), el("span", null, "Perfil")),
    el("div", { class: "page-h" }, el("div", null, el("h1", null, "Personagem"), el("p", null, "Monte a sua treinadora. A foto aparece no cartão de treinador, nas batalhas entre jogadores, no Hall of Fame e no site; o boneco aparece no mapa do jogo e no mapa do site."))),
    el(
      "div",
      { class: "look" },
      el("section", { class: "look-preview", "aria-label": "Prévia" }, el("div", { class: "look-photo" }, photo), map, summary, actions, status, note),
      el(
        "section",
        { class: "look-edit", "aria-label": "Editar o visual" },
        el("div", { class: "look-block" }, el("h2", null, "Vestimenta"), tabs, grid),
        el("div", { class: "look-block" }, el("h2", null, "Cores"), colors),
      ),
    ),
  );
  render();
  live.start();
}
