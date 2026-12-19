# Comandos

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

O jeito principal são os **comandos de barra**: digite `/` no Discord e escolha. A resposta fica **só para você** ("só você pode ver") e não enche o chat; o `/jogar` e o `/batalha` são públicos porque a tela do jogo fica no seu tópico de jogo e o bot continua editando. Os comandos com ponto continuam valendo do mesmo jeito; neles, uma vez por dia, o cartão traz no pé a dica do comando de barra.

O prefixo padrão é `.` e pode ser trocado em `DISCORD_BOT_PREFIX`. Os nomes entre parênteses são atalhos. O `/ajuda` (ou `.ajuda [comando]`) mostra a mesma lista no Discord.

## Comandos de barra

Os campos com autocompletar mostram a sua equipe (posição e nome), os itens da sua mochila, as espécies que você já viu na Pokédex ou os treinadores do servidor.

| Comando | Opções | Resposta |
|:--|:--|:--|
| `/jogar` | | Pública, no seu tópico de jogo (o aviso "Seu jogo está em…" fica só para você) |
| `/equipe ver` | | Só para você |
| `/equipe info` | `posicao` (opcional, autocompletar) | Só para você |
| `/equipe lider` | `posicao` (autocompletar) | Só para você |
| `/equipe posicao` | `de`, `para` (autocompletar) | Só para você |
| `/equipe item` | `posicao` (autocompletar) | Só para você |
| `/mochila ver` | `bolso` (Itens, Poké Balls, TMs e HMs, Berries, Itens-chave) | Só para você |
| `/mochila usar` | `item` (autocompletar com os itens da mochila), `posicao` (opcional) | Só para você |
| `/perfil` | `jogador` (opcional, autocompletar com os treinadores do servidor) | Só para você |
| `/pokedex` | `especie` (opcional, autocompletar com as que você viu) | Só para você |
| `/ranking` | `categoria` (opcional, lista) | Só para você |
| `/missoes`, `/conquistas`, `/conversa`, `/relogio` | | Só para você |
| `/cadastro` | | Só para você |
| `/batalha` | | Pública (a batalha); o aviso "sem batalha" fica só para você |
| `/site` | | Só para você |
| `/ajuda` | `comando` (opcional, autocompletar) | Só para você |
| `/adm canais` | `ver`, `jogo [canal:]`, `aparicoes [canal:] [minutos:]`, `avisos [canal:]`, cada um com `desligar:` (canal vazio: este canal) | Só para você (o dono do bot ou quem tem Gerenciar servidor) |
| `/adm` | `canais` (ver, jogo, aparicoes, avisos), `ver`, `curar`, `item`, `dinheiro`, `pokemon`, `memoria`, `backup`, `erros` e `comando texto:` (qualquer outro subcomando do `.adm`, com `canal` opcional) | Só para você (aparece para quem tem Gerenciar servidor; o bot confere o dono) |
| `/evento` | | Só para você (aparece para quem tem Gerenciar servidor; o bot confere o dono) |

Os avisos de texto (erros, "Jogue em #canal", "Calma!") são sempre só para quem usou. O limite de ritmo e o canal de jogo valem igual para a barra e para o ponto.

## Tópico de jogo, canal de jogo e limite de ritmo

- O `.jogar` (ou `/jogar`) abre o tópico público **"Jogo de <nome>"** de cada jogador no canal de jogo (sem o canal escolhido, no canal onde o comando foi usado). Se o tópico foi arquivado, ele volta; se foi apagado ou trancado, nasce outro. A tela, as batalhas, a loja, o PC e os avisos ficam lá.
- Uma tela só por jogador: abrir de novo apaga a tela anterior (sem permissão para apagar, ela vira "Esta tela foi aberta de novo em outra mensagem", sem botões).
- Chamado de outro canal, o `.jogar` responde "Seu jogo está em #tópico" e a resposta some em alguns segundos (com o comando, se o bot puder apagar mensagens).
- Com o canal de jogo escolhido, os comandos de jogo (`.viagem`, `.batalha`, `.equipe`, `.mochila`, `.pokedex`, `.relogio`, `.cadastro`) fora dele e dos tópicos dele recebem "Jogue em #canal" (só para você na barra; no ponto, some em alguns segundos). Os outros (`.perfil`, `.ranking`, `.conversa`...) valem em qualquer canal.
- Batalha, troca, Cable Club, Union Room e minijogos entre jogadores abrem no tópico de quem chamou, e o outro jogador é adicionado ao tópico (e marcado lá, nunca no canal da conversa).
- **Limite de ritmo:** até 5 comandos digitados a cada 10 segundos por pessoa. Passou disso, o comando é ignorado com um aviso discreto (a reação ⏳ no ponto, "Calma!" só para você na barra). Os cliques nos botões do jogo não contam.

## Jogo

| Comando | O que faz |
|:--|:--|
| `.jogar` (`play`, `jogo`, `mapa`) | Abre o jogo no seu tópico "Jogo de <nome>" (criado ou reaproveitado no canal de jogo; abrir de novo apaga a tela anterior) no mapa onde você está, com o menu para andar, falar, examinar e usar itens e golpes de campo. Veja [Campanha](campanha.md#controles-do-jogar). |
| `.viagem` (`viajar`, `trajeto`, `rota`) | Mostra a viagem como um trajeto do Google Maps, com Atualizar, Continuar e Cancelar. Sem viagem, leva ao mapa do site, onde as viagens começam (o bot não começa mais viagens). Veja [Viagem](viagem.md#o-comando-viagem). |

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

O `.adm` (`admin`, `dono`) e o `.evento` só aparecem na ajuda para quem tem permissão de dono (veja `BOT_OWNER_IDS` em [Configuração](configuracao.md)). O `.adm canais` vale também para quem tem **Gerenciar servidor**.

| Subcomando | O que faz |
|:--|:--|
| `.adm ver\|item\|dinheiro\|pokemon\|curar ...` | Ver um jogador e mexer nos itens, no dinheiro e nos Pokémon dele, ou curar a equipe. |
| `.adm memoria` | Mostra a RAM em uso. Perto de 80% do limite (`MEMORY_LIMIT_MB`), o bot avisa os donos por mensagem direta, no máximo 1 vez por hora. |
| `.evento` (`eventos`, `mysterygift`) | Cria, publica e encerra as distribuições do Mystery Gift (Wonder Card com prêmio ou Wonder News). |
| `.adm backup` | Faz um backup dos saves na hora e manda na DM de quem pediu. |
| `.adm canais` | Mostra o canal de jogo, o de aparições e o de avisos do servidor. |
| `.adm canais jogo #canal` | Onde nascem os tópicos de jogo. Ex.: `.adm canais jogo #jogar`. `off` desliga, `aqui` usa o canal atual. |
| `.adm canais aparicoes #canal [minutos]` | Onde aparecem os Pokémon selvagens do chat, com o intervalo mínimo entre um e outro. Ex.: `.adm canais aparicoes #selvagens 15`. |
| `.adm canais avisos #canal` | O "Acontecendo" do site em cartão agrupado a cada 5 minutos (captura rara ou shiny, insígnia, campeão), sem marcar ninguém; também a Hora do Rush e os vencedores da semana. Ex.: `.adm canais avisos #acontecendo`. |
| `.adm erros` | O canal onde foi usado passa a receber os avisos e erros do bot, juntos a cada 15 segundos (repetidos viram ×N). `.adm erros off` desliga. |
