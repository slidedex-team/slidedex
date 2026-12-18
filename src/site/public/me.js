(() => {
  const slot = document.getElementById("me");
  if (!slot) return;
  const text = (value, scheme) => "/img/ui/texto.png?t=" + encodeURIComponent(value) + (scheme ? "&c=" + scheme : "");
  const img = (src, alt, className) => {
    const node = document.createElement("img");
    node.src = src;
    node.alt = alt;
    if (className) node.className = className;
    return node;
  };
  fetch("/api/eu", { credentials: "same-origin" })
    .then((response) => response.json())
    .then((me) => {
      if (!me.configurado) {
        slot.hidden = true;
        return;
      }
      if (!me.logado) return;
      // a conta: o botão abre o menu, como o START do jogo (moldura e fonte do FRLG)
      const button = document.createElement("button");
      button.type = "button";
      button.className = "who";
      button.setAttribute("aria-haspopup", "menu");
      button.setAttribute("aria-expanded", "false");
      const avatar = img(me.avatar, "");
      avatar.width = 26;
      avatar.height = 26;
      const name = document.createElement("span");
      name.textContent = me.nome;
      const caret = document.createElement("span");
      caret.className = "caret";
      caret.setAttribute("aria-hidden", "true");
      button.append(avatar, name, caret);

      const menu = document.createElement("div");
      menu.className = "gba-win acct";
      menu.setAttribute("role", "menu");
      menu.hidden = true;
      const head = document.createElement("div");
      head.className = "acct-head";
      const info = document.createElement("div");
      info.className = "acct-info";
      // o personagem como está agora (a pé, de Bicycle ou surfando), onde e o que está fazendo; no mapa, muda ao vivo
      const sprite = img("", "", "px acct-sprite");
      const place = img("", "", "px");
      const doing = img("", "", "px");
      const show = (game) => {
        const who = game.menina ? "green" : "red";
        const size = { bike: [64, 64], surf: [64, 80] }[game.forma] || [32, 64];
        sprite.src = "/img/personagem/" + who + "-down" + (game.forma ? "-" + game.forma : "") + (game.visual ? "-" + game.visual : "") + ".png" + (document.body.dataset.look ? "?v=" + document.body.dataset.look : "");
        [sprite.width, sprite.height] = size;
        place.src = text(game.lugar.slice(0, 24));
        place.alt = game.lugar;
        doing.hidden = !game.estado;
        if (game.estado) {
          const label = game.estado.charAt(0).toUpperCase() + game.estado.slice(1);
          doing.src = text(label.slice(0, 28));
          doing.alt = label;
        }
      };
      info.append(img(text(me.nome.slice(0, 24), "azul"), me.nome, "px"));
      if (me.jogo) {
        show(me.jogo);
        head.append(sprite);
        info.append(place, doing);
        window.addEventListener("slidedex:estado", (event) => show(Object.assign(me.jogo, event.detail)));
      }
      head.append(info);
      const items = [
        ...(me.jogo ? [["/mapa?eu=1", "VER NO MAPA", "Ver no mapa"]] : []),
        ["/personagem", "PERSONAGEM", "Personagem"],
        ["/sair", "SAIR", "Sair"],
      ].map(([href, label, alt]) => {
        const a = document.createElement("a");
        a.href = href;
        a.className = "gba-item";
        a.setAttribute("role", "menuitem");
        a.append(img(text(label), alt, "px"));
        return a;
      });
      menu.append(head, ...items);

      const open = (show) => {
        menu.hidden = !show;
        button.setAttribute("aria-expanded", show ? "true" : "false");
        if (show) items[0].focus();
      };
      button.addEventListener("click", () => open(menu.hidden));
      document.addEventListener("click", (event) => {
        if (!menu.hidden && !slot.contains(event.target)) open(false);
      });
      menu.addEventListener("keydown", (event) => {
        const index = items.indexOf(document.activeElement);
        if (event.key === "Escape") {
          open(false);
          button.focus();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
        }
      });
      slot.replaceChildren(button, menu);
      document.documentElement.dataset.logado = "1";
      window.dispatchEvent(new CustomEvent("slidedex:eu", { detail: me }));
    })
    .catch(() => {});
})();
