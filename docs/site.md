# Site

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

Junto com o bot há o site [slidedex.squareweb.app](https://slidedex.squareweb.app) (`.site` manda o link). Ele sobe com `npm run site` e fica em `src/site`.

## O que tem

- **Início:** a saudação, o mapa ao vivo seguindo você (ou quem jogou por último), o seu jogo do lado (insígnias, Pokédex, tempo), o **Acontecendo** do servidor (capturas, insígnias, batalhas, trocas, evoluções e conquistas, com filtro), quem está online e o Pokémon da semana.
- **Mapa:** Kanto e as Sevii Islands em tela cheia, com quem está jogando agora, as pessoas, placas, portas e itens de cada lugar e a [viagem pelo site](viagem.md#pelo-site).
- **Ranking:** Semana do chat, Pokédex, Insígnias, Passos e Hall of Fame (só as abas que têm dado), com pódio e a sua linha destacada.
- **Perfil:** o cartão de treinador (ID, título, dinheiro, Pokédex, tempo de jogo, insígnias), onde a pessoa está agora, a equipe, o placar e as conquistas com o progresso.
- **Pokédex:** os 386 com busca, filtro por tipo, "só os que o servidor já tem" e "só os que dá para pegar no jogo"; cada um abre numa gaveta (setas para o vizinho, Esc fecha) e tem a página completa. No topo, as abas Pokémon, Golpes, Itens e NPCs levam às outras listas da central de consulta.
- **NPCs:** as 1.124 pessoas do mapa de Kanto e das Sevii Islands, separadas por lugar, com filtro por tipo (treinadores, líderes de ginásio, Elite dos Quatro e Campeão, rival, lojas e pessoas), por lugar e por classe de treinador, e busca por nome, classe, lugar ou Pokémon. Cada treinador mostra a equipe com os níveis e o prêmio, e tem uma página própria (`/npcs/<classe>-<nome>`) com a foto, as falas, os golpes de cada Pokémon e, no rival, uma equipe para cada inicial. O lugar leva ao marcador no mapa.
- **Como jogar:** os passos do cadastro ao primeiro Pokémon e os comandos (clicar copia).
- **Entrar:** o login com o Discord, com o mapa ao vivo do lado.
- Modo escuro (o botão da lua; sem escolha, segue o sistema) e, no celular, as abas embaixo: Início, Mapa, Ranking, Pokédex e Você.

## Quem vê o quê

- Sem entrar: o Início, o mapa (com os bonecos, sem nomes), a Pokédex e o Como jogar.
- Perfil e ranking pedem login.
- Nomes (no mapa, no Acontecendo, nos perfis e no ranking) aparecem só para quem divide um servidor do Discord com a pessoa. Os servidores em si nunca saem do site.
- O login pede `identify guilds`: o site confere se a pessoa está num dos servidores do bot. Com `DISCORD_GUILD_ID` no ambiente do site (um ou vários ids separados por vírgula), vale essa lista, que também filtra os pontos da Semana do chat; sem ela, valem os servidores vistos nos jogadores sincronizados.

## Mapa

- O seletor **Ir para…** tem busca e organiza os lugares por cidade, rota e ilha, cada um com os prédios e andares de dentro.
- Abrir o mapa já leva até você (a não ser que o link aponte para outro lugar ou jogador: `/mapa?local=MAP_…`, `/mapa?jogador=<id>`, ou `/mapa?local=MAP_…&npc=MAP_…:<id>`, que já abre com a pessoa escolhida).
- O painel tem duas abas: **Jogadores** (quem está jogando e quem jogou há pouco) e **Lugar** (o que tem em cada ponto, os Pokémon da área e a viagem). No computador dá para recolher o painel; recolhido, o botão **Jogadores** (com quantos estão online) no canto de cima o traz de volta. No celular ele é uma gaveta.
- Clicar num jogador abre o cartão dele (onde está, insígnias, título, equipe) com **Ver perfil** e **Seguir** (o mapa vai junto com o boneco até arrastar ou parar).
- Camadas: jogadores, pessoas, placas, portas, itens e **Meu jogo** (o mapa no ponto da sua história).
- No celular, a pinça segue os dedos, com zoom e arrastar ao mesmo tempo.

## Ao vivo

- Cada navegador abre um WebSocket em `/api/ao-vivo` e recebe na hora quem andou, a resposta do bot aos pedidos de viagem e os acontecimentos novos.
- O bot manda o progresso em `POST /api/sincronizar` (com o perfil e os números do ranking de cada jogador) e os acontecimentos em `POST /api/bot/eventos`, os dois com o `SITE_SYNC_TOKEN`. Os últimos 80 acontecimentos ficam em `storage/site/eventos.json`.

## Código

- O servidor fica dividido por assunto: `server.ts` monta tudo; `routes/api.ts`, `routes/auth.ts`, `routes/images.ts`, `routes/pages.ts` e `routes/live.ts` atendem cada parte; `views.ts` (o que cada pessoa vê de cada jogador), `community.ts` (perfil, ranking, donos na Pokédex), `feed.ts` (Acontecendo), `status.ts` (online, estado e balão de cada boneco) e `npcs.ts` + `npcPages.ts` (a lista de NPCs, montada dos mapas e dos treinadores do jogo).
- O navegador roda módulos TypeScript em `src/site/client` (`main.ts` escolhe a tela pelo `data-page` do body). O servidor empacota tudo com o esbuild ao subir, guarda na memória e serve em `/static/site.js?v=<versão>`; `npm run site:build` grava uma cópia em `dist/site` só para conferir o tamanho.
- O visual está em `src/site/public/site.css` (tokens de cor, raio e sombra, com o modo escuro). O fim do arquivo é o **Tema Pokédex**: a faixa vermelha, o fundo listrado, a moldura das janelas do FireRed (desenhada no CSS, então vale também no escuro) e a fonte do jogo nos títulos, no menu e nos botões grandes (servida em `/fonte/frlg.ttf`). As fontes redondas (M PLUS Rounded 1c e Inter, licença OFL) ficam em `src/site/public/fonts`.
- `npm run typecheck` confere o servidor e o cliente (`src/site/client/tsconfig.json`, com os tipos do navegador).

## Bot e site

- O bot manda as posições, o perfil dos jogadores e os acontecimentos, e busca os pedidos de viagem feitos no site, com o `SITE_SYNC_TOKEN` (veja [Configuração](configuracao.md#variáveis-de-ambiente)).
- O login com Discord usa `DISCORD_CLIENT_SECRET` e `SITE_SESSION_SECRET`, só no processo do site. Sessões de antes desta versão pedem login de novo (agora com a lista de servidores).
