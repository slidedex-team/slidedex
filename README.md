<div align="center">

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

## Recursos

### Campanha · [detalhes](docs/campanha.md)

- Mapas de Kanto com os scripts originais: diálogos, eventos, itens, treinadores que veem você, ginásios, rival e Equipe Rocket.
- Setas fixas, menu **Para onde ir? O que fazer?** e o START do jogo (Pokémon, Mochila e Opções).
- **🌿 Procurar** faz a rodada no mato, com cada passo contando como no jogo.
- Golpes e itens de campo, pisos giratórios, gelo da Icefall Cave e correntezas das Seafoam Islands.
- Safari Zone, Game Corner, Day-Care, tutores, Move Deleter, Name Rater, Fan Club, Hall da Fama e créditos.
- Sevii Islands inteiras, ovos, Navel Rock e Birth Island (como na versão de Switch), Trainer Tower e Cerulean Cave.
- Cães lendários andando por Kanto, braille traduzido, Fame Checker, Pokédex e National Dex.
- **Town Map** e mapa do Voar, **Da última vez…** (o Quest Log) e a **Ajuda** do jogo em cada tela.
- **Mystery Gift:** Wonder Cards e Wonder News do servidor, com o entregador no 2º andar do Centro Pokémon.

### Viagem · [detalhes](docs/viagem.md)

- **🧭 Viajar pelo site:** as viagens começam no mapa do site (o botão **Viajar pelo site** do `.jogar` abre ele); o bot anda sozinho pelo caminho e no tempo de ir clicando.
- Para em encontros, treinadores e cenas, com **🏃 Fugir**, **Usar Repel**, **Cancelar** e **Continuar**.
- Passa no Centro Pokémon quando a equipe está fraca, tem fila de até 3 destinos e atalhos.
- No site: clique no mapa, escolha o trajeto (Mais rápido, Menos mato, Sem treinadores) e acompanhe ao vivo. As paradas e a chegada avisam no seu tópico de jogo.

### Servidor organizado · [detalhes](docs/configuracao.md#canais-do-servidor)

- **🧵 Um tópico por jogador:** o `.jogar` abre (ou reaproveita) o tópico público "Jogo de <nome>" no canal de jogo. Tela, batalhas, loja, PC e avisos ficam lá; o canal principal fica para a conversa.
- **Uma tela só:** abrir o jogo de novo apaga a tela anterior.
- **Canais pelo `.adm canais`:** canal de jogo, canal de aparições (com intervalo mínimo) e canal de avisos (o Acontecendo do site em cartão agrupado).
- **Avisos onde você quiser:** nas Opções do jogo, no tópico, por DM ou desligados. A conversa faz o jogo andar sem o bot responder nem reagir no chat, e há limite de ritmo nos comandos.

### Conversa e comunidade · [detalhes](docs/conversa.md)

- Cada mensagem no chat adianta a viagem, choca ovos, dá amizade e anda a sequência de dias.
- Ranking semanal da conversa com prêmios, e a **Hora do Rush**, que dobra tudo por 20 minutos.
- Pokémon selvagens aparecem no chat; quem clicar primeiro em **Batalhar** leva para o próprio jogo.
- Missões do dia e da semana, Pokémon da semana e 31 conquistas que viram título no cartão.
- **O que fazer agora** (`.agora`): o guia de quem está começando ou perdeu o rumo, com o próximo passo da história pelo save, o evento, as missões e a temporada do dia, e dicas do que a pessoa ainda não experimentou.
- **Temporada** ([detalhes](docs/temporada.md)): o ranking do mês, com pontos por capturas, treinadores, missões, conquistas, insígnias e batalhas entre jogadores, e prêmio para o pódio de cada servidor no dia 1º.
- **Torneio** ([detalhes](docs/torneio.md)): quem gerencia o servidor abre as inscrições com `.torneio abrir`, os jogadores entram com `.torneio entrar` e o bot monta a chave. Eliminação simples, 1 contra 1, com o time de cada um no nível 50, 24 horas por rodada (quem chamou a batalha e o outro não apareceu passa por W.O.). O campeão ganha ₽20.000, 30 pontos na temporada e a conquista **Campeão do Torneio**. A chave aparece ao vivo na página Torneio do site.
- **Aparições** ([detalhes](docs/aparicoes.md)): de 2 a 3 vezes por dia, um Pokémon forte aparece num lugar de Kanto para todo mundo do servidor. Quem vai até lá enfrenta, uma batalha por vez, e quem foge ou perde deixa ele com o HP que sobrou para o próximo, até alguém capturar ou derrotar. O aviso sai no canal de avisos, no site e no mapa, com o HP ao vivo.
- **Eventos todo dia** ([detalhes](docs/eventos.md)): Surto com Pokémon que o FireRed não tem no mato (os exclusivos do LeafGreen), Chuva de Brilho (shiny 8 vezes mais comum) e EXP em Dobro, das 19h às 23h e do meio-dia às 23h no fim de semana.

