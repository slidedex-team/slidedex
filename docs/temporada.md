# Temporada

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

A temporada é o ranking do mês. Jogar dá pontos, o ranking de cada servidor mostra quem fez mais, e no dia 1º (meia-noite de Brasília) o pódio ganha prêmio e todo mundo volta ao zero.

## Quanto vale

| O que | Pontos |
| --- | --- |
| Capturar um Pokémon | 1 |
| Capturar um shiny | mais 10 (11 no total) |
| Vencer um treinador | 2 |
| Evoluir um Pokémon | 2 |
| Chocar um ovo | 3 |
| Cumprir uma missão | 5 |
| Vencer uma batalha contra outro jogador | 5 |
| Empatar uma batalha contra outro jogador | 2 (cada um) |
| Desbloquear uma conquista | 10 |
| Ganhar uma insígnia | 15 |
| Entrar no Hall of Fame | 30 |
| Capturar ou derrotar o Pokémon de uma [aparição](aparicoes.md) | 15 |
| Ajudar a tirar o HP do Pokémon de uma aparição | 3 |
| Ser campeão de um [torneio](torneio.md) | 30 |
| Ser vice de um torneio | 10 |

- Os pontos são do jogador, não do servidor: quem está em mais de um servidor tem os mesmos pontos em todos, e o ranking de cada servidor mostra só quem está nele.
- A conversa no chat não dá pontos na temporada; ela tem o ranking da semana dela (veja [Conversa](conversa.md)).
- Derrotar Pokémon selvagens também não conta, para a temporada não virar só treino.

## Prêmios

| Lugar | Prêmio |
| --- | --- |
| 🥇 1º | ₽30.000 e 5 Rare Candy |
| 🥈 2º | ₽15.000 e 3 Rare Candy |
| 🥉 3º | ₽7.500 e 2 Rare Candy |

- O pódio é de cada servidor, entre quem está nele, com pelo menos 50 pontos.
- Quem fica no pódio de mais de um servidor leva o prêmio uma vez só por temporada (o do primeiro servidor premiado); nos outros ele aparece com "já levou o prêmio".
- O cartão com o pódio vai para o canal de avisos do servidor (o `.adm canais avisos`). Sem canal de avisos, o prêmio é pago do mesmo jeito.
- Se o bot estiver desligado na virada, o pódio sai quando ele ligar (ele confere de hora em hora).
- Três conquistas novas saem da temporada: **No Pódio** (ficar no pódio uma vez), **Campeão da Temporada** (terminar em 1º) e **Dinastia** (terminar 3 vezes em 1º).

## Onde ver

- `.temporada` (`season`, `mes`): os seus pontos e a sua posição no servidor, o pódio de agora, o quadro de pontos, os prêmios e quando a temporada acaba.
- `.ranking temporada`: a lista inteira do servidor, no ranking do Hall of Fame.
- No site, a aba **Temporada** do Ranking, com a data em que ela fecha.

## No código

| Arquivo | O que faz |
| --- | --- |
| `src/modules/season/rules.ts` | O mês de Brasília, quanto cada coisa vale, os prêmios e o pódio (regras puras). |
| `src/modules/season/service.ts` | Soma os pontos (com as missões e pelo canal de atividade) e premia as temporadas que acabaram. |
| `src/db/repositories/SeasonRepository.ts` | As tabelas `season_points` (os pontos e o lugar premiado de cada jogador em cada mês) e `season_awards` (os servidores já premiados). |
| `src/commands/trainer/season.ts` | O `.temporada`. |
