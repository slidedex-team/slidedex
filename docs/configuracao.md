# Configuração e scripts

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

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

- O bot lê `.env.local` e depois `.env`.
- Os dados de jogo (`data/generated`) já vêm no repositório.

### Convite e permissões

- Convide o bot com o escopo `bot`: `https://discord.com/oauth2/authorize?client_id=<DISCORD_CLIENT_ID>&scope=bot&permissions=326417902656`.
- As permissões do convite: Ver canais, Enviar mensagens, Enviar mensagens em tópicos, Criar tópicos públicos, Gerenciar tópicos, Inserir links, Anexar arquivos, Ler histórico de mensagens, Adicionar reações, Usar emojis externos e Gerenciar mensagens (só para apagar o "Jogue em #canal" e o comando com ponto depois de alguns segundos).
- Os comandos de barra estão desligados (`SLASH_ENABLED` em `src/core/slash/register.ts`): ao ligar, o bot tira do Discord os que tinha registrado.

### Canais do servidor

Quem tem **Gerenciar servidor** (ou o dono do bot) escolhe os canais com o `.adm canais` (ou `/adm canais`). Tudo é opcional:

- `.adm canais jogo #jogar`: o **canal de jogo**. Cada `.jogar` abre ou reaproveita o tópico público "Jogo de <username>" do jogador lá (sem mensagem-semente; o Discord mostra "fulano iniciou um tópico" e arquiva sozinho depois de um dia parado). Com ele, o bot só fala nos canais do SlideDex (veja [Onde o bot fala](#onde-o-bot-fala)); num deles, comando de jogo recebe "Jogue em #jogar". Sem canal de jogo, o tópico nasce no canal onde o `.jogar` foi usado, e quem administra recebe a dica de como escolher.
- `.adm canais aparicoes #selvagens`: o **canal de aparições**. Lá saem os avisos das [aparições](aparicoes.md) e das [raids](raids.md) do servidor, com o lugar do mapa para onde ir. Sem ele, saem no canal de avisos.
- `.adm canais avisos #acontecendo`: o **canal de avisos**. O "Acontecendo" do site em cartão agrupado a cada 5 minutos (captura de shiny ou lendário, shiny chocado, insígnia, Hall da Fama), sem marcar ninguém, só com quem está no servidor. A Hora do Rush e os vencedores da semana do chat também saem lá.
- `off` no lugar do canal desliga; `aqui` usa o canal atual. O bot avisa se faltar alguma permissão no canal escolhido.

### Onde o bot fala

No servidor oficial (`DISCORD_GUILD_ID`) e em todo servidor com canal de jogo escolhido, uma trava na saída do bot (`src/core/quiet.ts`) só deixa passar mensagem, tópico e reação nos canais do `.adm canais`, no `LOG_CHANNEL_ID`, no canal do `.adm erros`, nos de `REPLY_CHANNEL_IDS` e nos tópicos deles. Ela não depende das permissões do Discord, porque um bot administrador passa por cima delas. Fora desses canais só saem a resposta a um comando dos donos ou da moderação e a mensagem do `.teaser #canal`.

No servidor oficial, os comandos de quem joga só valem no canal de jogo, nos de `REPLY_CHANNEL_IDS` e nos tópicos deles: fora dali o comando com ponto fica sem resposta, e o de barra responde "Jogue em #jogar" só para quem usou. A conversa só conta para o jogo (viagem, ovos, amizade, sequência, semana, missões e Hora do Rush) nos canais de `CHAT_CHANNEL_IDS`.

### Por que os gráficos não estão no repositório?

- Sprites, cenários, mochila, tela de equipe e relógio são arte da Nintendo/Game Freak, então o repositório não redistribui esses arquivos.
- O `npm run assets` baixa tudo direto das fontes públicas ([pret](https://github.com/pret), em commits fixos, e [PokeAPI/sprites](https://github.com/PokeAPI/sprites)) e monta a pasta `assets/` na sua máquina.
- Leva alguns minutos na primeira vez; depois fica em cache.
- Sem essa pasta o bot ainda funciona, mas responde só com texto.

## Banco e backups

- O banco é PostgreSQL (o da Square Cloud em produção) e as migrações (em `drizzle/pg/`) rodam sozinhas ao iniciar. Para rodar localmente sem servidor, use `DATABASE_URL=pglite:storage/pgdata` (um Postgres embutido numa pasta).
- Todo dia às 4h de Brasília (e ao ligar, se o último tiver mais de um dia) o bot exporta o banco inteiro num JSON compactado em `storage/backups` (ficam os 7 últimos) e manda por DM aos donos, fora da hospedagem.
- `.adm backup` faz um backup na hora (veja [Comandos](comandos.md#dono-do-bot)).
- **Para restaurar:** desligue o bot e rode `npm run db:copy -- --from <backup .json.gz> --replace` (o mesmo comando copia um arquivo SQLite antigo para o Postgres).

## Emojis

- Os emojis ficam todos nos **app emojis** do próprio bot (nada de servidor de emojis).
- Num bot novo, rode `npm run assets` e depois `npm run emojis:setup`.
- Ao ligar, o bot lê os app emojis dele pelo nome, então funciona mesmo com o `emojis.json` vindo de outro app.

## Variáveis de ambiente

| Variável | Descrição |
|:--|:--|
| `DISCORD_BOT_TOKEN` | Token do bot (obrigatório). |
| `DISCORD_CLIENT_ID` | ID da aplicação (obrigatório). |
| `DISCORD_BOT_PREFIX` | Prefixo dos comandos: `.` no `.env.example` (sem a variável, `!`). |
| `DISCORD_GUILD_ID` | No bot, o servidor de onde os comandos de barra saem ao ligar (eles estão desligados). No site, os servidores aceitos no login e contados na Semana do chat (um ou vários, separados por vírgula). |
| `DATABASE_URL` | Banco PostgreSQL (`postgresql://…`; obrigatório) ou `pglite:<pasta>` para rodar localmente. Aceita também `SQUARE_DB_URL`. |
| `DATABASE_CA_CERT` / `DATABASE_CLIENT_CERT` / `DATABASE_CLIENT_KEY` | Certificados do PostgreSQL da Square Cloud (o PEM, o PEM em base64 ou o caminho do arquivo). Aceita também `SQUARE_DB_CA_CRT`, `SQUARE_DB_PEM` e `SQUARE_DB_KEY`. |
| `BOT_OWNER_IDS` | Quem usa o `.adm` e o painel `/admin` do site, separados por vírgula. Sem ela, valem os dois donos escritos em `src/config/env.ts` e mais ninguém; com ela, só os IDs dela. |
| `LOG_LEVEL` | `debug`, `info` (padrão), `warn` ou `error`. |
| `MEMORY_LIMIT_MB` | Limite de RAM do bot (padrão 2048, o `MEMORY` do `squarecloud.app`), usado no aviso de memória. |
| `LOG_CHANNEL_ID` | Canal da atividade dos jogadores (padrão: o logdex do servidor oficial). Vazio desliga. Veja [abaixo](#canal-de-atividade). |
| `REPLY_CHANNEL_IDS` | Outros canais em que o bot responde a comandos além do canal de jogo, separados por vírgula (padrão: nenhum). |
| `CHAT_CHANNEL_IDS` | Os canais do servidor oficial em que a conversa conta para o jogo, separados por vírgula (padrão: o chat-escuro). Vazio: todos contam. |
| `SITE_URL` | Endereço oficial do site (em produção `https://slidedex.site`; padrão `https://slidedex.squareweb.app`). As páginas abertas pelo endereço antigo da Square vão para ele; a API continua nos dois. No Discord Developer Portal, o redirect do login é `<SITE_URL>/entrar/discord`. |
| `SITE_SYNC_TOKEN` | Token (16+ caracteres) que o bot usa para mandar as posições dos jogadores e buscar os pedidos de viagem feitos no site (opcional). |
| `DISCORD_CLIENT_SECRET` / `SITE_SESSION_SECRET` | Login com Discord no site (só no processo do site). |
| `PORT` | Porta do site (padrão 80; só no processo do site). |
| `SQUARE_AI_KEY` | Chave do AI Gateway da Square Cloud (escopo de IA) para o Prof. Oak (`.oak`). Sem ela, vale a `SQUARE_CLOUD_API_KEY`; sem nenhuma, o `.oak` responde que o professor está fora. |
| `ANIMATION_THREADS` | Quantas threads desenham as animações de batalha (padrão: até 3, deixando um núcleo livre). Útil em hospedagem com poucas vCPUs. |

### Canal de atividade

O `LOG_CHANNEL_ID` recebe, em lotes a cada 5 segundos e sem pingar ninguém:

- novo treinador, capturas (shiny e lendários em destaque), Pokémon recebidos, ovos chocados, evoluções, insígnias e Hall da Fama;
- trocas, minijogos e o resultado das batalhas entre jogadores;
- vitórias contra o rival, a Elite dos Quatro, o Campeão, a Equipe Rocket e o treinador do e-Reader;
- toda derrota para treinador (inclusive na Trainer Tower) e quem apagou contra Pokémon selvagem;
- shiny e lendários selvagens: quando aparecem e como acabou, se não foram capturados;
- os itens-chave e HMs recebidos pela primeira vez;
- conquistas desbloqueadas.

Cada linha leva o emoji da coisa: o Pokémon, o item, a insígnia, o sprite do treinador ou do líder, o do jogador no cadastro e o Centro Pokémon. Do lado dela, um botão abre a página no site: o mapa no bloco exato onde aconteceu (com um alfinete), o item, o Pokémon na Pokédex, o líder ou treinador, o perfil ou o ranking. O canal de avisos do servidor, os eventos, as aparições, as raids, o torneio e o fim da temporada também têm o botão deles.

## Scripts

| Script | O que faz |
|:--|:--|
| `npm run dev` | Sobe o bot com reload a cada arquivo salvo. |
| `npm run bot` | Sobe o bot sem reload. |
| `npm run site` | Sobe o site (mapa, Pokédex e guia). |
| `npm run build` / `npm start` | Compila para `dist/` e roda. |
| `npm run typecheck` | Checa os tipos de `src/` e `tools/`. |
| `npm test` | Roda os testes (`node:test`). |
| `npm run assets` | Gera a pasta `assets/` (sprites, batalha, mochila, equipe, resumo e relógio) a partir dos decomps e da PokeAPI. |
| `npm run scrape` | Regera os dados de jogo e todos os gráficos. |
| `npm run scrape:data` | Dados da Gen 3 (PokéAPI + decomps). `--decomp-ref <sha>` fixa a versão dos decomps. |
| `npm run scrape:sprites` | Sprites da Gen 3 (`--range 1-151`, `--force`, `--no-animated`). |
| `npm run scrape:battle` / `scrape:battle-anim` | Gráficos de batalha e as animações dos golpes extraídos dos decomps. |
| `npm run emojis:setup` | Gera os emojis do bot e sincroniza os app emojis. Veja [abaixo](#emojissetup). |
| `npm run translations:check` | Mostra a cobertura das traduções pt-BR. |
| `npm run db:generate` | Gera a migração SQL depois de mudar `src/db/schema.ts`. |

### Gráficos fora do `npm run assets`

Os gráficos do mapa, PC, loja, troca, caça-níqueis, Teachy TV e Pokédex saem com:

```bash
npx tsx tools/scraper/cli.ts <overworld|pc|shop|trade|slots|teachy-tv|pokedex>
```

### emojis:setup

- Gera todos os emojis do bot a partir dos gráficos do jogo e deixa os **app emojis** do bot iguais a eles.
- Grupos: Pokémon (ícone do menu), itens (ícone da mochila do FireRed, um disco por tipo para as TMs e HMs), tipos, categorias de concurso e problemas de status (as etiquetas do jogo escritas em português), barra de HP, personagens, prédios, as 8 insígnias de Kanto e os **emojis em pixel** (grupo `pixel`).
- Cria os que faltam, troca só os que mudaram (compara os pixels com os do Discord) e escreve `data/generated/emojis.json`.
- Opções: `--only pokemon,items,labels,hp,overworld,pixel` faz só esses grupos, `--dry-run` mostra o que mudaria sem enviar, `--preview <pasta>` salva os PNGs e `--prune` apaga app emojis que não são mais usados.
- Precisa da pasta `assets/` (`npm run assets`) e do token no `.env.local`.

### Emojis em pixel

- O bot não manda emoji do sistema (o do Windows ou do celular): cada emoji dos textos vira o app emoji em pixel com o mesmo desenho, no estilo do GBA. A troca é feita uma vez só, na saída para o Discord (`src/modules/emojis/pixel.ts`, ligada no REST do bot): o texto das mensagens e dos componentes, o emoji dos botões e das opções de menu (o emoji do começo do rótulo vai para o campo de emoji) e as reações. Onde o Discord não mostra app emoji (título de janela, texto cinza de menu, descrição de opção, nome de tópico), o emoji sai. Dentro de código (entre crases) o emoji fica, e a mensagem que passaria do limite do Discord com os app emojis fica com o texto de antes.
- O nome de cada um é `e_` mais o código do emoji (`e_26a0` é o ⚠️). Os que o jogo já tem usam o app emoji do jogo (`GAME_EMOJIS`): 🗺️ é o Town Map, 🧴 a Repel, 🏥 o Centro Pokémon, ☠️ o PSN e outros. ✖️, ✕ e ❌ usam o mesmo desenho, assim como ✔ e ✅ e ❔ e ❓.
- O grupo `pixel` acha sozinho os emojis do código (`src`, sem os testes) e desenha cada um em 16 px com cores chapadas e contorno escuro (claro nos desenhos escuros), a partir do [Twemoji](https://github.com/jdecked/twemoji) (CC-BY 4.0), reduzido pegando a cor que mais aparece em cada pedaço; o ♂ e o ♀ são desenhados no código, como os do jogo. Os PNGs do Twemoji ficam em `.cache/twemoji`.
- Usou um emoji novo no código? Rode `npm run emojis:setup -- --only pixel`: o teste `tools/discord/pixelEmojis.test.ts` falha enquanto algum emoji do código não tiver o desenho no bot.
