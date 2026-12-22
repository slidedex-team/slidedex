# A batalha do Emerald e a do FireRed

O motor é um só (`src/domain/battle`). Esta é a lista do que o Pokémon Emerald faz diferente do FireRed na batalha, tirada da comparação função por função do `pokeemerald` com o `pokefirered`. O número é a linha no `pokeemerald`. O que não está aqui é igual nos dois.

Situação: **feito** (no motor e com teste), **a fazer**, ou **fora** (só existe na Battle Frontier, no cabo ou na gravação de batalha, que ficam para depois).

## Golpes

| O que muda | FireRed | Emerald | Onde | Situação |
|---|---|---|---|---|
| Kinesis e Magic Coat | volta | não volta | battle_moves.h:1755 | a fazer |
| Precisão do Nature Power | 0 | 95 | battle_moves.h:3479 | a fazer |
| Snatch e Mirror Move | não copia | copia | battle_moves.h:3770 | a fazer |
| Hidden Power | cancelador antes de calcular tipo e poder | calcula e segue o golpe comum | battle_scripts_1.s:1740 | a fazer |
| Teeter Dance na dupla | tenta em quem já caiu | pula quem está sem HP | battle_scripts_1.s:2583 | a fazer |
| Roubar item de quem tem Sticky Hold (Thief, Covet) | falha calado | "Sticky Hold made it ineffective!" | battle_script_commands.c:2767, battle_scripts_1.s:4209 | a fazer |
| Teleport e Roar no selvagem | sempre "jogador fugiu" | depende do lado de quem usou (setoutcomeonteleport) | battle_scripts_1.s:1936, 3331 | a fazer |

## Turno, troca e desmaio

| O que muda | FireRed | Emerald | Onde | Situação |
|---|---|---|---|---|
| Truant ao entrar | contador zerado | entra já "vadiando" se a habilidade é Truant e não foi a troca marcada (truantSwitchInHack) | battle_script_commands.c:5260 | a fazer |
| Memória do último golpe recebido, na entrada | apaga a de todos os outros | só a dos adversários | battle_main.c:3240 | a fazer |
| Troca: histórico da IA | fica | apaga golpes e habilidade vistos de quem saiu | battle_main.c:3260 | a fazer |
| Fuga na ordem do turno | só o batalhador 0 | o 0 e o 2 | battle_main.c:4785 | a fazer |
| Último golpe usado nos resultados | sempre | só se quem usa tem HP | battle_util.c:140 | a fazer |
| Fantasma sem Silph Scope | existe | não existe | battle_util.c:2417 | a fazer |

## Fim da batalha

| O que muda | FireRed | Emerald | Onde | Situação |
|---|---|---|---|---|
| Pickup | uma tabela só, sem nível | 18 comuns e 11 raros, pela faixa de nível | battle_script_commands.c:784, 9654 | a fazer |
| Dinheiro de dois treinadores | não existe | soma dos dois, cada um sem o dobro da dupla | battle_script_commands.c:5624, 5635 | a fazer |
| Dinheiro perdido na derrota | getmoneyreward tira pela tabela de insígnias | o script não tira nada; o whiteout tira metade | battle_scripts_1.s:2946 | a fazer |
| Texto da derrota | três finais, contra treinador ou selvagem | "não tem mais Pokémon" e "desmaiou", sempre os mesmos | battle_scripts_1.s:2951 | a fazer |
| Música de vitória | Líder e Campeão com a do Ginásio | Elite e Campeão com a da Liga, Aqua e Magma com a deles, Líder com a do Ginásio | battle_main.c:4988 | a fazer |

## Safari

| O que muda | FireRed | Emerald | Onde | Situação |
|---|---|---|---|---|
| Fuga inicial | safariZoneFleeRate * 100 / 1275, mínimo 2 | 3 | battle_main.c:3116 | a fazer |
| Ações | Bola, Isca, Pedra | Bola, Pokéblock, Chegar perto | battle_util.c:561, 590 | a fazer |
| Chegar perto | não existe | captura +4, +3, +2, +1 e fuga +4, até 20 | battle_util.c:75 | a fazer |
| Pokéblock | não existe | baixa a fuga por tabela (gosta, adora, ignora) e pelas vezes jogadas | battle_util.c:52 | a fazer |

## Inteligência dos adversários

Os scripts e as flags do Emerald já são um dialeto à parte (`ai/constants.ts`). A conferir linha a linha com `battle_ai_scripts.s`.

## Só na Frontier, no cabo ou na gravação (fora)

Palace (natureza escolhe o golpe), Arena (três turnos e árbitro; Roar e Baton Pass falham), Dome, Pike, Pyramid (fuga e Pickup próprios), Trainer Hill, link em dupla de equipes e batalha gravada.

## Só nome trocado

`terrain`/`environment`, `BUFFER_A`/`B_COMM`, `types[0]`/`type1`, `Paralysed`/`Paralyzed`, `if_would_go_first`/`if_user_goes`, e as `HandleAction_*`, que mudaram de arquivo. O `setalreadystatusedmoveattempt` só marca o golpe repetido para a Arena.