### Batalhas · [detalhes](docs/batalha.md)

- Motor da Gen 3 por turnos: dano, críticos, status, clima, habilidades, itens, EXP, EVs e evolução.
- Selvagens, treinadores, duplas e Multi 2v2, salvas no banco e com as animações dos golpes.
- Captura com a fórmula da Gen 3 e o RNG do FireRed (`gRngValue`) por jogador.
- Estilo de batalha TROCAR/FIXO e registro com o emoji de cada Pokémon, item e treinador.
- **Cena de batalha** LIGADA/DESLIGADA: desligada, os turnos vêm sem os GIFs dos golpes.

### Jogadores juntos · [detalhes](docs/jogadores.md)

- Trocas e batalhas entre jogadores: clicando no treinador no mapa do site ou no Cable Club do Centro Pokémon.
- Colosseum (Simples, Dupla e Multi) com W.O., placar, regra Nível 50 e o GIF do lado de cada jogador.
- Union Room com os jogadores do servidor, bate-papo, Ver cartão, perfil do Easy Chat e o treinador do e-Reader.
- Cable Club como no jogo (salvar, entrar na sala e sentar à mesa) e **encontro no mapa**: clique em outro treinador no mapa do site para batalhar ou trocar, e o convite abre no Discord.
- **Cartas (Mail)** escritas com o Easy Chat, presas no Pokémon e guardadas na caixa de correio do PC.
- Minijogos sem fio: Berry Crush, Pokémon Jump e Dodrio Berry Picking, com Berry Powder.

### Telas e menus · [detalhes](docs/telas.md)

- Telas do jogo desenhadas a partir dos decomps: batalha, mochila, equipe, resumo, PC, loja, Pokédex e mais.
- Tudo com Components V2: selects para escolher, botões para agir, sem CANCELAR nem dicas de botão do GBA.
- Poké Mart com quantidade digitada, caixas do PC com nome e papel de parede, Opções do jogo.
- Pokédex com a página ÁREA e TAMANHO e o grito de cada Pokémon como áudio.
- Cartão de Treinador com tempo de jogo e ranking do servidor no palco do Hall da Fama.

### Site e Personagem · [site](docs/site.md) · [personagem](docs/personagem.md)

- Mapa de Kanto e das Sevii Islands com os jogadores, Pokédex, golpes, itens e guia, no visual do FireRed.
- Login com Discord para viajar pelo mapa.
- **Personagem:** a foto de treinadora da Leaf com roupa, cabelo, chapéu, sapatos e cores, e o visual do Red (roupa, cabelo, chapéu, sapato e cores), no cartão, nas batalhas entre jogadores e no site.

## Comandos

Prefixo padrão `.`. Atalhos e detalhes em [docs/comandos.md](docs/comandos.md).

