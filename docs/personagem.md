# Personagem (site)

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

No [site](site.md), clicar no seu nome abre o menu da conta, com a moldura e a fonte do jogo: **Ver no mapa**, **Personagem** e **Sair**. A tela **Personagem** muda o visual do seu boneco, como no PokeMMO, e o visual aparece no bot e no site.

## A tela Personagem

- Troca as cores do Red ou da Leaf: boné ou chapéu, cabelo, jaqueta ou blusa, calça ou saia, pele, mochila ou bolsa e sapatos.
- Acrescenta o **Cabelo**, o **Chapéu** e a **Roupa** de personagens do FireRed que usam o mesmo boneco de 9 quadros, combináveis entre si como os cosméticos do PokeMMO.
- Cada peça tem paletas de 3 tons no estilo do GBA, pintadas pixel a pixel pelas máscaras de `data/look`, inclusive nos dois passos da caminhada de cada lado.
- Prévias: o personagem de corpo inteiro (a foto do cartão de treinador), o boneco do mapa virando para os 4 lados e a foto de costas da batalha.
- Botões **Sortear** e **Original**.

### Guarda-roupa

- Cada linha tem as setas para passar uma a uma e uma miniatura (o boneco com o cabelo, o chapéu ou a roupa escolhida).
- Clicar na miniatura ou no nome (ou apertar Espaço) abre o **guarda-roupa** daquela parte, com todas as opções lado a lado: o boneco do jogador já vestido com cada uma, ou os 3 tons de cada cor.
- O guarda-roupa é navegável pelas setas do teclado e fecha com **VOLTAR** ou Esc.
- A caixa de mensagem quebra as linhas pela largura da tela, sem passar da borda no celular.

### Provador

