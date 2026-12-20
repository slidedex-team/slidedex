# Conversa e comunidade

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

O SlideDex foi feito para movimentar o chat: cada mensagem de verdade num servidor com o bot conta para o jogo de quem mandou, e responder ou mencionar outra pessoa vale o dobro.

## O que conta como mensagem

Para premiar conversa e não flood, a mensagem conta se:

- for no máximo uma a cada 30 segundos;
- tiver pelo menos 8 letras (sem contar menções, emojis e links);
- não repetir a anterior;
- não for comando.

## O que a conversa faz

- **Viagem:** cada mensagem encurta a viagem a pé em 15 segundos (30 conversando com alguém), sem nunca pular uma parada. Detalhes em [Viagem](viagem.md#a-conversa-adianta-a-viagem).
- **Ovos:** cada mensagem conta 64 passos para os ovos da equipe (128 conversando com alguém). A cada 256 passos sai um ciclo de cada ovo, como no `stepCounter` do jogo. O ovo que fica pronto choca no próximo passo dado no jogo, e a mensagem ganha a reação 🥚.
- **Amizade:** o primeiro da equipe (fora os ovos) ganha +1 de amizade por mensagem (+2 conversando com alguém), até 30 por dia, com o bônus da Soothe Bell e da Luxury Ball. Quando ele passa de 220, a amizade das evoluções do Golbat, Eevee, Pichu, Cleffa, Igglybuff, Togepi e Chansey, a mensagem ganha a reação 💖.
- **Sequência de dias:** 5 mensagens no dia (horário de Brasília) cumprem a meta e a sequência anda. Cada dia paga de ₽200 a ₽1.000 (cresce até o 9º dia), com Rare Candy a cada 7 dias seguidos e Master Ball a cada 30. Pular um dia zera. A mensagem da meta ganha a reação 🔥 (o detalhe fica no `.conversa`).

Nada disso vira cartão no chat: missão cumprida vira a reação 📋, todas as missões 🎉 e conquista nova 🏅, e o detalhe fica no `.missoes` e no `.conquistas`.

## Ranking semanal

- Cada mensagem soma pontos na semana do servidor (segunda a domingo, horário de Brasília).
- Na virada, o pódio com pelo menos 30 pontos ganha ₽10.000 e 3 Rare Candy, ₽5.000 e 2, ou ₽2.500 e 1.
- O resultado sai num cartão no canal de avisos do servidor (`.adm canais avisos`) ou, sem ele, no canal onde o 1º lugar falou por último.
- O bot confere de hora em hora e paga as semanas que viraram com ele desligado, uma vez só.
- O placar também está no `.ranking` (categoria Conversa da semana).

## Hora do Rush

- Quando o servidor junta 40 mensagens que contam, de 3 pessoas ou mais, em meia hora, o bot avisa no canal de avisos (ou no de aparições; sem nenhum, no canal da conversa).
- Por 20 minutos tudo isso vale o dobro, e os Pokémon selvagens do chat aparecem mais.
- Outra Hora do Rush só 3 horas depois.
- A Hora do Rush e o selvagem que está esperando ficam guardados no banco e voltam se o bot reiniciar.

## Pokémon selvagem no chat

- Aparece num canal com pelo menos 2 pessoas conversando nos últimos 10 minutos, a cada 10 a 18 mensagens que contam (5 a 9 na Hora do Rush).
- No máximo um a cada 10 minutos por servidor (3 na Hora do Rush), ou o intervalo mínimo do canal de aparições, se for maior.
- Com o canal de aparições escolhido (`.adm canais aparicoes #canal [minutos]`), aparece sempre lá; sem ele, no canal da conversa, nunca dentro de um tópico de jogo.
- Sai das tabelas de encontro do FireRed (os comuns aparecem mais) e vai embora em 10 minutos.
- Quem clicar primeiro em **Batalhar** leva ele para o próprio jogo: o cartão do chat diz quem levou e a tela com o encontro esperando abre no tópico de jogo dessa pessoa (sem tópico, a própria mensagem vira a tela).
- A batalha é a da campanha (com captura, EXP e Pokédex), e o nível acompanha a equipe: 1 a 4 abaixo do mais forte, nunca abaixo do nível em que ele aparece no jogo.
- Quem está viajando tem a viagem parada ali e continua depois.
- Não dá para pegar no meio de uma batalha, cena ou caminhada, na Safari Zone, na Pokémon Tower nem na Trainer Tower.

## O comando `.conversa`

Mostra o que a conversa no chat já fez pelo seu jogo:

- a sequência de dias, com o próximo prêmio;
- a amizade dada hoje ao primeiro da equipe;
- o placar da semana neste servidor, com o pódio e os prêmios;
- a Hora do Rush (ativa ou quanto falta).

## Missões do dia e da semana

- Cada jogador tem 3 missões por dia e 3 por semana, sorteadas só para ele (sempre as mesmas no período).
- Tipos: capturar Pokémon (de qualquer tipo ou de um tipo do dia), derrotar selvagens, vencer treinadores, evoluir, chegar ao destino de viagens e conversar no chat.
- Na semana, a partir de 21/12/2026, também entram as do servidor: capturar 3 Pokémon de [Surto](eventos.md) (₽4.000), enfrentar 2 [aparições](aparicoes.md) (₽4.000) e terminar 2 batalhas contra outros jogadores, no Colosseum ou no [torneio](torneio.md) (₽3.000; perder também conta).
- O prêmio cai na hora e aparece no fim da batalha, na chegada da viagem ou numa resposta no chat.
- Fechar as 3 do dia paga 3 Ultra Balls; as 3 da semana, 2 Rare Candy.
- As do dia trocam à meia-noite de Brasília e as da semana na segunda.
- O `.missoes` mostra o progresso com barras, os prêmios, o bônus de fechar todas e o Pokémon da semana.
- No **mapa do site**, as missões que dependem de lugar aparecem no cartão Agora no mapa (em **Suas missões**) e no mapa: capturar de um tipo e o Pokémon da semana marcam as rotas, cavernas e ilhas onde ele aparece do jeito que você consegue encontrar (no mato sempre; na água só com Surf; na pesca só com a vara certa, com 2 Pokémon da Old Rod, 3 da Good Rod e 5 da Super Rod; no Rock Smash só com ele). O mapa marca só os 8 lugares mais perto de onde você está (os de dentro, como cavernas e andares, contam pela entrada em Kanto), e o cartão diz quantos servem ao todo ("Viridian City e mais 55"); o Surto e as aparições usam o lugar de agora. Cada clique no botão leva ao próximo lugar, do mais perto para o mais longe.

## Pokémon da semana

- Toda semana uma espécie dos selvagens do FireRed (das que aparecem bastante) vira o Pokémon da semana, a mesma para todo mundo.
- Ela aparece 5 vezes mais nos Pokémon selvagens do chat, com o cartão dourado ⭐.
- Capturar uma cumpre a missão fixa da semana (₽3.000 e uma Rare Candy).

## Conquistas e títulos

- 31 conquistas saem do que o jogador já fez: Pokédex, insígnias, Hall of Fame, shinies, ovos chocados, sequência de conversa, mensagens, missões cumpridas, tempo de jogo, o pódio da [temporada](temporada.md), os [torneios](torneio.md) (vencer 1 ou 3, chegar à final), as batalhas contra outros jogadores (vencer 10), as [aparições](aparicoes.md) (capturar ou derrotar 1, enfrentar 10) e o [Surto](eventos.md) (capturar 10).
- Nunca voltam a trancar e são avisadas na hora e no canal de atividade.
- Qualquer uma desbloqueada pode virar o título que aparece em cima do cartão de treinador.
- O `.conquistas` mostra as desbloqueadas (com a data) e as que faltam, com o menu para escolher o título.
