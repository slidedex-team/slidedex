<div align="center">

<img src="docs/images/batalha-frlg.png" alt="Batalha do SlideDex no estilo FireRed" width="480">

# SlideDex

**Pokémon da Gen 3 dentro do Discord, fiel aos jogos originais.**

Jogue a campanha do FireRed pelo Discord: mapas, história, treinadores, ginásios, Pokédex e batalhas com as regras da Gen 3, com a tela do jogo desenhada a partir dos gráficos dos decomps.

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
[Documentação](docs/README.md)

</div>

## Sobre

O SlideDex é um bot de Pokémon para Discord feito para jogar **o FireRed de verdade**, 1 para 1, dentro do servidor. O `.jogar` abre o mapa de Kanto onde você está: dá para andar, falar com as pessoas, entrar nos lugares, batalhar contra treinadores e líderes e seguir a história de Pallet Town até a Liga.

Os números de batalha, as fórmulas, os scripts dos mapas, as lojas, os textos e os gráficos saem dos decomps [pret/pokefirered](https://github.com/pret/pokefirered) e [pret/pokeemerald](https://github.com/pret/pokeemerald). Tudo é em português do Brasil, com os nomes próprios em inglês, como nos jogos da época.

Junto com o bot há o site [slidedex.squareweb.app](https://slidedex.squareweb.app), com o mapa de Kanto e os jogadores, Pokédex, golpes, itens e um guia.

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

## Recursos

### Campanha · [detalhes](docs/campanha.md)

- Mapas de Kanto com os scripts originais: diálogos, eventos, itens, treinadores que veem você, ginásios, rival e Team Rocket.
- Setas fixas, menu **Para onde ir? O que fazer?** e o START do jogo (Pokémon, Mochila e Opções).
- **🌿 Procurar** faz a rodada no mato, com cada passo contando como no jogo.
- Golpes e itens de campo, pisos giratórios, gelo da Icefall Cave e correntezas das Seafoam Islands.
- Safari Zone, Game Corner, Day Care, tutores, Move Deleter, Name Rater, Fan Club, Hall of Fame e créditos.
- Sevii Islands inteiras, ovos, Navel Rock e Birth Island (como na versão de Switch), Trainer Tower e Cerulean Cave.
- Cães lendários andando por Kanto, braille traduzido, Fame Checker, Pokédex e National Dex.
- **Town Map** e mapa do Voar, **Da última vez…** (o Quest Log) e a **Ajuda** do jogo em cada tela.
- **Mystery Gift:** Wonder Cards e Wonder News do servidor, com o entregador no 2º andar do Centro Pokémon.

### Viagem · [detalhes](docs/viagem.md)

- **🧭 Viajar** anda sozinho até um lugar já visitado, pelo caminho mais curto e no tempo de ir clicando.
- Para em encontros, treinadores e cenas, com **🏃 Fugir**, **Usar Repel**, **Cancelar** e **Continuar**.
- Passa no Centro Pokémon quando a equipe está fraca, tem fila de até 3 destinos e atalhos.
- Pelo site: clique no mapa, escolha o trajeto (Mais rápido, Menos mato, Sem treinadores) e acompanhe ao vivo.

### Conversa e comunidade · [detalhes](docs/conversa.md)

- Cada mensagem no chat adianta a viagem, choca ovos, dá amizade e anda a sequência de dias.
- Ranking semanal da conversa com prêmios, e a **Hora do Rush**, que dobra tudo por 20 minutos.
- Pokémon selvagens aparecem no chat; quem clicar primeiro em **Batalhar** leva para o próprio jogo.
- Missões do dia e da semana, Pokémon da semana e 21 conquistas que viram título no cartão.

### Batalhas · [detalhes](docs/batalha.md)

- Motor da Gen 3 por turnos: dano, críticos, status, clima, habilidades, itens, EXP, EVs e evolução.
- Selvagens, treinadores, duplas e Multi 2v2, salvas no banco e com as animações dos golpes.
- Captura com a fórmula da Gen 3 e o RNG do FireRed (`gRngValue`) por jogador.
- Estilo de batalha TROCAR/FIXO e registro com o emoji de cada Pokémon, item e treinador.
- **Cena de batalha** LIGADA/DESLIGADA: desligada, os turnos vêm sem os GIFs dos golpes.

### Jogadores juntos · [detalhes](docs/jogadores.md)

- Trocas pelo `.troca` ou pelo Trade Center do Cable Club.
- Colosseum (Simples, Dupla e Multi) e `.desafiar @treinador` direto do chat, com W.O., placar, regra Nível 50 e o GIF do lado de cada jogador.
- Union Room com os jogadores do servidor, bate-papo, Ver cartão, perfil do Easy Chat e o treinador do e-Reader.
- **Cartas (Mail)** escritas com o Easy Chat, presas no Pokémon e guardadas na caixa de correio do PC.
- Minijogos sem fio: Berry Crush, Pokémon Jump e Dodrio Berry Picking, com Berry Powder.

### Telas e menus · [detalhes](docs/telas.md)

- Telas do jogo desenhadas a partir dos decomps: batalha, mochila, equipe, resumo, PC, loja, Pokédex e mais.
- Tudo com Components V2: selects para escolher, botões para agir, sem setas nem CANCELAR.
- Poké Mart com quantidade digitada, caixas do PC com nome e papel de parede, Opções do jogo.
- Pokédex com a página ÁREA e TAMANHO e o grito de cada Pokémon como áudio.
- Cartão de treinador com tempo de jogo e ranking do servidor no palco do Hall of Fame.

### Site e Personagem · [site](docs/site.md) · [personagem](docs/personagem.md)

- Mapa de Kanto e das Sevii Islands com os jogadores, Pokédex, golpes, itens e guia, no visual do FireRed.
- Login com Discord para viajar pelo mapa.
- **Personagem:** cabelo, chapéu, roupa e cores do Red ou da Leaf, no bot, no site e nas fotos.

## Comandos

Prefixo padrão `.`. Atalhos e detalhes em [docs/comandos.md](docs/comandos.md).

| Comando | O que faz |
|:--|:--|
| `.jogar` | Abre o jogo no mapa onde você está. |
| `.viagem` | Mostra a viagem em andamento. |
| `.cadastro` | Cria o treinador: menino ou menina e o relógio. |
| `.perfil [@usuário]` | Cartão de treinador. |
| `.relogio` | Relógio do jogo. |
| `.missoes` | Missões do dia e da semana. |
| `.conquistas` | Conquistas e título do cartão. |
| `.conversa` | O que a conversa já fez pelo seu jogo. |
| `.ranking [categoria]` | Ranking do servidor. |
| `.pokedex [número ou nome]` | Pokédex do jogo. |
| `.info [número\|ultimo]` | Resumo de um Pokémon. |
| `.pokemon` | Tela de equipe. |
| `.troca @treinador` | Troca um Pokémon com outro treinador. |
| `.batalha` | Mostra de novo a batalha em andamento. |
| `.desafiar @treinador [dupla]` | Desafia para uma batalha no Colosseum. |
| `.mochila [bolso]` | Mochila do jogo. |
| `.usar <item> [posição]` | Usa um item direto. |
| `.site` | Link do site. |
| `.ajuda [comando]` | Lista os comandos ou explica um. |

## Como rodar

Requisitos: Node.js 22.12+ e um bot no [Discord Developer Portal](https://discord.com/developers/applications) com o **Message Content Intent** ligado.

```bash
git clone https://github.com/slidedex-team/slidedex.git
cd slidedex
npm install
npm run assets               # baixa e monta os gráficos do jogo (uma vez só)
cp .env.example .env.local   # preencha DISCORD_BOT_TOKEN e DISCORD_CLIENT_ID
npm run dev
```

O banco SQLite fica em `storage/` e as migrações rodam sozinhas. Num bot novo, rode também `npm run emojis:setup`. Backups, emojis e o motivo de os gráficos ficarem fora do git estão em [docs/configuracao.md](docs/configuracao.md).

### Variáveis de ambiente

| Variável | Descrição |
|:--|:--|
| `DISCORD_BOT_TOKEN` | Token do bot. |
| `DISCORD_CLIENT_ID` | ID da aplicação. |
| `DISCORD_BOT_PREFIX` | Prefixo dos comandos. |
| `DISCORD_GUILD_ID` | Servidor de desenvolvimento (opcional). |
| `DATABASE_URL` | Banco libSQL/SQLite. |
| `BOT_OWNER_IDS` | IDs extras de dono, separados por vírgula. |
| `LOG_LEVEL` | `debug`, `info`, `warn` ou `error`. |
| `MEMORY_LIMIT_MB` | Limite de RAM para o aviso de memória. |
| `LOG_CHANNEL_ID` | Canal da atividade dos jogadores (vazio desliga). |
| `SITE_URL` / `SITE_SYNC_TOKEN` | Endereço do site e token de sincronia com o bot. |
| `DISCORD_CLIENT_SECRET` / `SITE_SESSION_SECRET` | Login com Discord no site. |

Padrões e as variáveis do site estão em [docs/configuracao.md](docs/configuracao.md#variáveis-de-ambiente).

### Scripts

| Script | O que faz |
|:--|:--|
| `npm run dev` / `npm run bot` | Sobe o bot (com ou sem reload). |
| `npm run site` | Sobe o site. |
| `npm run build` / `npm start` | Compila para `dist/` e roda. |
| `npm run typecheck` | Checa os tipos. |
| `npm test` | Roda os testes (`node:test`). |
| `npm run assets` | Gera a pasta `assets/` a partir dos decomps e da PokeAPI. |
| `npm run scrape` | Regera dados e gráficos (há também `scrape:data`, `scrape:sprites`, `scrape:battle`, `scrape:battle-anim`). |
| `npm run emojis:setup` | Gera e sincroniza os app emojis do bot. |
| `npm run translations:check` | Mostra a cobertura das traduções. |
| `npm run db:generate` | Gera a migração depois de mudar o schema. |

## Arquitetura

Discord → `src/core` (comandos e interações) → `src/modules` (serviços, telas e renderizadores) → `src/domain` (regras puras da Gen 3), com SQLite via Drizzle e os dados de `data/generated` e `assets/`. O diagrama e a lista de pastas estão em [docs/arquitetura.md](docs/arquitetura.md).

## Fidelidade aos jogos

Se o jogo faz de um jeito, o bot faz igual. Cada regra é tirada dos decomps (pokefirered `ce6406d`, pokeemerald `6794a61`) e o código cita a função ou tabela de origem. Detalhes em [docs/fidelidade.md](docs/fidelidade.md).

## Dados e assets

`data/generated` traz 386 espécies, 354 golpes e todos os itens da Gen 3, conferidos contra os decomps. Sprites e gráficos não ficam no repositório: o `npm run assets` gera tudo localmente. Veja [docs/fidelidade.md](docs/fidelidade.md#dados-e-assets).

## Traduções (pt-BR)

Os textos ficam em `data/translations/pt-BR/` (com o `en` original e o `pt`), e os termos seguem o [`GLOSSARY.md`](data/translations/pt-BR/GLOSSARY.md). O inglês pintado nas telas é redesenhado em português. Veja [docs/traducoes.md](docs/traducoes.md).

## Roadmap

- [x] Campanha do FireRed inteira, de Pallet Town à Liga, com as Sevii Islands e o pós-jogo
- [x] Motor de batalha da Gen 3 (simples, dupla e multi), captura e animações
- [x] Telas do jogo desenhadas a partir dos decomps, em português
- [x] Cable Club: trocas, Colosseum, `.desafiar` e Union Room
- [x] Minijogos sem fio: Berry Crush, Pokémon Jump e Dodrio Berry Picking
- [x] Conversa movendo o jogo, missões, conquistas e ranking
- [x] Site com mapa, viagem e Personagem
- [x] Town Map, Quest Log, Ajuda, cartas, Mystery Gift e Pokédex com ÁREA, TAMANHO e grito

A lista completa está em [docs/roadmap.md](docs/roadmap.md).

## Aviso legal

O SlideDex é um projeto de fãs, sem fins lucrativos e **sem nenhuma ligação** com a Nintendo, a Game Freak, a Creatures Inc. ou The Pokémon Company. Pokémon e todos os nomes, personagens e gráficos relacionados são marcas e propriedade dos seus respectivos donos.

O repositório não distribui sprites nem gráficos dos jogos: eles são gerados na máquina de quem roda o bot, a partir dos projetos de decompilação da comunidade [pret](https://github.com/pret) e da [PokeAPI](https://github.com/PokeAPI/sprites). As imagens em `docs/images` são capturas de tela do bot, usadas só para ilustrar o projeto.

## Créditos

- [pret/pokefirered](https://github.com/pret/pokefirered) e [pret/pokeemerald](https://github.com/pret/pokeemerald), a fonte das regras, dos dados e dos gráficos.
- [PokéAPI](https://pokeapi.co/) e [PokeAPI/sprites](https://github.com/PokeAPI/sprites), pelos nomes, textos e sprites.
- [discord.js](https://discord.js.org/), [Drizzle ORM](https://orm.drizzle.team/), [libSQL](https://github.com/tursodatabase/libsql) e [sharp](https://sharp.pixelplumbing.com/).

<div align="center">
<sub>Feito com carinho por <a href="https://github.com/slidedex-team">slidedex-team</a>.</sub>
</div>
