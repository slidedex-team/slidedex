# Versões

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

Cada save é de uma versão do jogo, como um cartucho: **FireRed** ou **LeafGreen** em Kanto; **Emerald**, **Ruby** ou **Sapphire** em Hoenn. A pessoa escolhe uma vez por região, e a escolha não muda depois.

## Escolher

- **No Discord:** o menu abre no fim do `.cadastro` e no primeiro `.jogar` de quem ainda não escolheu (uma batalha, cena ou viagem no meio termina antes). O `.versao` abre o mesmo menu a qualquer hora: compara as versões, mostra o que só aparece em cada uma e onde, o que falta, os prêmios e as trocas.
- **No site:** a página **Versões** (`/versoes`, na Pokédex e no menu da foto) mostra o mesmo e também escolhe, com o pedido `versao` para o bot.
- **Quem já jogava** continua de onde parou, com a mesma equipe, mochila, dinheiro e insígnias. Até escolher, o save joga como FireRed (ou Emerald, em Hoenn).

## O que muda

| | FireRed e LeafGreen | Emerald, Ruby e Sapphire |
| --- | --- | --- |
| Selvagens (mato, água, pesca, Rock Smash) | sim | sim |
| Prêmios do Game Corner | sim | iguais |
| Trocas com personagens | três (Route 5, Route 11 e Route 18) | em Rustboro, Fortree e Pacifidlog, Ruby e Sapphire têm as suas; a do Meowth é igual |
| Latias e Latios | não há | no Emerald, a cor da notícia na TV decide quem vaga pelas rotas; em Ruby vaga o Latios, em Sapphire a Latias |
| Surtos da TV | não há | Ruby e Sapphire têm os seus (Surskit e Skitty) |
| Itens no chão, escondidos e do Pickup | iguais | Ruby e Sapphire não têm 28 itens que o Emerald pôs em 19 rotas, e o Pickup acha outros |
| Caça-níqueis | em Celadon, o gabinete, os símbolos e a tabela | em Mauville, verde no Emerald, vermelho em Ruby, azul em Sapphire |
| Deoxys | Attack no FireRed, Defense no LeafGreen | Speed no Emerald, Normal em Ruby e Sapphire |
| Textos da Pokédex | cada um com o seu (251 espécies) | cada um com o seu (383 espécies diferentes do Emerald; em 180 delas, Ruby e Sapphire têm o mesmo) |
| História, mapas e líderes | iguais | cada versão tem a sua: a Equipe Magma e o Groudon em Ruby, a Equipe Aqua e o Kyogre em Sapphire, as duas equipes no Emerald. Em Ruby e Sapphire o Wallace é o Líder de Sootopolis e o Steven, o Campeão |
| Presentes de personagens | iguais | a tenda da Trick House é vermelha em Ruby, azul em Sapphire e à escolha no Emerald; a Lanette dá o boneco do Seedot em Ruby e o do Lotad nas outras |
| Battle Frontier, Match Call e Mirage Tower | não há | nas três, mesmo sendo só do Emerald no original |

A Pokédex (as áreas e os textos), as missões, os créditos, o mapa do site e os Surtos seguem a versão de cada um.

## Ninguém fica de fora

- **Selvagens do chat:** o sorteio junta os Pokémon de todas as versões. Com Hoenn liberada, metade vem de lá. Qualquer pessoa pode pegar.
- **Surtos:** onde a espécie do Surto já vive no mato de uma das versões, quem joga essa versão encontra outra no lugar ([Eventos](eventos.md)).
- **Aparições, raids e Surtos** valem nas duas regiões. Com Hoenn liberada, cada um tem um lugar em Kanto e outro em Hoenn; na aparição e na raid o Pokémon é o mesmo, com um HP só (`src/modules/region/twin.ts`).
- **Batalhas e trocas** não olham a versão. O que falta na sua também vem trocando com quem joga outra.

## No código

- `src/domain/games.ts`: as versões (`EDITIONS`) e a de um save (`editionOf`). `state.edition` só existe em quem já escolheu.
- `src/modules/campaign/edition.ts`: `withEdition` devolve o mundo da região com os selvagens e os scripts da versão trocados. As diferenças ficam em `data/generated/editions.json`, tiradas do pokefirered e do pokeruby por `npx tsx tools/scraper/cli.ts editions`.
- `src/domain/trainers/rubySapphire.ts`: quem é cada treinador do Emerald em Ruby e Sapphire. `cat.trainerIn(versão, nome, mapa)` devolve o do cartucho (conjunto `ruby-sapphire` de `data/generated/gen3/trainers.json`, tirado do pokeruby) e, sem ele, o do Emerald.
- `src/modules/campaign/editionDetails.ts`: o que muda em Ruby e Sapphire fora da história (trocas, roamer, surtos, itens, cores do caça-níqueis). Fica em `data/generated/hoenn/ruby-sapphire-details.json`, tirado do pokeruby por `npx tsx tools/scraper/cli.ts ruby-sapphire-details`. O Pickup fica em `src/domain/battle/rewards.ts`.
- `src/modules/edition/facts.ts`: o que cada versão tem de diferente, calculado dos dados. O menu do bot (`card.ts`, `render.ts`) e o site (`src/site/editions.ts`) leem daqui.
- `assets/editions/<versão>`: a arte da tela de título, fora do git (`npx tsx tools/scraper/cli.ts edition-art`).
- Quem precisa de tudo que existe na região (o chat) usa `editionWorlds`. Quem precisa do jogo de uma pessoa usa `withEdition(loadWorld(região), editionOf(state))`.
