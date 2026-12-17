(() => {
  const root = document.getElementById("look");
  if (!root) return;
  const partsBox = document.getElementById("look-parts");
  const sprite = document.getElementById("look-sprite");
  const msg = document.getElementById("look-msg");
  const actions = document.getElementById("look-actions");
  const FACINGS = ["down", "left", "up", "right"];
  const text = (value, scheme) => "/img/ui/texto.png?t=" + encodeURIComponent(value) + (scheme ? "&c=" + scheme : "");
  const img = (value, scheme) => {
    const node = document.createElement("img");
    node.className = "px";
    node.src = text(value, scheme);
    node.alt = value;
    return node;
  };
  let info = null;
  let look = [];
  let saved = "";
  let row = 0;
  let facing = 0;
  let waiting = null;

  /** A caixa de mensagem do jogo: quebra em linhas curtas, cada uma na fonte do FRLG. */
  function say(message, link) {
    const lines = [];
    let line = "";
    for (const word of message.split(" ")) {
      if ((line + " " + word).trim().length > 34 && line) {
        lines.push(line);
        line = word;
      } else line = (line + " " + word).trim();
    }
    if (line) lines.push(line);
    msg.replaceChildren(...lines.slice(0, 3).map((entry) => {
      const div = document.createElement("div");
      div.append(img(entry));
      return div;
    }));
    msg.setAttribute("aria-label", message);
    if (link) {
      const a = document.createElement("a");
      a.className = "gba-btn inline";
      a.href = link.href;
      a.append(img(link.label));
      msg.append(a);
    }
  }

  const code = () => look.map((value) => value.toString(36)).join("");

  function draw() {
    const who = info.menina ? "green" : "red";
    const current = code();
    const suffix = /^0+$/.test(current) ? "" : "-" + current;
    const version = (document.body.dataset.look ? "?v=" + document.body.dataset.look : "");
    sprite.src = "/img/personagem/" + who + "-" + FACINGS[facing] + suffix + ".png" + version;
    const person = info.menina ? "leaf" : "red";
    document.getElementById("look-photo").src = "/img/foto/" + person + "-frente" + suffix + ".png" + version;
    document.getElementById("look-back").src = "/img/foto/" + person + "-costas" + suffix + ".png" + version;
    partsBox.querySelectorAll(".look-row").forEach((node, index) => {
      const part = info.partes[index];
      const swatch = part.cores[look[index]];
      node.classList.toggle("on", index === row);
      node.setAttribute("aria-selected", index === row ? "true" : "false");
      const chip = node.querySelector(".swatch");
      chip.querySelectorAll("i").forEach((cell, tone) => (cell.style.background = swatch.tons ? swatch.tons[tone] : ""));
      chip.classList.toggle("orig", !swatch.tons);
      const name = node.querySelector(".cname");
      name.replaceChildren(img(swatch.nome.toUpperCase()));
      node.setAttribute("aria-label", part.nome + ": " + swatch.nome);
    });
    document.getElementById("look-save").disabled = current === saved;
  }

  function change(index, step) {
    const size = info.partes[index].cores.length;
    look[index] = (look[index] + step + size) % size;
    row = index;
    draw();
    if (["head", "body", "cap"].includes(info.partes[index].id)) say("Cabelo e chapéu vão no boneco do mapa e do .jogar (a pé, de Bicycle e surfando); a roupa, no boneco a pé. Nas fotos ficam só as cores.");
  }

  function build() {
    partsBox.replaceChildren(
      ...info.partes.map((part, index) => {
        const node = document.createElement("div");
        node.className = "look-row";
        node.setAttribute("role", "option");
        node.tabIndex = -1;
        const label = document.createElement("span");
        label.className = "plabel";
        label.append(img(part.nome.toUpperCase()));
        const prev = document.createElement("button");
        prev.type = "button";
        prev.className = "gba-arrow left";
        prev.setAttribute("aria-label", part.nome + ": cor anterior");
        prev.addEventListener("click", () => change(index, -1));
        const next = document.createElement("button");
        next.type = "button";
        next.className = "gba-arrow";
        next.setAttribute("aria-label", part.nome + ": próxima cor");
        next.addEventListener("click", () => change(index, 1));
        const chip = document.createElement("span");
        chip.className = "swatch";
        chip.append(document.createElement("i"), document.createElement("i"), document.createElement("i"));
        const name = document.createElement("span");
        name.className = "cname";
        const pick = document.createElement("span");
        pick.className = "pick";
        pick.append(prev, chip, name, next);
        node.append(label, pick);
        node.addEventListener("click", (event) => {
          if (event.target.closest("button")) return;
          row = index;
          draw();
        });
        return node;
      }),
    );
  }

  async function poll(id) {
    for (let tries = 0; tries < 20 && waiting === id; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const data = await fetch("/api/eu/visual", { credentials: "same-origin" }).then((response) => response.json()).catch(() => null);
      if (!data || waiting !== id) continue;
      if (data.resultado && data.resultado.id === id) {
        waiting = null;
        say(data.resultado.erro || data.resultado.aviso || "Pronto!");
        return;
      }
    }
    if (waiting === id) {
      waiting = null;
      say("O bot não respondeu. O site já mostra o visual novo; tente salvar de novo daqui a pouco.");
    }
  }

  async function save() {
    const current = code();
    if (current === saved || waiting) return;
    say("Salvando…");
    const response = await fetch("/api/eu/visual", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ visual: current }) }).catch(() => null);
    const data = response ? await response.json().catch(() => ({})) : { erro: "Sem conexão com o site." };
    if (!response || !response.ok || data.erro) {
      say(data.erro || "Não deu para salvar agora.");
      return;
    }
    saved = current;
    draw();
    waiting = data.pedido.id;
    say("Visual salvo no site! Avisando o bot do Discord…");
    void poll(waiting);
  }

  document.getElementById("look-left").addEventListener("click", () => {
    facing = (facing + 1) % 4;
    draw();
  });
  document.getElementById("look-right").addEventListener("click", () => {
    facing = (facing + 3) % 4;
    draw();
  });
  document.getElementById("look-save").addEventListener("click", save);
  document.getElementById("look-random").addEventListener("click", () => {
    look = info.partes.map((part) => Math.floor(Math.random() * part.cores.length));
    draw();
  });
  document.getElementById("look-reset").addEventListener("click", () => {
    look = info.partes.map(() => 0);
    draw();
  });
  root.addEventListener("keydown", (event) => {
    if (!info || event.target.closest("input, textarea")) return;
    const keys = { ArrowUp: () => (row = (row + info.partes.length - 1) % info.partes.length), ArrowDown: () => (row = (row + 1) % info.partes.length), ArrowLeft: () => change(row, -1), ArrowRight: () => change(row, 1), Enter: () => void save() };
    const run = keys[event.key];
    if (!run || (event.key === "Enter" && event.target.closest("button, a"))) return;
    event.preventDefault();
    run();
    draw();
  });
  root.tabIndex = -1;

  fetch("/api/eu/visual", { credentials: "same-origin" })
    .then((response) => response.json())
    .then((data) => {
      if (!data.logado) {
        say("Entre com o Discord para escolher o visual do seu personagem.", { href: "/entrar", label: "ENTRAR" });
        return;
      }
      if (!data.jogo) {
        say("Você ainda não começou o jogo. Use .jogar no Discord e volte aqui.");
        return;
      }
      info = data;
      look = [...data.visual].map((char) => parseInt(char, 36));
      saved = code();
      build();
      actions.hidden = false;
      draw();
      say(data.bot ? "Escolha as cores e aperte SALVAR." : "O bot está reiniciando: dá para escolher, mas salve daqui a pouco.");
      root.focus({ preventScroll: true });
    })
    .catch(() => say("Não deu para carregar agora. Tente de novo."));
})();