| Comando | O que faz |
|:--|:--|
| `.jogar` | Abre o jogo no seu tópico de jogo, no mapa onde você está. |
| `.viagem` | Mostra a viagem em andamento (as viagens começam pelo mapa do site). |
| `.cadastro` | Cria o treinador: menino ou menina e o relógio. |
| `.agora` | O que fazer agora: o próximo passo da história, o dia e dicas. |
| `.perfil [@usuário]` | Cartão de Treinador. |
| `.relogio` | Relógio do jogo. |
| `.missoes` | Missões do dia e da semana. |
| `.conquistas` | Conquistas e título do cartão. |
| `.eventos` | O evento de agora e a agenda dos próximos. |
| `.conversa` | O que a conversa já fez pelo seu jogo. |
| `.temporada` | A temporada do mês: pontos, pódio e prêmios. |
| `.torneio [entrar\|jogar\|abrir]` | O torneio do servidor: inscrições, chave e a sua partida. |
| `.ranking [categoria]` | Ranking do servidor. |
| `.pokedex [número ou nome]` | Pokédex do jogo. |
| `.equipe [info\|lider\|item <posição>]` | Tela de equipe; pela posição (1 a 6) abre o resumo, põe em primeiro ou mexe no item. |
| `.equipe posicao <posição> <posição>` | Troca dois Pokémon da equipe de lugar. |
| `.batalha` | Mostra de novo a batalha em andamento. |
| `.mochila [bolso]` | Mochila do jogo. |
| `.mochila usar <item> [posição]` | Usa um item direto (num Pokémon da equipe, pela posição). |
| `.site` | Link do site. |
| `.ajuda [comando]` | A ajuda em páginas, por grupo (Jogo, Pokémon e mochila, Treinador, Servidor e o que tem dentro do jogo), com menus para pular de página e ver cada comando. |

## Como rodar

Requisitos: Node.js 22.12+ e um bot no [Discord Developer Portal](https://discord.com/developers/applications) com o **Message Content Intent** ligado, convidado com o escopo `bot`.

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
| `DISCORD_GUILD_ID` | Servidor principal (opcional): no site, os servidores aceitos no login. |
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
- [x] Cable Club: trocas, Colosseum e Union Room, e encontro com jogadores no mapa
- [x] Minijogos sem fio: Berry Crush, Pokémon Jump e Dodrio Berry Picking
- [x] Conversa movendo o jogo, missões, conquistas e ranking
- [x] Site com mapa, viagem e Personagem
- [x] Town Map, Quest Log, Ajuda, cartas, Mystery Gift e Pokédex com ÁREA, TAMANHO e grito

A lista completa está em [docs/roadmap.md](docs/roadmap.md).

## Aviso legal

O SlideDex é um projeto de fãs, sem fins lucrativos e **sem nenhuma ligação** com a Nintendo, a Game Freak, a Creatures Inc. ou The Pokémon Company. Pokémon e todos os nomes, personagens e gráficos relacionados são marcas e propriedade dos seus respectivos donos.

O repositório não distribui sprites nem gráficos dos jogos: eles são gerados na máquina de quem roda o bot, a partir dos projetos de decompilação da comunidade [pret](https://github.com/pret) e da [PokeAPI](https://github.com/PokeAPI/sprites).

## Créditos

- [pret/pokefirered](https://github.com/pret/pokefirered) e [pret/pokeemerald](https://github.com/pret/pokeemerald), a fonte das regras, dos dados e dos gráficos.
- [PokéAPI](https://pokeapi.co/) e [PokeAPI/sprites](https://github.com/PokeAPI/sprites), pelos nomes, textos e sprites.
- [discord.js](https://discord.js.org/), [Drizzle ORM](https://orm.drizzle.team/), [libSQL](https://github.com/tursodatabase/libsql) e [sharp](https://sharp.pixelplumbing.com/).

<div align="center">
<sub>Feito com carinho por <a href="https://github.com/slidedex-team">slidedex-team</a>.</sub>
</div>
