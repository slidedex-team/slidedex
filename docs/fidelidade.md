# Fidelidade aos jogos

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

A regra do projeto é simples: se o jogo faz de um jeito, o bot faz igual. Cada regra é tirada do código dos decomps (pokefirered `ce6406d`, pokeemerald `6794a61`), e o código cita a função ou tabela de origem.

## Regras

- **Dados:** `gSpeciesInfo`, `gBattleMoves`, `gItems`, `gEvolutionTable`, `gLevelUpLearnsets` e `gTypeEffectiveness` são lidos direto dos decomps. A PokéAPI fornece nomes, textos e learnsets, com os campos `past_*` aplicados para voltar aos valores da Gen 3. Quando as fontes discordam, vale o decomp, e a divergência vai para `validation-report.json`.
- **Gráficos:** o renderizador lê os tiles 4bpp, as paletas JASC e os tilemaps do GBA e monta a tela de 240×160 nas mesmas posições do jogo. A fonte do jogo é usada nos textos.
- **Personality value:** gênero, shiny, natureza e letra do Unown saem do PV com as fórmulas da Gen 3.
- **RNG:** o LCG do FireRed, um por jogador (veja [Batalhas](batalha.md#o-rng-do-firered)).

### Batalha

- Ordem de turno de `GetWhoStrikesFirst`.
- Dano de `CalculateBaseDamage`, com a ordem de arredondamento do jogo.
- A tabela de tipos na ordem original e os efeitos de golpe por `EFFECT_*`.
- Na dupla valem as regras de alvo de `GetMoveTarget`, o dano dividido em golpes de área e as telas reduzindo 2×(x/3).

### Diferenças entre versões

- Perda de dinheiro ao desmaiar: no FRLG, nível mais alto × multiplicador; no Emerald, metade.
- Amulet Coin, tabelas de Pickup e as habilidades de encontro que só existem no Emerald.

## Dados e assets

Dados completos da Gen 3: 386 espécies, 354 golpes e todos os itens, conferidos contra os decomps. Ficam em `data/generated` (já no repositório):

| Arquivo | Conteúdo |
|:--|:--|
| `species.json` | 386 espécies: tipos, stats, EVs, habilidades, captura, exp, gênero, ovos, itens segurados, Pokédex e formas. |
| `moves.json` | 354 golpes: tipo, poder, precisão, PP, prioridade, efeito do motor, alvo e flags. |
| `items.json` | Itens com índice da Gen 3, preço, bolso e hold effect. |
| `learnsets.json` | Level-up na ordem do jogo, TM/HM, ovo e tutor, por versão. |
| `evolutions.json` | Métodos de evolução da Gen 3, incluindo Shedinja e a Beleza do Feebas. |
| `type-chart.json` | Tabela de tipos na ordem do jogo. |

### Gráficos

- Os sprites vêm de [PokeAPI/sprites](https://github.com/PokeAPI/sprites) (`generation-iii`), com as versões FRLG, RS e Emerald (incluindo os animados do Emerald, convertidos para GIF).
- Os gráficos de batalha (simples e dupla), mapa, mochila, equipe, resumo, PC, Teachy TV, Pokédex e relógio são extraídos dos decomps pelos scripts de `tools/scraper`.
- Nada disso fica no repositório: tudo é gerado localmente pelo `npm run assets` (veja [Configuração](configuracao.md#por-que-os-gráficos-não-estão-no-repositório)).
