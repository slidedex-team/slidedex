# Arquitetura

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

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
    SVC[Serviços: campanha, batalha, multi, Pokédex, loja, cadastro]
    UI[Components V2]
    RENDER[Renderizadores: mapa, batalha, mochila, equipe, PC, Pokédex]
  end
  subgraph Domain["src/domain (regras puras da Gen 3)"]
    ENGINE[Motor de batalha]
    MON[Pokémon, stats, evolução, itens]
  end
  DB[(PostgreSQL via Drizzle)]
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

## Pastas

| Pasta | Conteúdo |
|:--|:--|
| `src/core` | Cliente, logger, registro de comandos, eventos e roteamento de botões e modais. Em `src/core/slash`, os comandos de barra (desligados por enquanto em `SLASH_ENABLED`; ao ligar, o bot tira do Discord os que estavam registrados): cada comando declara o seu `slash` (SlashCommandBuilder em pt-BR e como as opções viram os args) e roda o mesmo handler do comando com ponto, com um `message` adaptado cujo reply responde à interação (efêmero ou público); o registro compara com o que está no Discord antes de reenviar. |
| `src/commands` | Comandos por prefixo, agrupados por tema (jogo, treinador, pokémon, batalha, mochila, troca, geral, admin). |
| `src/domain` | Regras puras da Gen 3, sem Discord: personality value, stats, naturezas, captura, evolução, itens e o motor de batalha (simples, dupla e multi). |
| `src/db` | Schema Drizzle, cliente PostgreSQL (pg; PGlite nos testes) e repositórios (treinadores, Pokémon, mochila, batalhas, campanha, Pokédex e conversa). As migrações ficam em `drizzle/pg/`. |
| `src/modules` | Serviços e apresentação: campanha (mapas, scripts e campo), batalhas, Pokédex, mochila, equipe, loja, cadastro, emojis, i18n e os renderizadores de imagem. |
| `src/modules/chat` | A conversa como motor: as regras puras (dia e semana de Brasília, sequência, ovos, amizade, Hora do Rush, selvagem do chat e pódio), o motor que roda a cada mensagem e o Pokémon selvagem do chat. |
| `src/modules/playerThreads` | A organização do servidor: o tópico de jogo de cada jogador (tabela `player_threads`), a tela única, os avisos no tópico ou por DM, o canal de avisos (o Acontecendo em cartão agrupado) e o `.adm canais`. O limite de ritmo e o "Jogue em #canal" ficam em `src/core/commands` (`rateLimit.ts` e `gate.ts`). |
| `src/modules/missions` | Missões do dia e da semana, o Pokémon da semana e as conquistas: as regras puras e o serviço que soma cada acontecimento do jogo. |
| `src/site` | O site: servidor dividido por assunto (`routes/`: API em JSON, login, imagens, as cascas das páginas e ao vivo) com o mapa de Kanto em blocos, perfil, ranking, Acontecendo, Pokédex, golpes, itens, guia e login com Discord. |
| `src/site/client` | O app do navegador em React 19 com Tailwind CSS v4 (telas, componentes, mapa, ao vivo), empacotado pelo esbuild e compilado pelo Tailwind quando o site sobe. Veja [Site](site.md#código). |
| `tools/scraper` | Pipeline de dados e gráficos (PokéAPI com cache e decomps). |
| `tools/discord` | Scripts que falam com a API do Discord (emojis). |
| `data/generated` | Dados da Gen 3 em JSON, os scripts e mapas da campanha, a ordem por tipo e os habitats da Pokédex e os manifestos de assets. |
| `data/translations/pt-BR` | Textos traduzidos (Pokédex, golpes, itens, habilidades, efeitos). |
| `data/look` | A folha com as peças da foto da Leaf do [Personagem](personagem.md#arquivos). |
| `assets` | Sprites e gráficos do jogo, gerados por `npm run assets` (fora do git). |
