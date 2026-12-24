# Site

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

Junto com o bot há o site [slidedex.squareweb.app](https://slidedex.squareweb.app) (`.site` manda o link). Ele sobe com `npm run site` e fica em `src/site`.

## O que tem

- **Início:** a saudação, o mapa ao vivo seguindo você (ou quem jogou por último), o seu jogo do lado (insígnias, Pokédex, tempo), o **Acontecendo** do servidor (capturas, insígnias, batalhas, trocas, evoluções e conquistas, com filtro), quem está online e o Pokémon da semana.
- **Mapa:** Kanto e as Sevii Islands (ou [Hoenn](#hoenn), para quem joga lá) em tela cheia, com quem está jogando agora, as pessoas, placas, portas e itens de cada lugar e a [viagem pelo site](viagem.md#pelo-site), com os trajetos Mais rápido, Menos mato, Sem treinadores e Todos os treinadores (enquanto o caminho é calculado, os trajetos aparecem como esqueleto com a Poké Ball girando).
- **Ranking:** Semana do chat, Pokédex, Insígnias, Passos e Hall da Fama (só as abas que têm dado), com pódio e a sua linha destacada.
- **Perfil:** o Cartão de Treinador (ID, título, dinheiro, Pokédex, tempo de jogo, insígnias), onde a pessoa está agora, a equipe, o placar e as conquistas com o progresso.
- **Pokédex:** os 386 com busca, filtro por tipo, "só os que o servidor já tem" e "só os que dá para pegar no jogo"; cada um abre numa gaveta (setas para o vizinho, Esc fecha) e tem a página completa. No topo, as abas Pokémon, Golpes, Itens e NPCs levam às outras listas da central de consulta.
- **NPCs:** as 1.124 pessoas do mapa de Kanto e das Sevii Islands, separadas por lugar, com filtro por tipo (treinadores, líderes de ginásio, Elite dos Quatro e Campeão, rival, lojas e pessoas), por lugar e por classe de treinador, e busca por nome, classe, lugar ou Pokémon. Cada treinador mostra a equipe com os níveis e o prêmio, e tem uma página própria (`/npcs/<classe>-<nome>`) com a foto, as falas, os golpes de cada Pokémon e, no rival, uma equipe para cada inicial. O lugar leva ao marcador no mapa.
- **Pokémon Box** (`/pokemon-box`, no menu da conta e no seu perfil): leva um Pokémon de um save para o outro ([como funciona](#hoenn)). Para quem só joga em Kanto, a página mostra esse save e avisa que a transferência abre junto com Hoenn. O PC aparece para escolher quem vai: a caixa como no FireRed, a equipe, as 14 caixas em miniatura e a busca (nome, tipo, faixa de nível e só brilhantes). Clicar num Pokémon abre o resumo numa gaveta, sem IVs nem EVs, como no jogo; o ovo não diz a espécie. **A página não arruma o PC**: guardar, retirar, mover, soltar, dar nome e trocar o papel de parede é no PC do Centro Pokémon, no `.jogar`. Quem chegou com o PC de antes do limite de 420 cheio aparece em "Sem vaga".
- **Como jogar** (`/tutorial`): seis aulas para digitar e clicar, com as telas gravadas do bot numa conversa do Discord: criar o treinador, andar pela casa, batalhar e capturar, curar a equipe, viajar pelo mapa e testar os comandos. O comando digitado é corrigido letra por letra, o botão que falta apertar pisca, o errado treme em vermelho, e as aulas feitas ficam guardadas no navegador. A tela é fixa, do tamanho da janela: a imagem e os botões se ajustam ao espaço e nada rola. As telas vêm de `npx tsx tools/site/tutorial.ts`, que joga no bot de verdade num banco na memória e grava em `assets/tutorial` (fora do git): rode de novo quando as telas do bot mudarem e mande a pasta para o app do site.
- **Comandos** (`/comandos`): os comandos (clicar copia) e o que mais existe no jogo.
- **Jogadores:** todo mundo do servidor com a foto, o título, as insígnias, a Pokédex e se está jogando agora (ou há quanto tempo foi visto), com busca, ordem (jogando agora, insígnias, Pokémon ou nome) e "só quem está jogando". Fica junto do Ranking (abas no topo) e no rodapé.
- **Torneio:** o [torneio](torneio.md) de cada servidor seu, ao vivo: as inscrições, a chave com uma coluna por rodada (quem passou, por W.O. ou sorteio, quem já chamou a batalha e a sua partida em destaque) e o campeão. Fica na terceira aba, junto do Ranking e de Jogadores, e o site avisa na hora quando uma rodada começa.
- **Busca:** o campo no topo (ou as teclas `/` e `Ctrl+K`) procura jogadores, Pokémon (também pelo número), golpes, itens, NPCs e lugares do mapa ao mesmo tempo, com as setas e Enter. No celular ela abre em tela cheia.
- **Entrar:** a única tela aberta para quem não entrou: o logo, uma frase, o botão **Entrar com o Discord** e o aviso de que o site é só para quem joga no servidor. Mostra o motivo quando não deu (conta fora do servidor, sessão expirada, login cancelado ou com erro) e, depois do Discord, volta para a página que a pessoa tentou abrir.
- No **Acontecendo**, o Pokémon leva à Pokédex, o jogador ao perfil e o lugar ao mapa.
- Modo escuro (o botão da lua; sem escolha, segue o sistema) e, no celular, as abas embaixo: Início, Mapa, Ranking, Pokédex e Você.
- Nada de conteúdo provisório: enquanto uma tela carrega aparece o esqueleto com o formato do que vai chegar, e as ações (salvar, abrir o mapa, trocar de lugar no mapa) mostram a Poké Ball girando. A primeira tela já vem com os dados dentro da página, então abre pronta.

## Quem vê o quê

- **O site inteiro pede login** com o Discord de quem está num dos servidores permitidos (`gate.ts`). Ficam abertos só: `/entrar`, `/entrar/ir`, `/entrar/discord` (a volta do Discord), `/sair`, `/saude`, `/static/*` (o app e as fontes), `/fonte/frlg.ttf` e as imagens fixas de Pokémon e itens (`/img/pokemon/…`, `/img/item/…`), que não contam nada de ninguém.
- **Aberto para todo mundo:** `/tutorial` (o Como jogar) e as imagens dele, até sem login e para quem está na waitlist. São telas gravadas, sem nada da partida de ninguém.
- Sem login: as outras páginas vão para `/entrar?volta=<página>` (a volta só aceita caminhos deste site); a API, as imagens do jogo (mapa, bonecos, fotos, insígnias) e os pedidos que não são GET respondem **401** com `{ erro, entrar }`; o WebSocket `/api/ao-vivo` responde **401** antes de abrir.
- Sessão de quem não está mais no servidor (`erro=servidor`) ou de antes da lista de servidores (`erro=expirou`) é apagada, com o motivo na tela de entrar.
- O bot passa com o `SITE_SYNC_TOKEN` (`/api/sincronizar`, `/api/bot/pedidos`, `/api/bot/resultados`, `/api/bot/eventos` e `/img/viagem/<id>.png`).
- **Cache:** tudo o que pede login sai `private` com `Vary: Cookie` (`private, no-store` nas páginas e na API; `private, max-age=86400` nas imagens do mapa, que têm a versão no endereço; o `/api/mapa` com a versão certa no endereço sai `private, max-age=31536000, immutable`, porque é igual para todo mundo e só muda com um deploy). Nada disso fica na CDN. As páginas levam `noindex, nofollow`.
- Nomes (no mapa, no Acontecendo, nos perfis e no ranking) aparecem só para quem divide um servidor do Discord com a pessoa. Os servidores em si nunca saem do site.
- **O PC é só de quem é dono:** `/api/eu/pc` não aceita `?de=`; o site pede ao bot o PC do `userId` da sessão e só aceita a resposta que tem o id e o `userId` do pedido em andamento (uma resposta com o id de um e o jogador de outro é descartada). O PC nunca vai pelo ao vivo (WebSocket), só na resposta da própria pessoa.
- O login pede `identify guilds`: o site confere se a pessoa está num dos servidores do bot. Com `DISCORD_GUILD_ID` no ambiente do site (um ou vários ids separados por vírgula), vale essa lista, que também filtra os pontos da Semana do chat; sem ela, valem os servidores vistos nos jogadores sincronizados (sem nenhum jogador ainda, qualquer conta entra).

## Mapa

- O seletor **Ir para…** tem busca e organiza os lugares por cidade, rota e ilha, cada um com os prédios e andares de dentro.
- Abrir o mapa já leva até você (a não ser que o link aponte para outro lugar ou jogador: `/mapa?local=MAP_…`, `/mapa?jogador=<id>`, ou `/mapa?local=MAP_…&npc=MAP_…:<id>`, que já abre com a pessoa escolhida).
- Clicar em qualquer ponto do mapa abre o menu com **Viajar até aqui**. Na primeira vez, uma dica conta isso; ela some no primeiro clique e não volta (sd-mapa-dica).
- O painel tem três abas: **Você** (onde você está, a viagem e o que dá para fazer agora), **Lugar** (o que tem em cada ponto e os Pokémon da área) e **Online** (quem está jogando e quem jogou há pouco). O mapa centraliza na parte que o painel não cobre. No computador dá para recolher o painel; recolhido, o botão **Jogadores** (com quantos estão online) no canto de cima o traz de volta. No celular ele é uma gaveta.
- Clicar num jogador abre o cartão dele (onde está, insígnias, título, equipe) com **Ver perfil** e **Seguir** (o mapa vai junto com o boneco até arrastar ou parar).
- Camadas: jogadores, pessoas, placas, portas, itens, **Aparições e Surto** (os balões e o contorno do lugar; o cartão Agora no mapa continua) e **Missões** (o contorno azul dos lugares onde dá para cumprir as suas missões e a etiqueta azul no meio do lugar ou na porta de quem leva até ele; vem de `/api/eu/missoes`, que usa as missões que o bot manda junto do perfil e, com o dia virado, o mesmo sorteio do bot). O que foi desligado fica guardado no navegador (sd-mapa-camadas). Vários balões no mesmo lugar ficam lado a lado, até 3 por linha. O link Ver todos no mapa do início abre `/mapa?aba=jogadores`: o mapa vai até você, mas a aba aberta é a de jogadores. O mapa é sempre o do **seu jogo** (quem ainda não joga vê o começo do jogo); a vista sem estado não existe mais.
- **O mapa como a tela do bot:** cada mapa sai como o bot o mostraria agora (`story.ts`). No mapa em que o jogador está vale a cena do save (`session`: `removeobject`/`addobject`, pedras do Strength, `setmetatile` e os itens escondidos que o Itemfinder mostrou), que o bot manda no `/api/sincronizar`; nos outros, o que zera ao entrar (`resetMapData`) e os scripts de entrada (`runMapLoadScripts`) rodam numa cópia, com as mesmas funções do bot (portas do Silph Co, Victory Road, Liga, Mansion).
- **Caverna escura (Rock Tunnel), feito no servidor:** a imagem da caverna (`/img/mapa/<vista>.png`) só sai clara para quem está nela com Flash (`litFor`); para todo o resto ela sai **preta**. De cada jogador lá dentro, os outros veem só o círculo aceso em volta dele (`/img/mapa/luz/<id>.png`, o `DARK_RADIUS` do `render.ts`, transparente fora do círculo), mesmo que ele tenha Flash. O `/api/mapa` manda a caverna sem marcadores (`escura: true`); o `/api/eu/mapa` manda só os marcadores que a pessoa vê (`marcadores`: com Flash, todos; sem Flash, os que estão a até `DARK_SIGHT` blocos, como o menu do bot; fora da caverna, nenhum) e os itens escondidos dentro do alcance.
- Sem Flash, o próprio jogador também tem só o círculo, e o cliente (`client/map/dark.ts`) cobre o resto com o véu preto (a mesma conta pixel a pixel do bot), que esconde também os círculos e bonecos de quem está fora do seu. Vale em todas as vistas: o mapa grande, o mapa pequeno do Início e dos perfis, a lista de jogadores e o caminho das viagens (o trecho dentro da caverna escura não é desenhado: a linha quebra na entrada e volta na saída, `hideTrail`; os treinadores de lá não viram ponto no mapa).
- **Trocou de mapa, o mapa vai junto:** subiu ou desceu uma escada, entrou numa porta, caiu num buraco, usou Fly, Dig ou Escape Rope ou a viagem chegou: o ao vivo manda o mapa novo e o mapa abre nele, centrado em você, com a Poké Ball girando enquanto carrega e a escuridão do lugar novo. Isso vale se você estava olhando o seu boneco (ele estava na tela), seguindo você ou com o **Seguir** da viagem ligado (`client/map/follow.ts`). Se você estava olhando outro lugar de propósito, o mapa fica onde está e aparece "Você foi para <lugar>." com o botão **Ir até você**. O mapa pequeno, seguindo alguém, também troca de mapa junto.
- As imagens do mapa ficam em `/img/mapa/…` (os blocos da região em `/img/mapa/<vista>/t/<nível>/<x>_<y>.png`), sempre no jogo de quem pede. A versão no endereço (`chao`, de `groundOf`) só tem o que a imagem mostra: os blocos trocados por setmetatile, a caverna acesa e o prefixo `MAP_RENDER`. Andar, falar com alguém ou vencer uma batalha não muda o endereço, então o navegador não baixa o mapa de novo. A versão da história (`stateVersion`) é outra: muda com as flags, as vars e a cena e traz as pessoas de novo, e não conta os contadores de passos. Os blocos em que nada mudou são os mesmos para todo mundo no servidor. Os endereços antigos (`/img/map/` e `/img/meu-mapa/`, públicos e com a caverna clara) não existem mais.
- No celular, a pinça segue os dedos, com zoom e arrastar ao mesmo tempo.

### Hoenn

- Quem joga em Hoenn agora (o dono do bot e os autorizados, `canPlay`) vê o mapa de lá: as 49 cidades e rotas ligadas num mapa só e os outros 454 lugares (Sootopolis City, o fundo do mar, as cavernas, os prédios, as Secret Bases) cada um no seu. Para os outros nada muda. Trocar de save no Discord com o site aberto recarrega a página na outra região (o evento `regiao` do ao vivo).
- O bot manda o save de Kanto de cada um e, de quem joga em Hoenn, o de Hoenn também (`state.region`, e `active` com a região de agora). O site guarda os dois separados: os de Hoenn ficam num arquivo ao lado do de Kanto, terminado em `-hoenn.json`.
- O mundo de Hoenn (catálogo, mapas e jogadores) só é montado quando alguém que joga lá abre o site, e os cômodos só são desenhados ao abrir. Sem ninguém de Hoenn usando o site por 15 minutos (nem com a página aberta), ele sai da memória e volta no próximo pedido.
- **Memória** (1 GB para o site inteiro; com os dois mundos abertos ele cabe em 512 MB): na Square o site sobe direto com o `node` (`START` em `deploy/site/squarecloud.app`; o `npm run site` deixaria o npm aberto junto), com `--max-semi-space-size=2` e `--expose-gc` (para limpar a memória assim que o mundo de Hoenn sai); o esbuild fecha assim que o app está montado; o sharp não guarda cópias; os mapas abertos para desenhar ocupam até 48 MB; e o jogo de cada pessoa em cada mapa (`story.ts`) divide com o save dela tudo o que o mapa não mudou.
- Os bonecos são os mesmos de Kanto, com o visual de cada um (a pé, de bicicleta, surfando e debaixo d'água), as árvores de Berry aparecem na fase em que estão, e a Pokédex e os itens mostram onde conseguir no Emerald. O próprio perfil é o do save de Hoenn; o Ranking, os outros jogadores, e os NPCs continuam com os dados de Kanto.
- **Transferência entre os saves** (`src/modules/site/transfer.ts`): com jogo nas duas regiões, a Pokémon Box mostra os dois PCs, o de Hoenn com a arte do Emerald (`/img/pc/hoenn/`), e o resumo tem o botão de levar. O Pokémon sai da caixa ou da equipe e vai para o PC do outro save, com o treinador original, o item e as fitas. Não vai: quem segura uma carta, quem deixaria a equipe sem ninguém que lute, quem não está na Pokédex de lá (ou é um Ovo) enquanto o save de destino não tem a National Dex, e ninguém com o PC de lá cheio. Quem está na Day-Care não aparece, e nada sai com a pessoa no meio de uma batalha, troca, viagem, minijogo ou cena em qualquer um dos dois saves.
- `POST /api/eu/pc/transferir` (`ref`, `de` e `versao`) vira o pedido `transferir`, na mesma fila do PC e um por vez. O bot confere tudo de novo na vez do jogador, recusa se o PC mudou depois que a página abriu, e grava os dois saves numa transação só, com a linha do Pokémon travada (`PokemonRepository.changeSave`). A resposta traz os dois PCs e o `aviso`, ou a `recusa` com o motivo.

## Ao vivo

- Cada navegador abre um WebSocket em `/api/ao-vivo` e recebe na hora quem andou, a resposta do bot aos pedidos de viagem e os acontecimentos novos.
- O bot manda o progresso em `POST /api/sincronizar` (com o perfil e os números do ranking de cada jogador) e os acontecimentos em `POST /api/bot/eventos`, os dois com o `SITE_SYNC_TOKEN`. Os últimos 80 acontecimentos ficam em `storage/site/eventos.json`.

## Código

O site é um app **React 19** com **Tailwind CSS v4**. O servidor (Node, o mesmo de antes) devolve em cada endereço uma casca HTML pequena (título, descrição e as tags de compartilhar que o Discord lê) com os dados da primeira tela em JSON dentro da página; dali em diante o React troca de tela sem recarregar e lê a API.

```
src/site
├── server.ts            monta tudo (rotas, dados, ao vivo)
├── gate.ts              o login obrigatório: o que fica aberto, a volta segura e o cache privado
├── shell.ts             a casca HTML de cada página (+ os dados da primeira tela)
├── data.ts              os dados prontos do catálogo e do mapa (com cache)
├── catalogData.ts       Pokédex, golpes e itens em JSON
├── npcData.ts           a lista de NPCs e a página de cada um em JSON
├── search.ts            a busca do topo
├── community.ts         perfil, ranking, jogadores, donos na Pokédex
├── views.ts, status.ts  o que cada pessoa vê de cada jogador (online, estado, balão)
├── feed.ts              o Acontecendo (o texto com os links)
├── bundle.ts            empacota o app (esbuild) e compila o CSS (Tailwind)
├── routes/              api.ts (JSON), pages.ts (cascas), auth.ts, images.ts, live.ts
└── client/              o app do navegador
    ├── app.tsx          as rotas e o layout (cabeçalho, abas do celular, rodapé)
    ├── router.tsx       o roteador (History API; os links internos não recarregam)
    ├── pages/           uma tela por arquivo (Inicio, Mapa, Ranking, Jogadores, Pokedex, Pokemon, Golpes…)
    ├── components/      peças reutilizáveis (Window, Button, Tabs, Header, Search, Skeleton, Spinner…)
    ├── hooks/           useQuery (API com cache), useLive (ao vivo), useMe, useTheme, useFilters…
    ├── map/             o motor do mapa (imperativo, montado e desmontado pela tela Mapa)
    └── styles/          app.css (entrada), theme.css (tokens do Tema Pokédex), components.css e pc.css (a Pokémon Box)
```

- **API:** tudo o que as telas mostram sai em JSON: `/api/inicio`, `/api/mapa`, `/api/pokedex`, `/api/pokemon/<slug>`, `/api/golpes(/<slug>)`, `/api/itens(/<slug>)`, `/api/npcs(/<slug>)`, `/api/ranking`, `/api/treinadores`, `/api/perfil/<nome>`, `/api/busca?q=`, `/api/acontecendo`, `/api/torneios`, `/api/eu`, `/api/eu/pc` e as de antes (viagem, visual, jogadores, ao vivo). A casca de cada página leva as respostas que a tela precisa (e sempre `/api/eu` e `/api/jogadores`), para a primeira pintura já ser a certa.
- **Visual:** o Tailwind v4 compila na hora em que o site sobe (só o pacote `tailwindcss`, em JavaScript puro, sem binário): as cores, fontes e animações do Tema Pokédex ficam no `@theme` de `styles/theme.css` (o modo escuro troca as variáveis pelo `data-theme` do `<html>`), e o que se repete (botão do jogo, moldura da janela, etiqueta, chip) fica em `styles/components.css`. O CSS do mapa (`client/map/map.css`) é o único arquivo grande à parte, porque o motor do mapa monta os elementos por conta própria. As classes ficam sempre inteiras no código (o `bundle.ts` procura as palavras dos arquivos do app para saber quais gerar).
- **Arte em pixels:** toda imagem do jogo (Pokémon, itens, bonecos, fotos, blocos e cômodos do mapa) usa `image-rendering: pixelated`, e as imagens de Pokémon e itens levam a versão no endereço (`?v=`), porque o Cloudflare guarda até o 404.
- **Carregando:** `components/Skeleton.tsx` tem o `Skeleton` (texto, círculo, retângulo e cartão, com o brilho passando; parado com `prefers-reduced-motion`) e o `Spinner` (a Poké Ball girando). Cada tela desenha o esqueleto no formato do conteúdo final.
- O servidor empacota o app com o esbuild ao subir, guarda na memória e serve em `/static/site.js?v=<versão>` e `/static/site.css?v=<versão>`; `npm run site:build` grava uma cópia em `dist/site` só para conferir o tamanho. As fontes redondas (M PLUS Rounded 1c e Inter, licença OFL) ficam em `src/site/public/fonts`; a do jogo é servida em `/fonte/frlg.ttf`.
- `npm run typecheck` confere o servidor e o cliente (`src/site/client/tsconfig.json`, com os tipos do navegador e o JSX do React).

## Bot e site

- O bot manda as posições, o perfil dos jogadores e os acontecimentos, e busca os pedidos de viagem feitos no site, com o `SITE_SYNC_TOKEN` (veja [Configuração](configuracao.md#variáveis-de-ambiente)).
- **O PC da Pokémon Box vem sob demanda**, não no envio periódico: ao abrir a página, `GET /api/eu/pc` põe um pedido `pc` na fila do bot (à parte dos pedidos de viagem e do visual, então não tira a vez deles) e espera a resposta até 8 s; sem ela, devolve `{ carregando: true }` e a tela pergunta de novo. O bot (`src/modules/site/pc.ts`) monta o PC na vez do jogador (`withCampaignLock`), igual ao PC do Discord: cada Pokémon na caixa e na vaga dele (`pcStorage`, com os buracos), sem a equipe e sem os da Day-Care, com o nome e o papel de parede de cada caixa e a versão do PC (`versao`). O site confere campo a campo (`src/site/pc.ts`: o que não está na lista, como IVs, EVs e personalidade, não passa) e guarda o PC na memória: abrir de novo em até 15 s não pede ao bot (**Atualizar** manda `?novo=1`), e ele some em 2 minutos. Pedido sem resposta cai em 30 s com o aviso de que o bot pode estar reiniciando; com o bot fora do ar, o aviso sai na hora. A leitura não muda nada, a não ser guardar a lista de vagas na primeira vez (a migração, que congela a ordem de antes).
- **As vagas do PC** ficam no estado da campanha (`CampaignState.pcSlots`: o id de cada uma das 420 vagas, 0 = vazia; `pcBox`: a caixa atual), sem mudar o banco. A lista é conferida com os Pokémon de verdade toda vez que o PC é montado (`layoutPc` em `src/modules/trainers/pcSlots.ts`): quem não está nela ganha a primeira vaga livre a partir da caixa atual, e o id que saiu do PC (equipe, Day-Care, troca, soltar) ou repetido libera a vaga. Ninguém some nem aparece duas vezes.
- A arte da Pokémon Box vem de `assets/pc` (`/img/pc/papel-<0-15>.png`, `setas`, `mao`, `equipe`, `vaga-ocupada`, `vaga-livre`, `ovo`, `ovo-frente`) e os ícones de 2 quadros de `assets/pc/icons` (`/img/pc/icone/<espécie>.png?forma=`), gerados do pokefirered pelo `npm run assets` (o `icon.png` de cada espécie com a paleta de `gMonIconPaletteIndices`). Sem eles, a rota serve o ícone de 1 quadro de sempre e o ícone fica parado.
- O login com Discord usa `DISCORD_CLIENT_SECRET` e `SITE_SESSION_SECRET`, só no processo do site. Sessões de antes desta versão pedem login de novo (agora com a lista de servidores).

## Teste fechado: a lista de acesso, a waitlist e o ban

Enquanto o SlideDex não abre, só quem está na lista usa o bot e o site. A lista fica no banco do bot (tabela access_list, src/modules/access) e o site guarda uma cópia (storage/site/acesso.json, src/site/access.ts).

- **Bot:** todo comando, botão, menu e janela confere o id antes de rodar, e a conversa de quem está de fora não conta para nada. O dono do bot sempre passa. Se o banco não responder, ninguém passa.
- **Site:** qualquer conta entra com o Discord. Quem não está liberado só abre a /waitlist (ou a /banido) e o /tutorial; a API e as imagens do jogo respondem 403. Sem a lista do bot, ninguém entra.
- **Sincronia:** o bot manda a lista inteira em POST /api/bot/acesso ao ligar, a cada mudança e a cada 5 minutos. A resposta traz quem entrou na waitlist, e o bot grava e devolve o número da inscrição.
- **Comandos do dono:** .adm acesso, permitir, remover, fila, recusar e situacao; o ban do bot e do site é o .adm banir <id> global. O ban feito só no servidor do site (DISCORD_GUILD_ID) também fecha o site.
- **Convite:** .adm convite <link> guarda o convite do servidor (tabela rooms, config/convite). O site só o mostra para quem está liberado e ainda não joga: na convocação, no início e no perfil.
- **Lançamento:** SLIDEDEX_ABERTO=1 no bot e no site abre para todo mundo (o site volta a pedir só que a pessoa esteja no servidor).
