# Batalhas

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

## Motor da Gen 3

- Batalhas por turnos com o motor da Gen 3: ordem de turno, dano, críticos, status, clima, habilidades, itens segurados, golpes de vários turnos, EXP, EVs, evolução e golpes novos.
- Selvagens, treinadores, batalhas duplas e a Batalha Multi 2v2 entre jogadores (veja [Jogadores juntos](jogadores.md#colosseum)).
- A batalha fica salva no banco e sobrevive a reinícios.
- A tela é desenhada a cada passo, com as animações dos golpes extraídas dos decomps.
- `.batalha` mostra de novo a batalha em andamento.

As fórmulas e as funções de origem estão em [Fidelidade aos jogos](fidelidade.md#batalha).

## Captura

- A fórmula da Gen 3, os balanços da Poké Ball e as bolas especiais.
- A espécie fica vista ao aparecer na batalha e capturada ao entrar no time.

## O RNG do FireRed

- Cada jogador tem o seu `gRngValue`, o LCG de 32 bits do jogo: `seed * 0x41C64E6D + 0x6073`, com `Random()` devolvendo os 16 bits de cima.
- Ele nasce de uma seed de 16 bits e anda um passo por quadro de tempo real (59,73 por segundo, como o `Random()` do VBlank).
- Dele saem os encontros, a natureza e o PID pelo método 1, os IVs, o shiny pelo ID/SID, o item selvagem, os ovos, os caça-níqueis e a batalha inteira, que devolve o estado no fim.

## Estilo de batalha

Na janela OPTION do jogo (nas [Opções](telas.md#opções) do `.jogar`):

- **TROCAR (Shift)**, o padrão: pergunta se o jogador quer trocar de Pokémon quando o treinador vai mandar o próximo.
- **FIXO (Set)**: não pergunta.
- Nas batalhas duplas nunca há a pergunta, como no jogo.
- Vale nas batalhas contra treinadores, na Trainer Tower e no e-Reader, e fica salvo no jogo.

## Registro da batalha

- Todo nome de Pokémon em negrito vem com o emoji dele, inclusive nas evoluções (o antes e o depois).
- Os itens (Potion, Poké Ball, o item segurado) também saem com o ícone e em negrito.
- O treinador adversário aparece com o próprio sprite do mapa como emoji, e as insígnias e itens nas falas dos treinadores levam o ícone.
- O registro não repete o que já foi mostrado: depois do **Continuar** da abertura, da troca obrigatória ou do golpe novo, aparece só o que aconteceu naquela hora.
- Os dois Pokémon que o mesmo treinador manda juntos na dupla saem numa frase só ("enviou **Clefairy** e **Jigglypuff**!", "Gêmeas Eli & Anne querem batalhar!").
- Na batalha, a equipe e a mochila são selects: escolher só mostra, e a ação fica num botão (veja [Telas e menus](telas.md)).

As diferenças entre FireRed e Emerald (dinheiro ao desmaiar, Amulet Coin, Pickup) estão em [Fidelidade aos jogos](fidelidade.md).
