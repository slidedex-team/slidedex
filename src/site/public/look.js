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
  const STYLES = ["head", "body", "cap"];
  const version = () => (document.body.dataset.look ? "?v=" + document.body.dataset.look : "");
  /** O boneco do mapa com um visual (de frente, a não ser que diga outro lado). */
  const spriteUrl = (values, side) => {
    const current = values.map((value) => value.toString(36)).join("");
    return "/img/personagem/" + (info.menina ? "green" : "red") + "-" + (side || "down") + (/^0+$/.test(current) ? "" : "-" + current) + ".png" + version();
  };
  /** A miniatura de uma opção: o boneco com ela (o cabelo sem chapéu por cima, o chapéu e a roupa como ficam). */
  const thumbLook = (index, value) => {
    const values = [...look];
    values[index] = value;
    if (info.partes[index].id === "head") values[info.partes.findIndex((part) => part.id === "cap")] = 1;
    return values;
  };
  let info = null;
  let look = [];
  let gallery = null;
  let saved = "";
  let row = 0;
  let facing = 0;
  let waiting = null;

  /** A caixa de mensagem do jogo: quebra em linhas curtas, cada uma na fonte do FRLG. */
  function say(message, link) {
    const lines = [];
    let line = "";
    // a fonte do jogo tem uns 12 px por letra: a linha cabe na caixa (34 letras no computador, menos no celular)
    const width = Math.min(34, Math.max(16, Math.floor((msg.clientWidth - 24) / 12)));
    for (const word of message.split(" ")) {
      if ((line + " " + word).trim().length > width && line) {
        lines.push(line);
        line = word;
      } else line = (line + " " + word).trim();
    }
    if (line) lines.push(line);
    msg.replaceChildren(...lines.map((entry) => {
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
    const current = code();
    const suffix = /^0+$/.test(current) ? "" : "-" + current;
    sprite.src = spriteUrl(look, FACINGS[facing]);
    const person = info.menina ? "leaf" : "red";
    document.getElementById("look-photo").src = "/img/foto/" + person + "-frente" + suffix + ".png" + version();
    document.getElementById("look-back").src = "/img/foto/" + person + "-costas" + suffix + ".png" + version();
    if (gallery) {
      gallery.querySelectorAll(".look-cell").forEach((cell, value) => cell.setAttribute("aria-checked", value === look[gallery.part] ? "true" : "false"));
      if (STYLES.includes(info.partes[gallery.part].id)) gallery.querySelectorAll(".look-cell .thumb").forEach((thumb, value) => (thumb.style.backgroundImage = "url(" + spriteUrl(thumbLook(gallery.part, value)) + ")"));
      document.getElementById("look-save").disabled = current === saved;
      return;
    }
    partsBox.querySelectorAll(".look-row").forEach((node, index) => {
      const part = info.partes[index];
      const swatch = part.cores[look[index]];
      node.classList.toggle("on", index === row);
      node.setAttribute("aria-selected", index === row ? "true" : "false");
      const chip = node.querySelector(".swatch");
      if (STYLES.includes(part.id)) chip.style.backgroundImage = "url(" + spriteUrl(thumbLook(index, look[index])) + ")";
      else {
        chip.querySelectorAll("i").forEach((cell, tone) => (cell.style.background = swatch.tons ? swatch.tons[tone] : ""));
        chip.classList.toggle("orig", !swatch.tons);
      }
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
    hint(index);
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
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "swatch" + (STYLES.includes(part.id) ? " thumb " + part.id : "");
        chip.setAttribute("aria-label", part.nome + ": ver todas as opções");
        chip.title = "Ver todas as opções";
        if (!STYLES.includes(part.id)) chip.append(document.createElement("i"), document.createElement("i"), document.createElement("i"));
        chip.addEventListener("click", () => open(index));
        const name = document.createElement("button");
        name.type = "button";
        name.className = "cname";
        name.title = "Ver todas as opções";
        name.addEventListener("click", () => open(index));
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

  /** O guarda-roupa de uma parte: todas as opções lado a lado (o boneco com cada estilo, ou os 3 tons de cada cor). */
  function open(index) {
    row = index;
    const part = info.partes[index];
    const style = STYLES.includes(part.id);
    const box = document.createElement("div");
    box.className = "look-gallery";
    box.part = index;
    const opened = Date.now();
    const head = document.createElement("div");
    head.className = "look-ghead";
    const title = document.createElement("span");
    title.className = "gtitle";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "gba-btn";
    back.append(img("VOLTAR"));
    back.addEventListener("click", close);
    head.append(title, back);
    const grid = document.createElement("div");
    grid.className = "look-cells " + (style ? part.id : "colors");
    grid.setAttribute("role", "radiogroup");
    grid.setAttribute("aria-label", part.nome);
    const caption = (value) => title.replaceChildren(img((part.nome + ": " + part.cores[value].nome).toUpperCase()));
    part.cores.forEach((option, value) => {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "look-cell";
      cell.setAttribute("role", "radio");
      cell.setAttribute("aria-label", option.nome);
      cell.title = option.nome;
      const face = document.createElement("span");
      if (style) face.className = "thumb " + part.id;
      else {
        face.className = "swatch big" + (option.tons ? "" : " orig");
        for (let tone = 0; tone < 3; tone++) {
          const stripe = document.createElement("i");
          if (option.tons) stripe.style.background = option.tons[tone];
          face.append(stripe);
        }
      }
      cell.append(face);
      cell.addEventListener("click", () => {
        // o mesmo clique que abriu o guarda-roupa não escolhe nada
        if (Date.now() - opened < 350) return;
        look[index] = value;
        caption(value);
        draw();
        hint(index);
      });
      cell.addEventListener("mouseenter", () => caption(value));
      cell.addEventListener("focus", () => caption(value));
      cell.addEventListener("mouseleave", () => caption(look[index]));
      grid.append(cell);
    });
    box.append(head, grid);
    gallery = box;
    partsBox.replaceChildren(box);
    caption(look[index]);
    draw();
    grid.children[look[index]]?.focus({ preventScroll: false });
  }

  function close() {
    if (!gallery) return;
    gallery = null;
    build();
    draw();
    partsBox.querySelectorAll(".look-row")[row]?.querySelector(".cname")?.focus();
  }

  function hint(index) {
    if (STYLES.includes(info.partes[index].id)) say("Cabelo e chapéu vão no boneco do mapa e na foto de frente; na de costas, o chapéu e o cabelo comprido também. A roupa vai no boneco a pé; nas fotos e de Bicycle, só as cores dela.");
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
    if (current === saved || waiting || !info.jogo) return;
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
    if (gallery) close();
    look = info.partes.map((part) => Math.floor(Math.random() * part.cores.length));
    draw();
  });
  document.getElementById("look-reset").addEventListener("click", () => {
    if (gallery) close();
    look = info.partes.map(() => 0);
    draw();
  });
  root.addEventListener("keydown", (event) => {
    if (!info || event.target.closest("input, textarea")) return;
    if (gallery) {
      const cells = [...gallery.querySelectorAll(".look-cell")];
      const at = cells.indexOf(document.activeElement);
      const columns = Math.max(1, Math.round(gallery.querySelector(".look-cells").clientWidth / (cells[0].offsetWidth + 6)));
      const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
      if (event.key === "Escape" || event.key === "Backspace") {
        event.preventDefault();
        close();
      } else if (move && at >= 0) {
        event.preventDefault();
        cells[Math.min(cells.length - 1, Math.max(0, at + move))].focus();
      }
      return;
    }
    if (event.key === " " && !event.target.closest("button, a")) {
      event.preventDefault();
      open(row);
      return;
    }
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
      if ((!data.logado || !data.jogo) && data.partes) {
        // o provador: monta o visual do Red ou da Leaf, mas só salva quem entrou e já tem o jogo
        info = data;
        look = [...data.visual].map((char) => parseInt(char, 36));
        saved = code();
        build();
        actions.hidden = false;
        document.getElementById("look-save").hidden = true;
        const who = document.getElementById("look-who");
        who.hidden = false;
        who.addEventListener("click", () => {
          if (gallery) close();
          info.menina = !info.menina;
          info.partes = info.menina ? data.partesMenina : data.partes;
          who.replaceChildren(img(info.menina ? "RED" : "LEAF"));
          who.setAttribute("aria-label", info.menina ? "Ver o Red" : "Ver a Leaf");
          build();
          draw();
        });
        draw();
        if (!data.logado) say("Experimente à vontade! Para salvar o visual, entre com o Discord.", { href: "/entrar", label: "ENTRAR" });
        else say("Experimente à vontade! Para salvar, comece o jogo com .jogar no Discord e volte aqui.");
        return;
      }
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
