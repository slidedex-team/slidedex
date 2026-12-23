# A batalha do Emerald e a do FireRed

O motor é um só (`src/domain/battle`). Esta é a lista do que o Pokémon Emerald faz diferente do FireRed na batalha, tirada da comparação função por função do `pokeemerald` com o `pokefirered`. O número é a linha no `pokeemerald`. O que não está aqui é igual nos dois.

Situação: **feito** (no motor e com teste), **sem efeito** (a diferença existe no código, mas não aparece no jogo) ou **fora** (só existe na Battle Frontier, no cabo ou na gravação de batalha, que ficam para depois).

## Golpes

| O que muda | FireRed | Emerald | Onde | Situação |
|---|---|---|---|---|
| Kinesis e Magic Coat | volta | não volta | battle_moves.h:1755 | feito |
| Precisão do Nature Power | 0 | 95 | battle_moves.h:3479 | feito |
| Snatch e Mirror Move | não copia | copia | battle_moves.h:3770 | feito |
| Hidden Power | cancelador antes de calcular tipo e poder | calcula e segue o golpe comum | battle_scripts_1.s:1740 | sem efeito (a ordem não muda nada para quem joga) |
| Teeter Dance na dupla | tenta em quem já caiu | pula quem está sem HP | battle_scripts_1.s:2583 | feito |
| Roubar item de quem tem Sticky Hold (Thief, Covet) | falha calado | "Sticky Hold made it ineffective!" | battle_script_commands.c:2767, battle_scripts_1.s:4209 | feito |
| Teleport e Roar no selvagem | sempre "jogador fugiu" | depende do lado de quem usou (setoutcomeonteleport) | battle_scripts_1.s:1936, 3331 | feito |

## Turno, troca e desmaio

| O que muda | FireRed | Emerald | Onde | Situação |
|---|---|---|---|---|
| Truant ao entrar | entra já "vadiando" | igual, menos na Arena (truantSwitchInHack) | battle_script_commands.c:5260 | fora (só na Arena) |
| Memória do último golpe recebido, na entrada | apaga a de todos os outros | só a dos adversários | battle_main.c:3240 | feito |
| Troca: histórico da IA | fica | apaga golpes e habilidade vistos de quem saiu | battle_main.c:3260 | feito |
| Fuga na ordem do turno | só o batalhador 0 | o 0 e o 2 | battle_main.c:4785 | sem efeito (não há dupla em que dê para fugir) |
| Último golpe usado nos resultados | sempre | só se quem usa tem HP | battle_util.c:140 | fora (só a TV usa, gBattleResults) |
| Fantasma sem Silph Scope | existe | não existe | battle_util.c:2417 | feito (o Fantasma depende do mapa da Pokémon Tower) |

## Fim da batalha

| O que muda | FireRed | Emerald | Onde | Situação |
|---|---|---|---|---|
| Pickup | uma tabela só, sem nível | 18 comuns e 11 raros, pela faixa de nível | battle_script_commands.c:784, 9654 | feito |
| Dinheiro de dois treinadores | não existe | soma dos dois, cada um sem o dobro da dupla | battle_script_commands.c:5624, 5635 | feito |
| Dinheiro perdido na derrota | getmoneyreward tira pela tabela de insígnias | o script não tira nada; o whiteout tira metade | battle_scripts_1.s:2946 | feito |
| Texto da derrota | três finais, contra treinador ou selvagem | "não tem mais Pokémon" e "desmaiou", sempre os mesmos | battle_scripts_1.s:2951 | feito |
| Música de vitória | Líder e Campeão com a do Ginásio | Elite e Campeão com a da Liga, Aqua e Magma com a deles, Líder com a do Ginásio | battle_main.c:4988 | fora (o bot não toca música) |

## Como a batalha começa

