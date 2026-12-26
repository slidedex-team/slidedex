# Hoenn

Hoenn é o Pokémon Emerald dentro do SlideDex, com a mesma regra de Kanto: **fidelidade total ao jogo**, com o pokeemerald como fonte. Fica trancada até o dono do bot liberar para todo mundo de uma vez (veja [Abrir](#abrir)).

## Um save por região

Cada jogador tem um save por região, como dois cartuchos. O de Kanto não muda.

- O save de Kanto usa o ID do Discord como chave. O de Hoenn usa o ID com o final \`.hoenn\`. São as mesmas tabelas (treinador, Pokémon, mochila, batalha, campanha e Pokédex), sem coluna nova.
- **Só os repositórios sabem disso.** Eles trocam o ID do Discord pela chave do save ativo, e a volta também: uma linha do save ativo volta com o ID do Discord. Uma linha de outro save volta com a chave inteira, então um botão antigo da outra região é recusado como "não é seu".
- Fora dos repositórios, \`userId\` é sempre o ID do Discord.
- Dinheiro, OT ID, mochila, equipe, PC, Pokédex e insígnias são de cada save. Missões, temporada, conversa e conquistas são da pessoa.
- **O personagem é o mesmo.** Quem entra em Hoenn joga com o menino ou a menina que criou em Kanto, com o visual do site: não há Brendan nem May como jogador (eles são o rival). O primeiro .regiao hoenn só pede o relógio, e quem não tem personagem em Kanto cria lá primeiro. Mudar o visual no site muda os dois saves (siteLook), e um save novo de Hoenn copia o de Kanto (openSession).
- Os bonecos do mapa vêm de Kanto (playerSprites em world.ts). A Mach Bike e a Acro Bike usam a Bicycle, o mergulho usa o do surf na cor do fundo do mar, os créditos usam o da Bicycle com o dobro do tamanho, e pescando ou regando o personagem fica de pé.
- Trocar de região só com o jogador livre: sem batalha, troca, minijogo, script ou viagem.

## Onde fica cada coisa

| O quê | Kanto | Hoenn |
|---|---|---|
| Mapas, objetos e encontros | \`data/generated/overworld.json\` | \`data/generated/hoenn/overworld.json\` |
| Scripts e textos em inglês | \`data/generated/campaign-scripts.json\` | \`data/generated/hoenn/campaign-scripts.json\` |
| Mapa da região | \`data/generated/region-map.json\` | \`data/generated/hoenn/screens/region.json\` |
| Textos em português | \`data/translations/pt-BR/campaign.json\` | \`data/translations/pt-BR/hoenn/*.json\` (o carregador junta todos) |
| Imagens dos mapas e NPCs | \`assets/overworld\` | \`assets/hoenn/overworld\` |

- \`loadWorld(region = "kanto")\` devolve o mundo da região, e \`world.region\` diz qual é.
- Os textos de Hoenn têm o mesmo formato dos de Kanto: \`{ "Rotulo": { "en": "...", "pt": "..." } }\`.
- As telas escolhem a arte pelo \`versionGroup\`: \`"firered-leafgreen"\` em Kanto e \`"emerald"\` em Hoenn. O \`versionGroup\` vem do save, nunca da configuração do servidor.
- As telas próprias do Emerald ficam em `src/modules/hoenn-render`, e a arte delas em `assets/hoenn/<área>`, fora do git: `npx tsx tools/scraper/cli.ts hoenn-screens <área>` importa de novo.
- O mapa de Hoenn tem um lugar só: os dados, a casa do jogador e as peças do desenho em `src/modules/hoenn-render/region.ts` (importados com `hoenn-screens region`), e as telas da parede e do Fly em `src/modules/region-map-render/hoenn.ts`.
- O `.pokedex` de um save de Hoenn abre a Pokédex do Emerald (`src/modules/pokedex/presentEmerald.ts`): lista com a foto do Pokémon, ficha, área, grito, tamanho e a busca por letra, cor e tipo.
- Regra que muda entre os jogos recebe o \`versionGroup\` (ou a região) e trata os dois. Kanto tem de continuar idêntico.

## Etapas

1. **Base:** saves por região, mundo por região, importação dos mapas e dos scripts.
2. **História:** de Littleroot até a Liga, provada por um teste que joga o jogo inteiro, como o de Kanto.
3. **Telas do Emerald:** batalha, mochila, equipe, loja, PC, menu, Pokédex, cartão, mapa e PokéNav.
4. **Sistemas de Hoenn:** relógio e marés, Berries, clima, Dive, Mach e Acro Bike, Secret Bases, Contests e Pokéblocks, TV, Match Call, Safari Zone, Game Corner, Trainer Hill e lendários.
5. **Battle Frontier.**
6. **Site:** mapa de Hoenn e a transferência da Pokémon Box.

## Para depois

- **Roupas novas por região (ideia do dono, 23/12/2026):** quando ele fizer as roupas dos personagens de Hoenn (as da May e do Brendan), elas entram na tela Personagem do site, liberadas assim que o jogador chega à região. Falta a arte dele; não fazer antes.

## Abrir

Hoenn abre para todo mundo ao mesmo tempo, quando o dono do bot usa `.adm hoenn abrir confirmar` (`canPlay` em `src/modules/region/switch.ts`, guardado em rooms config `portas-hoenn`). Vencer a Liga de Kanto não abre, e `.adm portas abrir` também não. Até lá só o dono entra, e o `.regiao` nem responde para os outros. Quem estava em Hoenn quando ela foi trancada ainda volta para Kanto. Depois de aberta, cada pessoa joga as duas e troca quando quiser pelo `.regiao`. A versão de Hoenn (Emerald, Ruby ou Sapphire) é escolhida ao começar lá ([Versões](versoes.md)).

- **Trocas:** quem está em Hoenn sem a National Dex troca os da Pokédex de Hoenn. Entre as regiões, o jogador de Kanto precisa ter ligado a máquina do Celio e o de Hoenn precisa ter vencido a Liga, como no jogo.
- **No mapa:** quem está em Kanto e quem está em Hoenn só se veem na Union Room e nas salas do Cable Club. Raids, aparições e Surtos têm um lugar em cada região ([Versões](versoes.md#ninguém-fica-de-fora)).