- Sem entrar com o Discord (ou antes de começar o jogo), a tela vira um provador: dá para montar o visual do Red ou da Leaf (o botão **LEAF**/**RED** troca) e ver as prévias, só não dá para salvar.

## Cabelo

- São 34 cabelos: Red, Leaf, Blue, Poké Dude, Lass, Beauty, Cooltrainer, Rocker, Giovanni, Lorelei, Prof. Oak, Bill...
- Vem só o cabelo, alinhado pelos olhos, e o rosto continua o do Red ou da Leaf.
- Quem usa chapéu no jogo ganha a versão sem chapéu.
- Na foto de frente, sem chapéu, o Red e a Leaf têm cabelo desenhado no tamanho da cabeça deles, com franja até os olhos (curto ou comprido, conforme o cabelo escolhido).

## Chapéu

- É uma camada separada por cima do cabelo: Original, Nenhum e os 16 dos personagens.
- Os 16: o boné do Red, o chapéu da Leaf, Youngster, Bug Catcher, Camper, Picnicker, Hiker, Sailor, Gentleman, Fisherman, Swimmer, Team Rocket ♂ e ♀, Chef, Capitão e Policial.
- O cabelo que passaria por cima do chapéu some.

## Cores e enfeites

- A cor do chapéu pinta só o tecido do chapéu, e a cor do cabelo, só o cabelo.
- Os enfeites ficam na cor do jogo: a faixa branca do Black Belt e da Channeler, a fita da Lass, o laço da Crush Girl, a tiara da Daisy, a frente branca do boné do Red, a fita do Gentleman, a faixa do chapéu de palha, o distintivo do Policial e o dourado do Capitão.
- Os enfeites ficam marcados com K em `estilos.txt` e na lista `HAT_MAIN` de `lookStyles.ts`.

## Roupa

- A roupa é recortada pixel a pixel do pescoço para baixo, e a cabeça do jogador fica por cima.
- Cada peça do personagem ganha a cor escolhida para ela com os tons do próprio desenho: jaqueta, calça, sapatos, pele, mochila, o cabelo comprido nas costas (que só aparece de costas) e a barba (que vira parte da jaqueta).
- O desenho da roupa vale só no boneco a pé; de Bicycle e surfando, a roupa entra nas cores dela.

## Boneco do mapa

### Emenda da cabeça com a roupa

- A emenda entre a cabeça e a roupa nova segue o contorno do boneco do personagem: o vão entre a cabeça e o ombro fecha com contorno, a mão levantada na caminhada não sobe até a cabeça e não sobra pixel solto.
- O cabelo e o chapéu novos trazem o contorno que o boneco do próprio personagem tem em volta deles.
- De Bicycle e surfando, o que a cabeça nova não cobre da cabeça de antes, ou o cabelo cortado na beira do quadro, também fecha com contorno.

### De Bicycle e surfando

- O bot acha onde está a cabeça em cada quadro (o mesmo desenho do boneco a pé, deslocado) e troca pela cabeça com o cabelo e o chapéu escolhidos.
- O cabelo comprido da Leaf nas costas continua, na cor do cabelo novo.
- Com um cabelo curto, como o do Hiker ou do Black Belt, ali vai a jaqueta, também a pé. De lado, a nuca e as costas seguem o tamanho do Red.
- A testa de cada cabelo começa onde começa o rosto do jogador.

## Fotos

As fotos do cartão e da batalha são outro desenho, então ganham as cores: o cabelo, o chapéu e a roupa escolhidos pintam o cabelo, o boné e a roupa da foto com os 3 tons de cada um. Vale a cor principal de cada peça do personagem, tirada dos 9 quadros dele; a cor escolhida à mão vale mais, e os enfeites não entram.

### Foto de frente

Na foto de frente (cartão de treinador, ranking e Hall of Fame), o chapéu e o cabelo também mudam de forma, em `src/modules/campaign/lookPhoto.ts`.

**Chapéu:**

- Vem da foto do próprio treinador no FireRed (Youngster, Bug Catcher, Camper, Picnicker, Hiker, Sailor, Swimmer, Fisherman, Team Rocket ♂ e ♀, o boné do Red e o chapéu da Leaf), encaixado pela aba no lugar do boné.
- O do Sailor, que está com a mão no chapéu, é completado pelo outro lado.
- O cabelo que passaria por cima do chapéu é cortado e ganha contorno.
- A aba que passa da cabeça e não tem cabelo embaixo fecha com o contorno do chapéu, e os vãos de um pixel abertos por cima, entre o cabelo e a aba, fecham com contorno.
- Os chapéus sem foto de frente no FireRed ganham a forma de um parecido nas cores do boneco do mapa deles:
  - o do Gentleman é o de palha em cáqui com a faixa vermelha;
  - o quepe do Capitão (branco) e o do Policial (azul-escuro) são o boné da Team Rocket com o emblema dourado;
  - o gorro do Chef é desenhado à mão.

**Cabelo:**

- O cabelo do Blue, do Rocker, do Black Belt (com a faixa branca, como no mapa), da Beauty e dos dois Cooltrainers vem da foto deles, encaixado pelos olhos, sempre fechado com contorno preto.
- O do Bill, o do Prof. Oak e o da Swimmer ♀ usam o espetado do Blue.
- A Daisy ganha a tiara verde, a Channeler a faixa branca na testa e a Crush Girl o coque com laço vermelho.
- Os outros cabelos usam um curto ou um comprido parecido, nas cores do personagem (o do Red e o da Leaf, nas cores da foto deles).
- Sem chapéu, o cabelo novo é a silhueta da cabeça: o que sobrou do chapéu ou do cabelo de antes fora dele sai. Sem chapéu, aparece o cabelo.
- Com um cabelo curto, a Leaf perde as mechas compridas do ombro e do lado do rosto (o cabelo da máscara de `leaf_front.txt` abaixo dos olhos), com contorno novo no braço e no pescoço.
- Com um chapéu diferente do original, o cabelo curto fica rente a ele: no máximo um pixel para fora dos lados do chapéu e nada abaixo dos olhos, fechado com contorno, sem mecha solta no ombro ou no rosto.
- O pixel do lado do rosto do Red continua escuro em qualquer cor de cabelo.
- Pedaços soltos e pixels presos por um lado só são limpos.

**Roupa:** com a roupa de outro personagem, as mangas da camiseta do Red vão na cor da roupa (de costas e também na foto de frente).

### Foto de costas da batalha

Na foto de costas da batalha o chapéu também muda de forma, quadro a quadro nos 5 quadros do arremesso (`src/modules/campaign/lookBack.ts`). O FireRed só tem de costas o Red e a Leaf, então:

- Os bonés (Youngster, Camper, Picnicker, Fisherman, Team Rocket, Capitão e Policial) usam o boné do Red.
- Os chapéus de aba (Leaf, Bug Catcher, Hiker e Gentleman) usam o chapéu da Leaf, encaixados pela nuca e pelo alto da cabeça.
- O Swimmer, o Sailor e o Chef viram uma touca com a copa do boné do Red sem a aba (mais alta no Sailor e no Chef).
- Cada um fica nas cores dele: a faixa do Bug Catcher fica oliva e a do Hiker, do tecido.
- Com a roupa do Swimmer ♂, o Red fica sem camisa de costas: o colete, as mangas e a gola viram pele, na cor de pele escolhida. Com uma cor de roupa escolhida, a camisa volta.
- A aba do Sailor é enrolada embaixo, o gorro do Chef tem pregas e a faixa mais estreita que a copa, e os quepes do Capitão e do Policial têm a copa chata e mais larga por cima de uma faixa escura.
- Sem chapéu, a copa do boné vira cabelo com o sombreado liso do cabelo do Poké Dude de costas: a faixa clara no alto, sem as costuras nem a abertura do boné, emendado no cabelo da nuca e sem passar da frente do rosto.
- O que ficava embaixo do chapéu de antes vira cabelo, o que passaria por cima do novo sai, e tudo ganha contorno preto. Onde a aba do chapéu de antes cobria o braço ou o rosto, entra contorno.
- O cabelo comprido de costas segue o cabelo escolhido:
  - a Leaf com um cabelo curto fica com a nuca curta e, no lugar do cabelo comprido, os ombros, a blusa e a alça da bolsa desenhados à mão quadro a quadro;
  - o Red com um cabelo comprido ganha o cabelo comprido da Leaf do mesmo quadro, encaixado pela orelha, por cima das costas e da mochila e atrás do rosto.

## Onde o visual aparece

- O visual vai para o bot como os pedidos da [viagem](viagem.md#como-o-site-fala-com-o-bot): `look` no save, um código de 10 caracteres em `src/modules/campaign/look.ts`. Os códigos de 6, 7 e 9 caracteres, de antes dos sapatos, dos estilos e do chapéu, continuam valendo.
- Aparece no mapa do `.jogar` (andando, de Bicycle e surfando), na loja, para os outros jogadores no mesmo mapa e no mapa do site.
- Aparece também nas fotos do jogador: de costas na batalha (com a animação de jogar a Poké Ball, contra selvagens, treinadores, Safari e multi), no cartão de treinador, no Hall of Fame e no pódio e na lista do ranking.
- As regras de cada foto ficam em `look.ts`, porque cada uma usa a paleta de um jeito.

## Arquivos

| Arquivo | O que guarda |
|:--|:--|
| `data/look/estilos.txt` | O que é chapéu, cabelo e cada peça da roupa em cada um dos 9 quadros de cada personagem: H e A na cabeça; T, B, F, S, G, X e J no corpo; K nos enfeites. Conferido à mão. |
| `data/look/*.txt` | As máscaras que pintam cada peça (boneco a pé, de Bicycle, surfando, fotos de frente e de costas). |
| `src/modules/campaign/look.ts` | O código do visual e as regras de cada foto. |
| `src/modules/campaign/lookStyles.ts` | As camadas de cabelo, chapéu e roupa (e a lista `HAT_MAIN`). |
| `src/modules/campaign/lookPhoto.ts` | A forma do chapéu e do cabelo na foto de frente. |
| `src/modules/campaign/lookBack.ts` | A forma do chapéu e do cabelo na foto de costas da batalha. |
