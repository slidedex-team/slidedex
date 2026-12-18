# Comandos

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

O prefixo padrão é `.` e pode ser trocado em `DISCORD_BOT_PREFIX`. Os nomes entre parênteses são atalhos. O `.ajuda [comando]` mostra a mesma lista no Discord.

## Jogo

| Comando | O que faz |
|:--|:--|
| `.jogar` (`play`, `jogo`, `mapa`) | Abre o jogo no mapa onde você está, com o menu para andar, falar, examinar e usar itens e golpes de campo. Veja [Campanha](campanha.md#controles-do-jogar). |
| `.viagem` (`viajar`, `trajeto`, `rota`) | Mostra a viagem como um trajeto do Google Maps, com Atualizar, Continuar e Cancelar. Sem viagem, leva ao mapa do site e ao menu Viajar. Veja [Viagem](viagem.md#o-comando-viagem). |

## Treinador

| Comando | O que faz |
|:--|:--|
| `.cadastro` (`iniciar`, `start`, `comecar`, `começar`, `registrar`) | Cria o treinador como no jogo: menino ou menina e o acerto do relógio. |
| `.perfil [@usuário]` (`treinador`, `trainer`, `card`) | Cartão de treinador com ID, dinheiro, Pokédex, tempo de jogo, insígnias e estrelas; o de outra pessoa tem o botão **Desafiar**. Veja [Cartão de treinador](telas.md#cartão-de-treinador). |
| `.relogio` (`relógio`, `hora`, `clock`) | Mostra o relógio do jogo. |
| `.missoes` (`missões`, `missao`, `missão`, `tarefas`, `quests`) | As 3 missões do dia e as 3 da semana com o progresso e os prêmios, o bônus de fechar todas e o Pokémon da semana. Veja [Missões](conversa.md#missões-do-dia-e-da-semana). |
| `.conquistas` (`conquista`, `titulo`, `título`, `titulos`, `títulos`, `achievements`) | As conquistas desbloqueadas (com a data) e as que faltam, com o menu para escolher o título do cartão de treinador. |
| `.conversa` (`chat`, `papo`, `sequencia`, `sequência`) | O que a conversa já fez pelo seu jogo: sequência de dias, amizade de hoje, placar da semana e Hora do Rush. Veja [Conversa](conversa.md#o-comando-conversa). |
| `.ranking [categoria]` (`rank`, `top`) | Ranking dos treinadores do servidor no estilo do Hall of Fame, com a categoria no select. Veja [Ranking](telas.md#ranking). |

## Pokémon

| Comando | O que faz |
|:--|:--|
| `.pokedex [número ou nome]` (`dex`) | Depois que o Prof. Oak entrega a Pokédex, abre ela na tela do jogo: índice com vistos e capturados, listas, habitats e a página de cada espécie (com o nível dos seus Pokémon daquela espécie e onde estão: a posição na equipe ou o PC). `.dex pikachu` abre direto a página. |
| `.equipe` (`pokemon`, `party`, `time`) | Tela de equipe do jogo (o POKéMON do menu): o Pokémon no select e **Resumo** e **Item** nos botões. Para guardar ou tirar do PC, use o PC do Centro Pokémon no jogo. |
| `.equipe info [posição]` (`resumo`) | Resumo do jogo do Pokémon nessa posição da equipe (1 a 6): dados, atributos, golpes e o resto das páginas, todo em português. Sem a posição, um select pergunta qual. Ex.: `.equipe info 2`. Veja [Traduções](traducoes.md#telas-desenhadas). |
| `.equipe lider <posição>` (`líder`, `lead`, `primeiro`) | Põe esse Pokémon em primeiro; os que estavam na frente descem uma posição. Ex.: `.equipe lider 3`. |
| `.equipe posicao <posição> <posição>` (`posição`, `pos`) | Troca os dois de lugar, como o TROCAR da tela de equipe do jogo. Ex.: `.equipe posicao 1 2`. |
| `.equipe item <posição>` | Abre o Item desse Pokémon: dar um item da mochila para ele segurar ou tirar o que ele segura. Ex.: `.equipe item 1`. |

Mudar a ordem da equipe vale como no jogo, com você livre no mapa: não dá durante uma batalha, no Cable Club, no meio de uma conversa ou tela do `.jogar` (loja, PC, escolher um Pokémon) nem com uma viagem andando. A ordem nova já vale no `.jogar` e aparece no perfil do site.

## Batalha

| Comando | O que faz |
|:--|:--|
| `.batalha` (`battle`, `b`) | Mostra de novo a batalha em andamento. Se ela for no Colosseum, responde com o link da mensagem da sala ou da batalha. |

## Mochila

| Comando | O que faz |
|:--|:--|
| `.mochila [itens\|bolas\|tm\|berries\|chave]` (`bolsa`, `bag`, `itens`, `inventario`, `inventário`) | Mochila do jogo: o bolso e o item nos selects, a descrição antes, e **Usar** ou **Dar a um Pokémon** nos botões. |
| `.mochila usar <item> [posição]` (`.bolsa usar`, `.bag use`) | Usa direto: curas, vitaminas, Rare Candy, pedras de evolução, TMs e HMs, Repel, Teachy TV e Fame Checker. A posição é a do Pokémon na equipe (1 a 6); sem ela, a tela de equipe pergunta em qual. Ex.: `.mochila usar potion 1`. Veja [Mochila](telas.md#mochila). |

## Geral

| Comando | O que faz |
|:--|:--|
| `.site` (`website`, `link`) | Link do site com o mapa, a Pokédex e o guia. |
| `.ajuda [comando]` (`help`, `comandos`) | Lista os comandos e o que dá para fazer dentro do `.jogar`, com um menu para ver como usar cada comando, ou explica um. |

## Dono do bot

O `.adm` (`admin`, `dono`) e o `.evento` só aparecem na ajuda para quem tem permissão de dono (veja `BOT_OWNER_IDS` em [Configuração](configuracao.md)).

| Subcomando | O que faz |
|:--|:--|
| `.adm ver\|item\|dinheiro\|pokemon\|curar ...` | Ver um jogador e mexer nos itens, no dinheiro e nos Pokémon dele, ou curar a equipe. |
| `.adm memoria` | Mostra a RAM em uso. Perto de 80% do limite (`MEMORY_LIMIT_MB`), o bot avisa os donos por mensagem direta, no máximo 1 vez por hora. |
| `.evento` (`eventos`, `mysterygift`) | Cria, publica e encerra as distribuições do Mystery Gift (Wonder Card com prêmio ou Wonder News). |
| `.adm backup` | Faz um backup dos saves na hora e manda na DM de quem pediu. |
| `.adm erros` | O canal onde foi usado passa a receber os avisos e erros do bot, juntos a cada 15 segundos (repetidos viram ×N). `.adm erros off` desliga. |
