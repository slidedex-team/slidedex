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
      if (me.jogo) {
        const who = me.jogo.menina ? "green" : "red";
        const sprite = img("/img/personagem/" + who + "-down" + (me.jogo.visual ? "-" + me.jogo.visual : "") + ".png" + (document.body.dataset.look ? "?v=" + document.body.dataset.look : ""), "", "px acct-sprite");
        sprite.width = 32;
        sprite.height = 64;
        head.append(sprite);
      }
      const info = document.createElement("div");
      info.className = "acct-info";
      info.append(img(text(me.nome.slice(0, 24), "azul"), me.nome, "px"));
      if (me.jogo) info.append(img(text(me.jogo.lugar.slice(0, 24)), me.jogo.lugar, "px"));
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