| O que muda | FireRed | Emerald | Onde | Situação |
|---|---|---|---|---|
| Dois treinadores veem o jogador | vem só o primeiro | com dois Pokémon de pé vêm os dois, numa dupla | trainer_see.c:207 | feito |
| Depois de vencer os dois | não existe | o script do primeiro; sem ele, o do segundo | battle_setup.c:1412 | feito |
| Treinador enterrado na cinza | não existe | vê para os quatro lados | trainer_see.c:315 | feito |
| Parceiro | não existe | o Steven, contra o Maxie e a Tabitha | battle_tower.c:2122 | feito |
| Primeira batalha | contra o rival | o Zigzagoon atrás do Birch: sem crítico, sem fuga e sem apagar | battle_setup.c:933 | feito |
| Demonstração de captura | o velhinho, contra um Weedle | o Wally, com um Zigzagoon, contra um Ralts | battle_controller_wally.c:188 | feito |
| Entrada do Pokémon | só cresce ao sair da bola | cada espécie tem a sua: a de frente troca de quadro e se mexe, a de costas varia com a natureza | pokemon.c:6803, pokemon_animation.c | feito |
| Healthbox na troca do oponente | espera as estrelas do shiny | espera também a animação de entrada | battle_controller_opponent.c | feito |
| Terreno | a água rasa conta como areia | mato alto, areia funda, Rota 113, tempestade de areia e pontes | battle_setup.c:640 | feito |
| Fundo próprio | Ginásio, Elite, cavernas de Kanto | Ginásio, Aqua, Elite, Wallace, Groudon, Kyogre e Rayquaza | battle_bg.c:760 | feito |
| Clima do mapa | nenhum mapa tem | chuva, tempestade de areia e seca entram na batalha e não passam | battle_util.c:2476 | feito |

## Safari

| O que muda | FireRed | Emerald | Onde | Situação |
|---|---|---|---|---|
| Fuga inicial | safariZoneFleeRate * 100 / 1275, mínimo 2 | 3 | battle_main.c:3116 | feito |
| Ações | Bola, Isca, Pedra | Bola, Pokéblock, Chegar perto | battle_util.c:561, 590 | feito |
| Chegar perto | não existe | captura +4, +3, +2, +1 e fuga +4, até 20 | battle_util.c:75 | feito |
| Pokéblock | não existe | baixa a fuga por tabela (gosta, adora, ignora) e pelas vezes jogadas | battle_util.c:52 | feito |

## Inteligência dos adversários

Os scripts não são copiados à mão: `tools/scraper/battle/scrapeBattleAi.ts` monta o `battle_ai_scripts.s` de cada jogo, e o motor (`src/domain/battle/ai`) roda os bytes do jogo do save. O que muda nos comandos e em volta deles, feito:

- a dupla liga sempre o AI_SCRIPT_DOUBLE_BATTLE, e cada batalhador pontua os quatro alvos;
- a memória de golpes, habilidade e item é por batalhador, e a de golpes e habilidade some quando ele sai ou desmaia;
- o Pokémon escolhido para entrar é guardado por batalhador;
- só o Emerald marca no lado o Future Sight e o Doom Desire, então só nele a IA deixa de repetir o golpe (battle_script_commands.c:8937);
- quem foge no mapa e o Zigzagoon do Birch rodam AI_Roaming e AI_FirstBattle.

## Só na Frontier, no cabo ou na gravação (fora)

Palace (natureza escolhe o golpe), Arena (três turnos e árbitro; Roar e Baton Pass falham), Dome, Pike, Pyramid (fuga e Pickup próprios), Trainer Hill, link em dupla de equipes e batalha gravada.

## Só nome trocado

`terrain`/`environment`, `BUFFER_A`/`B_COMM`, `types[0]`/`type1`, `Paralysed`/`Paralyzed`, `if_would_go_first`/`if_user_goes`, e as `HandleAction_*`, que mudaram de arquivo. O `setalreadystatusedmoveattempt` só marca o golpe repetido para a Arena.
