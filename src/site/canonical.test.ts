import assert from "node:assert/strict";
import test from "node:test";
import { canonicalRedirect } from "./canonical.js";

test("site: o endereço antigo da Square manda as páginas para o domínio oficial", () => {
  const official = "https://slidedex.site";
  assert.equal(canonicalRedirect(official, "slidedex.squareweb.app", "GET", "/mapa?local=MAP_PALLET_TOWN"), "https://slidedex.site/mapa?local=MAP_PALLET_TOWN");
  assert.equal(canonicalRedirect(official, "slidedex.squareweb.app", "HEAD", "/"), "https://slidedex.site/");
  // a API e o POST continuam no endereço antigo (o bot sincroniza por ele)
  assert.equal(canonicalRedirect(official, "slidedex.squareweb.app", "GET", "/api/jogadores"), undefined);
  assert.equal(canonicalRedirect(official, "slidedex.squareweb.app", "POST", "/entrar"), undefined);
  // já no oficial, em localhost ou sem SITE_URL: nada
  assert.equal(canonicalRedirect(official, "slidedex.site", "GET", "/"), undefined);
  assert.equal(canonicalRedirect(official, "localhost:8787", "GET", "/"), undefined);
  assert.equal(canonicalRedirect(undefined, "slidedex.squareweb.app", "GET", "/"), undefined);
  assert.equal(canonicalRedirect("https://slidedex.squareweb.app", "slidedex.squareweb.app", "GET", "/"), undefined);
});
