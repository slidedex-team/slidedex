# Torneio

[← Voltar à documentação](README.md)

O torneio do servidor: eliminação simples, 1 contra 1, com o time de cada um no nível 50. Quem gerencia o servidor abre as inscrições, os jogadores entram e o bot monta a chave, avisa cada rodada e paga os prêmios.

## Como funciona

1. Quem tem **Gerenciar servidor** (ou o dono do bot) usa `.torneio abrir [horas]` no canal onde o torneio vai acontecer. As inscrições ficam abertas pelo tempo pedido (de meia hora a 48 horas; 2 horas se não disser). Os avisos do torneio vão para esse canal.
2. Os jogadores entram com `.torneio entrar` (e saem com `.torneio sair` enquanto as inscrições estão abertas). Precisa ter cadastro e pelo menos 1 Pokémon na equipe. O máximo é 32 pessoas.
3. Na hora marcada (ou antes, com `.torneio comecar`), o bot sorteia a chave e publica a primeira rodada. Com número ímpar, quem sobra passa direto. Com menos de 2 inscritos, o torneio é cancelado.
4. Cada jogador usa `.torneio jogar` para abrir a sala do Colosseum com o adversário da rodada. A batalha é simples (1 contra 1 na tela), com o time do jogador no nível 50, sem escolher formato nem nível. Cada um escolhe os Pokémon que leva, como no Colosseum.
5. Quem vence passa de fase. Empate: os dois jogam de novo. Quando todas as partidas da rodada acabam, a próxima começa na hora, com prazo novo.

## Prazo e W.O.

Cada rodada tem 24 horas. No fim do prazo, as partidas que não terminaram são resolvidas assim:

| Situação | Resultado |
|:--|:--|
| Só um dos dois chamou a batalha (`.torneio jogar`) | Quem chamou passa por W.O. |
| Os dois chamaram e não terminaram | Sorteio entre os dois |
| Nenhum dos dois chamou | Os dois saem |

Se ninguém sobrar na final, o torneio acaba sem campeão.

## No site

A página **Torneio** do site (ao lado de Ranking e Jogadores) mostra o torneio de cada servidor seu, ao vivo:

- nas inscrições, quem já entrou e quando começa a primeira rodada;
- em andamento, a chave inteira, uma coluna por rodada, com quem passou (e se foi por W.O. ou sorteio), quem já chamou a batalha, o prazo da rodada e a sua partida em destaque;
- no fim, o campeão e o vice (os torneios que acabaram ficam na página por uma semana).

Quando as inscrições abrem, uma rodada começa ou o torneio acaba, quem está com o site aberto recebe o aviso na hora, com o botão **Ver a chave**. Só quem é do servidor do torneio vê.

## Prêmios

| Colocação | Prêmio |
|:--|:--|
| 🥇 Campeão | ₽20.000, 30 pontos na [temporada](temporada.md) e a conquista **Campeão do Torneio** |
| 🥈 Vice | ₽8.000 e 10 pontos na temporada |

Quem for campeão 3 vezes ganha a conquista **Lenda do Torneio**, e os dois finalistas ganham a **Finalista**. As partidas também contam na missão da semana de terminar batalhas contra outros jogadores e na conquista **Duelista** (vencer 10).

## Comandos

| Comando | O que faz |
|:--|:--|
| `.torneio` (`torneios`, `campeonato`, `copa`) | As inscrições, a chave da rodada com a sua partida, ou o resultado do último torneio. |
| `.torneio entrar` / `.torneio sair` | Entra ou sai das inscrições. |
| `.torneio jogar` | Abre a sala com o seu adversário da rodada. |
| `.torneio abrir [horas]` | Admin: abre as inscrições neste canal. |
| `.torneio comecar` | Admin: fecha as inscrições e começa agora. |
| `.torneio cancelar` | Admin: cancela o torneio. |

Um torneio por servidor de cada vez. O torneio sobrevive a um reinício do bot.
