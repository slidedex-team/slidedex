<div align="center">

<img src="docs/images/batalha-frlg.png" alt="Batalha do SlideDex no estilo FireRed" width="480">

# SlideDex

**Pokémon da Gen 3 dentro do Discord, fiel aos jogos originais.**

Capture, treine e batalhe com as regras de FireRed/LeafGreen e Emerald, com a tela do jogo desenhada a partir dos gráficos dos decomps.

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2022.12-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2?logo=discord&logoColor=white)](https://discord.js.org/)
[![Components V2](https://img.shields.io/badge/Discord-Components%20V2-5865F2?logo=discord&logoColor=white)](https://discord.com/developers/docs/components/overview)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle%20ORM-SQLite%20%2F%20libSQL-C5F74F?logo=drizzle&logoColor=black)](https://orm.drizzle.team/)
<br>
[![Gen 3](https://img.shields.io/badge/Pok%C3%A9mon-Gen%203-EE1515)](#fidelidade-aos-jogos)
[![FireRed / LeafGreen](https://img.shields.io/badge/Kanto-FireRed%20%2F%20LeafGreen-F15A22)](https://github.com/pret/pokefirered)
[![Emerald](https://img.shields.io/badge/Hoenn-Emerald-2E9E5B)](https://github.com/pret/pokeemerald)
[![pret decomps](https://img.shields.io/badge/dados-pret%20decomps-8A2BE2)](https://github.com/pret)
[![Idioma](https://img.shields.io/badge/idioma-pt--BR-009C3B)](#tradu%C3%A7%C3%B5es-pt-br)
[![Testes](https://img.shields.io/badge/testes-node%3Atest-informational)](#scripts)

[Recursos](#recursos) ·
[Capturas de tela](#capturas-de-tela) ·
[Comandos](#comandos) ·
[Como rodar](#como-rodar) ·
[Arquitetura](#arquitetura) ·
[Fidelidade](#fidelidade-aos-jogos) ·
[Roadmap](#roadmap)

</div>

## Sobre

O SlideDex é um bot de Pokémon para Discord no estilo PokéCord/PokéTwo, mas com outro objetivo: jogar **como na Gen 3**, 1 para 1. Os números de batalha, as fórmulas, as tabelas de itens, as lojas, os textos e os gráficos saem dos decomps [pret/pokefirered](https://github.com/pret/pokefirered) e [pret/pokeemerald](https://github.com/pret/pokeemerald). Servidores em Kanto jogam com as regras e a interface de FireRed/LeafGreen; servidores em Hoenn, com Emerald.

Tudo é em português do Brasil, com os nomes próprios (Pokémon, golpes, itens, habilidades) em inglês, como nos jogos da época. Os comandos usam prefixo (padrão `.`) e as respostas usam só **Components V2** do Discord: containers, galerias e botões, sem embeds.

## Recursos

- **Spawns no chat.** A conversa no servidor faz Pokémon selvagens aparecerem, sorteados da Pokédex regional com peso pela taxa de captura. Lendários são raros, shiny sai em 1/8192 e o item selvagem segue o jogo.
- **Batalha selvagem por turnos**, com o motor da Gen 3: ordem de turno, dano, críticos, status, clima, habilidades, itens segurados, golpes de vários turnos, EXP, EVs, evolução e golpes novos. A batalha fica salva no banco e sobrevive a reinícios.
- **Captura de verdade:** a fórmula da Gen 3, os balanços da Poké Ball e as bolas especiais.
- **Tela do jogo desenhada a cada turno:** cenário, caixas de HP, barras de EXP, menu de ação e de golpes, montados a partir dos tiles, paletas e tilemaps dos decomps.
- **Batalha Multi 2v2 entre jogadores**, como no Cable Club: cada um leva 3 Pokémon com o nível real, controla 1 em campo e escolhe a ação por um painel privado. Sem itens, EXP ou dinheiro, e a equipe volta como estava.
- **Mochila, TM Case e Berry Pouch** com as telas do FRLG e do Emerald, bolsos como no jogo e o menu "Usar um item...".
- **Tela de equipe** do jogo, com ícones, HP, status e item.
- **Poké Mart** com o estoque das lojas reais. Ao comprar 10 Poké Balls, você ganha 1 Premier Ball.
- **Cadastro como no jogo:** menino ou menina e o relógio de parede do Emerald para acertar a hora, que conta como o RTC do cartucho.
- **Pay Day, Amulet Coin, Pickup, Synchronize e Cute Charm** com as regras de cada versão.
- **Pokédex completa da Gen 3:** 386 espécies, 354 golpes e todos os itens, com dados conferidos contra os decomps.

## Capturas de tela

<table>
  <tr>
    <td align="center"><img src="docs/images/batalha-frlg.png" width="360" alt="Batalha no FireRed"><br><sub>Batalha (FireRed/LeafGreen)</sub></td>
    <td align="center"><img src="docs/images/batalha-emerald.png" width="360" alt="Batalha no Emerald"><br><sub>Batalha (Emerald)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/captura-frlg.png" width="360" alt="Poké Ball balançando"><br><sub>Captura</sub></td>
    <td align="center"><img src="docs/images/equipe-frlg.png" width="360" alt="Tela de equipe do FireRed"><br><sub>Equipe (FireRed/LeafGreen)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/tm-case-frlg.png" width="360" alt="TM Case do FireRed"><br><sub>TM Case (FireRed/LeafGreen)</sub></td>
    <td align="center"><img src="docs/images/mochila-emerald.png" width="360" alt="Mochila do Emerald"><br><sub>Mochila (Emerald)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/equipe-emerald.png" width="360" alt="Tela de equipe do Emerald"><br><sub>Equipe (Emerald)</sub></td>
    <td align="center"><img src="docs/images/relogio-emerald.png" width="360" alt="Relógio de parede do Emerald"><br><sub>Cadastro: relógio do Emerald</sub></td>
  </tr>
</table>

## Comandos

O prefixo padrão é `.` e pode ser trocado em `DISCORD_BOT_PREFIX`. Os nomes entre parênteses são atalhos.

### Treinador

| Comando | O que faz |
|:--|:--|
| `.cadastro` (`iniciar`, `start`) | Cria o treinador como no jogo: menino ou menina, acerto do relógio de parede do Emerald e escolha do inicial da região. |
| `.perfil [@usuário]` (`treinador`, `card`) | Cartão de treinador com ID, dinheiro, Pokédex, hora do jogo e data de início. |
| `.relogio` (`hora`, `clock`) | Mostra o relógio do jogo e permite acertá-lo de novo. |

### Pokémon

| Comando | O que faz |
|:--|:--|
| `.pokemon [página]` (`p`, `lista`) | Lista os seus Pokémon com paginação. |
| `.info [número\|ultimo]` (`i`) | Ficha completa: atributos, IV/EV, natureza, habilidade, golpes, HP e onde está (equipe ou PC). |
| `.equipe` (`party`, `time`) | Tela de equipe do jogo. `.equipe adicionar\|remover\|lider <número>` move Pokémon entre equipe e PC. |
| `.selecionar <número>` (`sel`) | Escolhe o Pokémon que anda com você. |

### Batalha

| Comando | O que faz |
|:--|:--|
| Botão **Batalhar** no spawn | Enfrenta o Pokémon selvagem com Lutar, Mochila, Pokémon e Fugir. A captura é feita jogando uma Poké Ball pela Mochila. |
| `.batalha` (`b`) | Mostra de novo a batalha em andamento. |
| `.multi @parceiro @rival1 @rival2` (`dupla`, `2v2`) | Batalha Multi 2v2 entre jogadores. Cada um escolhe 3 Pokémon e age pelo botão **Escolher ação**. |

### Mochila e cidade

| Comando | O que faz |
|:--|:--|
| `.mochila [itens\|bolas\|tm\|berries\|chave]` (`bag`) | Mochila do jogo, separada em bolsos, com o menu "Usar um item...". |
| `.usar <item> [posição]` | Usa um item num Pokémon da equipe: curas, vitaminas, Rare Candy, pedras de evolução. |
| `.centro` (`curar`) | Centro Pokémon: recupera HP, PP e status. |
| `.loja` (`mart`) · `.comprar <item> [qtd]` · `.vender <item> [qtd]` | Poké Mart da região, com venda pela metade do preço. |

### Pokédex

| Comando | O que faz |
|:--|:--|
| `.dex <pokémon> [shiny] [frlg\|rs\|emerald]` (`pd`) | Entrada da Pokédex com os dados da Gen 3. |
| `.sprite <pokémon> [shiny] [costas] [animado]` (`sp`) | Sprite de FRLG, RS ou Emerald, ampliado sem perder os pixels. |
| `.move <golpe>` (`golpe`) · `.item <item>` (`it`) | Dados de golpes e itens como na Gen 3. |

### Administração

| Comando | O que faz |
|:--|:--|
| `.config` | Define a região do servidor (`regiao kanto\|hoenn`) e os canais de spawn (`spawn add\|remove\|limpar\|on\|off`). Exige **Gerenciar Servidor**. |
| `.spawn [pokémon] [nível] [shiny]` | Força um spawn no canal. |
| `.dar pokemon\|item\|dinheiro @usuário ...` | Dá Pokémon, itens ou dinheiro (só o dono do bot). |

`.ajuda [comando]` lista tudo e `.ping` mostra a latência.

## Como rodar

**Requisitos:** Node.js 22.12 ou mais novo e um bot no [Discord Developer Portal](https://discord.com/developers/applications) com o **Message Content Intent** ligado.

```bash
git clone https://github.com/slidedex-team/slidedex.git
cd slidedex
npm install
npm run assets               # baixa e monta os gráficos do jogo (uma vez só)
cp .env.example .env.local   # preencha DISCORD_BOT_TOKEN e DISCORD_CLIENT_ID
npm run dev
```

O banco SQLite é criado em `storage/` e as migrações rodam sozinhas ao iniciar. Os dados de jogo (`data/generated`) já vêm no repositório.

> [!NOTE]
> **Por que os gráficos não estão no repositório?** Sprites, cenários, mochila, tela de equipe e relógio são arte da Nintendo/Game Freak, então o repositório não redistribui esses arquivos. O `npm run assets` baixa tudo direto das fontes públicas ([pret](https://github.com/pret), em commits fixos, e [PokeAPI/sprites](https://github.com/PokeAPI/sprites)) e monta a pasta `assets/` na sua máquina. Leva alguns minutos na primeira vez; depois fica em cache. Sem essa pasta o bot ainda funciona, mas responde só com texto.

### Variáveis de ambiente

| Variável | Descrição |
|:--|:--|
| `DISCORD_BOT_TOKEN` | Token do bot. |
| `DISCORD_CLIENT_ID` | ID da aplicação. |
| `DISCORD_BOT_PREFIX` | Prefixo dos comandos (padrão `.`). |
| `DISCORD_GUILD_ID` | Servidor de desenvolvimento (opcional). |
| `DATABASE_URL` | Banco libSQL/SQLite (padrão `file:storage/slidedex.db`). |
| `BOT_OWNER_IDS` | IDs extras com permissão de dono, separados por vírgula. O dono do app no Developer Portal já entra sozinho. |
| `LOG_LEVEL` | `debug`, `info`, `warn` ou `error`. |

### Scripts

| Script | O que faz |
|:--|:--|
| `npm run dev` | Sobe o bot com reload a cada arquivo salvo. |
| `npm run bot` | Sobe o bot sem reload. |
| `npm run build` / `npm start` | Compila para `dist/` e roda. |
| `npm run typecheck` | Checa os tipos de `src/` e `tools/`. |
| `npm test` | Roda os testes (`node:test`). |
| `npm run assets` | Gera a pasta `assets/` (sprites, batalha, mochila, equipe e relógio) a partir dos decomps e da PokeAPI. |
| `npm run scrape` | Regera os dados de jogo e todos os gráficos. |
| `npm run scrape:data` | Dados da Gen 3 (PokéAPI + decomps). `--decomp-ref <sha>` fixa a versão dos decomps. |
| `npm run scrape:sprites` | Sprites da Gen 3 (`--range 1-151`, `--force`, `--no-animated`). |
| `npm run scrape:battle` | Gráficos de batalha extraídos dos decomps para `assets/battle/`. |
| `npm run emojis:sync` | Gera `data/generated/emojis.json` a partir dos emojis no Discord. |
| `npm run emojis:upload-items` / `emojis:upload-hp` | Cria os emojis de itens e da barra de HP. |
| `npm run translations:check` | Mostra a cobertura das traduções pt-BR. |
| `npm run db:generate` | Gera a migração SQL depois de mudar `src/db/schema.ts`. |

## Arquitetura

```mermaid
flowchart LR
  subgraph Discord
    MSG[Mensagens com prefixo]
    BTN[Botões e menus]
  end
  subgraph Bot["src/core"]
    CMD[Registro de comandos]
    INT[Roteador de interações]
  end
  subgraph Modules["src/modules"]
    SVC[Serviços: batalha, multi, spawns, loja, cadastro]
    UI[Components V2]
    RENDER[Renderizadores: batalha, mochila, equipe, relógio]
  end
  subgraph Domain["src/domain (regras puras da Gen 3)"]
    ENGINE[Motor de batalha]
    MON[Pokémon, stats, evolução, itens]
  end
  DB[(SQLite via Drizzle)]
  DATA[(data/generated + assets)]
  MSG --> CMD --> SVC
  BTN --> INT --> SVC
  SVC --> ENGINE
  SVC --> MON
  SVC --> DB
  SVC --> UI
  SVC --> RENDER
  RENDER --> DATA
  ENGINE --> DATA
```

| Pasta | Conteúdo |
|:--|:--|
| `src/core` | Cliente, logger, registro de comandos, eventos e roteamento de botões e modais. |
| `src/commands` | Comandos por prefixo, agrupados por tema (treinador, pokémon, batalha, mochila, cidade, pokédex, admin). |
| `src/domain` | Regras puras da Gen 3, sem Discord: personality value, stats, naturezas, captura, evolução, itens e o motor de batalha (simples, dupla e multi). |
| `src/db` | Schema Drizzle, cliente libSQL e repositórios. As migrações ficam em `drizzle/`. |
| `src/modules` | Serviços e apresentação: batalhas, spawns, mochila, equipe, loja, cadastro, emojis, i18n e os renderizadores de imagem. |
| `tools/scraper` | Pipeline de dados e gráficos (PokéAPI com cache e decomps). |
| `tools/discord` | Scripts que falam com a API do Discord (emojis). |
| `data/generated` | Dados da Gen 3 em JSON e manifestos de assets. |
| `data/translations/pt-BR` | Textos traduzidos (Pokédex, golpes, itens, habilidades, efeitos). |
| `assets` | Sprites e gráficos do jogo, gerados por `npm run assets` (fora do git). |

## Fidelidade aos jogos

A regra do projeto é simples: se o jogo faz de um jeito, o bot faz igual. Cada regra é tirada do código dos decomps (pokefirered `ce6406d`, pokeemerald `6794a61`), e o código cita a função ou tabela de origem.

- **Dados:** `gSpeciesInfo`, `gBattleMoves`, `gItems`, `gEvolutionTable`, `gLevelUpLearnsets` e `gTypeEffectiveness` são lidos direto dos decomps. A PokéAPI fornece nomes, textos e learnsets, com os campos `past_*` aplicados para voltar aos valores da Gen 3. Quando as fontes discordam, vale o decomp, e a divergência vai para `validation-report.json`.
- **Batalha:** ordem de turno de `GetWhoStrikesFirst`, dano de `CalculateBaseDamage` com a ordem de arredondamento do jogo, a tabela de tipos na ordem original e os efeitos de golpe por `EFFECT_*`. Na dupla valem as regras de alvo de `GetMoveTarget`, o dano dividido em golpes de área e as telas reduzindo 2×(x/3).
- **Diferenças entre versões:** perda de dinheiro ao desmaiar (FRLG: nível mais alto × multiplicador; Emerald: metade), Amulet Coin, tabelas de Pickup e as habilidades de encontro que só existem no Emerald.
- **Gráficos:** o renderizador lê os tiles 4bpp, as paletas JASC e os tilemaps do GBA e monta a tela de 240×160 nas mesmas posições do jogo. A fonte do jogo é usada nos textos.
- **Personality value:** gênero, shiny, natureza e letra do Unown saem do PV com as fórmulas da Gen 3.

## Dados e assets

| Arquivo | Conteúdo |
|:--|:--|
| `species.json` | 386 espécies: tipos, stats, EVs, habilidades, captura, exp, gênero, ovos, itens segurados, Pokédex e formas. |
| `moves.json` | 354 golpes: tipo, poder, precisão, PP, prioridade, efeito do motor, alvo e flags. |
| `items.json` | Itens com índice da Gen 3, preço, bolso e hold effect. |
| `learnsets.json` | Level-up na ordem do jogo, TM/HM, ovo e tutor, por versão. |
| `evolutions.json` | Métodos de evolução da Gen 3, incluindo Shedinja e a Beleza do Feebas. |
| `type-chart.json` | Tabela de tipos na ordem do jogo. |

Os sprites vêm de [PokeAPI/sprites](https://github.com/PokeAPI/sprites) (`generation-iii`), com as versões FRLG, RS e Emerald (incluindo os animados do Emerald, convertidos para GIF). Os gráficos de batalha (simples e dupla), mochila, equipe e relógio são extraídos dos decomps pelos scripts de `tools/scraper`. Nada disso fica no repositório: tudo é gerado localmente pelo `npm run assets`.

## Traduções (pt-BR)

Os textos que o jogador lê ficam em `data/translations/pt-BR/`. Cada entrada guarda o `en` original e o `pt`. Se o texto em inglês mudar numa raspagem nova, o bot volta a mostrar o inglês até a tradução ser atualizada. O padrão de termos está em [`GLOSSARY.md`](data/translations/pt-BR/GLOSSARY.md).

## Roadmap

- [x] Spawns, captura e batalha selvagem com o motor da Gen 3
- [x] Telas de batalha, mochila, TM Case, Berry Pouch, equipe e relógio desenhadas a partir dos decomps
- [x] Cadastro com gênero e relógio do Emerald
- [x] Poké Mart, Centro Pokémon e uso de itens
- [x] Motor de batalha dupla e multi
- [x] Batalha Multi 2v2 entre jogadores no Discord
- [x] Cena de batalha dupla desenhada como no jogo
- [ ] Batalhas contra treinadores e líderes de ginásio
- [ ] Trocas entre jogadores
- [ ] Animações de batalha

## Aviso legal

O SlideDex é um projeto de fãs, sem fins lucrativos e **sem nenhuma ligação** com a Nintendo, a Game Freak, a Creatures Inc. ou The Pokémon Company. Pokémon e todos os nomes, personagens e gráficos relacionados são marcas e propriedade dos seus respectivos donos. O repositório não distribui sprites nem gráficos dos jogos: eles são gerados na máquina de quem roda o bot, a partir dos projetos de decompilação da comunidade [pret](https://github.com/pret) e da [PokeAPI](https://github.com/PokeAPI/sprites). As imagens em `docs/images` são capturas de tela do bot, usadas só para ilustrar o projeto.

## Créditos

- [pret/pokefirered](https://github.com/pret/pokefirered) e [pret/pokeemerald](https://github.com/pret/pokeemerald), a fonte das regras, dos dados e dos gráficos.
- [PokéAPI](https://pokeapi.co/) e [PokeAPI/sprites](https://github.com/PokeAPI/sprites), pelos nomes, textos e sprites.
- [discord.js](https://discord.js.org/), [Drizzle ORM](https://orm.drizzle.team/), [libSQL](https://github.com/tursodatabase/libsql) e [sharp](https://sharp.pixelplumbing.com/).

<div align="center">
<sub>Feito com carinho por <a href="https://github.com/slidedex-team">slidedex-team</a>.</sub>
</div>
