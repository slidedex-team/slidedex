# Personagem (site)

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

Quem joga com a **Leaf** monta a própria **treinadora**: a **foto** de frente de 64x64 do FireRed (a do cartão de treinador e do início das batalhas) e o **boneco do mapa**, com as mesmas peças e cores, em todas as direções e quadros (andando, correndo, de Bicycle e surfando). A tela fica no [site](site.md), em **Personagem** (no menu da conta e no botão **Mudar visual** do perfil). Só a foto de costas da batalha continua a da Leaf do jogo. Quem joga com o **Red** escolhe as [cores dele](#as-cores-do-red) na mesma tela (roupas e cabelos novos para o Red dependem de desenho novo).

## As cores do Red

O Red ainda não tem folha de peças: a tela Personagem mostra só a janela **Cores**, com **Pele**, **Olhos**, **Cabelo**, **Boné**, **Jaqueta**, **Calça** e **Sapato** (a primeira cor de cada fileira é a do jogo). As cores valem nos mesmos lugares que o visual da Leaf: a foto de frente (cartão, batalhas, Hall of Fame, ranking, Pokédex e site) e o boneco do mapa a pé, de Bicycle e surfando, no bot e no site.

- Os desenhos do jogo (`trainers/front/red.png` e `overworld/objects/red_normal|bike|surf.png`) são repintados parte por parte em `src/modules/look/red.ts`. O vermelho do boné e o da jaqueta são a mesma cor na paleta, então cada pixel ganha a parte pela cor e pelo lugar: o boné em cima, a jaqueta no meio, a calça nas pernas, o sapato embaixo.
- Ficam como no jogo: a Poké Ball da mão, o branco do boné, a mochila (com a listra vermelha), o contorno e a Bicycle.
- Cada pixel muda do mesmo jeito que a cor do Red mudou para a escolhida (`color.ts`); em cores quase sem saturação (preto, branco, cinza), o brilho do vermelho também perde a cor, senão o boné preto sai azulado.
- No boneco do mapa, os olhos são o contorno e o sapato tem o azul-escuro da calça: as cores dos olhos e do sapato só mudam a foto.
- Com as cores do jogo, a foto e as três tiras do mapa saem idênticas às do jogo, pixel por pixel (`src/modules/look/red.test.ts`).
- São 8 tons de pele, 8 de olhos, 20 de cabelo, 22 de boné e de jaqueta, 20 de calça e 9 de sapato.

## A tela Personagem

- À esquerda, a prévia da foto em tamanho grande (o mesmo PNG que o bot usa), o boneco do mapa andando nas quatro direções (de frente, de costas, para a esquerda e para a direita), o resumo do que está vestido, **Salvar** e **Voltar ao padrão**.
- **Vestimenta**: as abas **Roupa**, **Cabelo**, **Chapéu** e **Sapatos**, cada opção com a miniatura da Leaf já vestida com ela (os sapatos mostram só as pernas).
- **Cores**: uma fileira de bolinhas para **Pele**, **Olhos**, **Cabelo**, **Camisa**, **Calça** e **Sapato**.
- Escolher uma roupa ou um cabelo põe as cores daquela peça na folha; depois dá para trocar cada cor à vontade.
- **Salvar** manda o visual para o bot (como os pedidos da [viagem](viagem.md#como-o-site-fala-com-o-bot)) e a resposta aparece na tela: "Visual salvo: a sua foto de treinadora já aparece assim no cartão, nas batalhas e no site."
- **Voltar ao padrão** volta para a Leaf do jogo.
- Sem entrar com o Discord, ou antes de começar o jogo, a tela é um provador: dá para montar e ver, só não dá para salvar.

## As peças

A foto sai da folha `data/look/leaf-folha.png`, desenhada pelo dono do projeto em cima da foto da Leaf do FireRed. Cada linha da folha é uma parte, e cada opção é a Leaf inteira vestida com aquela peça:

| Parte | Opções |
|:--|:--|
| Roupa (17) | Nenhuma, Leaf, Moça, Aventureiro, Vestido, Casual, Elegante, Esportivo, Banho, Empregada, Artista, Descolado, Misty, Erika, Sabrina, Lorelei, Agatha |
| Cabelo (15) | Careca, Leaf, Moça, Aventureiro, Jovem, Descolado, Elegante, Curtinho, Psíquico, Artista, Misty, Erika, Sabrina, Lorelei, Agatha |
| Chapéu (7) | Nenhum, Leaf, Aventureiro, Jovem, Maníaco, Elegante, Red |
| Sapatos (4) | Descalça, Leaf, Tênis, Sapato |

O padrão é sempre a opção **Leaf** de cada parte, com as cores da Leaf: a foto e o boneco ficam iguais aos do jogo.

### Como a folha da foto é recortada

- Cada célula tem 64x64, o mesmo quadro da foto do jogo (sem realinhar nada).
- As linhas começam em y = 4, 80, 155 e 230. A coluna 0 é o **OG** (a foto original, só para conferência: o rótulo "OG" nas linhas 4 a 7 da célula é ignorado) e a opção n começa em x = 62 + 45 · (n − 1).
- O fundo `#e7ffdf` vira transparente.
- A primeira opção de cada linha é a mesma base: a Leaf careca, de roupa de baixo branca, descalça e com a Poké Ball.
- O teste `src/modules/look/look.test.ts` confere pixel a pixel que a montagem de cada opção sozinha dá exatamente a célula da folha, com os ajustes abaixo aplicados por escrito no teste (47 de 47: os 4 OG e as 43 peças).

### Ajustes da foto pedidos depois da folha

Pedidos depois de a folha ficar pronta, ficam no código (`render.ts`) e não na folha, para o teste mostrar exatamente o que mudou:

1. **Chapéu Aventureiro** 1 px para cima (`ADJUSTS`).
2. **Chapéu Maníaco** 1 px para a direita.
3. **Chapéu Jovem** esticado 2 px para a direita a partir da coluna 33.
4. **Sapato por cima do vestido da Sabrina** (`SHOES_OVER`); nas outras roupas a roupa continua por cima do sapato (o vestido da Lorelei, por exemplo).
5. **Cor do sapato:** a cor da Leaf agora é o **Vermelho** do sapato dela (antes a cor pintava a meia azul, que agora fica sempre azul); o Tênis é Branco, o Sapato é Preto e, nele, a cor escolhida pinta o miolo e o contorno preto fica. O antigo "Vermelho" virou **Azul** (um visual salvo com `vermelho` vale como o Vermelho da Leaf).
6. **Cabelo claro:** com uma cor de cabelo clara (luz a partir de 0,5) que não é a da própria peça, o preto em volta e dentro do cabelo vira um tom escuro da cor (a mesma matiz e saturação, luz 0,2), como os cabelos claros do jogo. Com cabelo escuro o preto fica.

## O boneco do mapa

O boneco do mapa usa as mesmas peças, cores e regras da foto, em todos os quadros do jogo: andar (parado e os dois passos em cada direção), correr, Bicycle e surf. A direita é a esquerda espelhada, como no jogo.

### As folhas

- `data/look/leaf-mapa-frente.png` é a folha do amigo do dono do projeto: só de frente e parado, na mesma ordem da folha da foto. O og fica em x = 7, a opção n em x = 30 + 16 · (n − 1) e a linha r em y = −6 + 32 · r (o quadro de 16x32 do jogo).
- `data/look/leaf-mapa.png` tem todos os quadros: uma coluna de 32x32 por quadro (andar 0 a 8, correr 0 a 8, Bicycle 0 a 8 e surf 0 a 2; os de 16 px ficam no meio, a partir de x = 8) e uma linha por peça (a Leaf do jogo, a base e as peças, menos a primeira de cada parte). A coluna do andar parado de frente é a folha do amigo. Dá para corrigir qualquer quadro direto no PNG.
- O teste `src/modules/look/overworld.test.ts` confere que cada boneco da folha do amigo sai idêntico, pixel por pixel (47 de 47), e que com o visual padrão as tiras saem iguais às do jogo em todos os quadros (a mesma cor de 15 bits; só os 6 pixels que o amigo mexeu na Leaf parada mudam).

### Como os outros quadros foram feitos

- **A base** (careca, de roupa de baixo e descalça) foi desenhada à mão em cada quadro, com a cabeça do Old Man e o corpo da Swimmer como na folha do amigo, e com cada pixel marcado pelo papel dele (braço, perna, pé, cintura).
- **Roupas e sapatos**: a cor que cada papel do corpo ganha no quadro de frente (a manga, a perna, o pé) vale para os outros quadros. A roupa e o sapato da Leaf vêm dos quadros do jogo.
- **Cabelos e chapéus**: de costas e de lado vêm do boneco do jogo de quem tem o mesmo cabelo ou chapéu (Lass, Picnicker, Youngster, Bug Catcher, Beauty, os líderes, a Elite e o Red), postos no lugar da cabeça da Leaf em cada quadro. O cabelo e o chapéu da Leaf vêm dos quadros dela sem chapéu.
- **Os quadros sem chapéu da Leaf** que o amigo mandou ("Hatless Leaf") são os gráficos do jogo, pelo número: **7** a Leaf a pé (20 quadros: andar 0 a 8, correr 9 a 17 e dois passos repetidos), **8** de Bicycle (9), **9** surfando (3), **12** usando o VS Seeker a pé (9) e **13** usando o VS Seeker de Bicycle (6); **backsprites** são as costas da batalha sem chapéu. Os de VS Seeker e as costas ficaram de fora (o bot não desenha esses momentos, e as costas continuam as do jogo).
- **Correr**: por enquanto, quem muda alguma peça corre com os passos da caminhada; a Leaf padrão corre com os quadros do jogo. Nada no bot nem no site desenha a corrida hoje.

### Camadas e cores no mapa

- Cada peça é a diferença entre o quadro dela e o da base, como na foto. De frente o cabelo comprido fica atrás da roupa; de costas e de lado ele cai por cima dela. O chapéu fica por cima de tudo, e o sapato da Sabrina por cima do vestido.
- A cor principal de cada parte da peça no mapa vira a cor escolhida e as outras acompanham (`color.ts`); com a cor da própria peça, nada muda. A roupa da Leaf usa as partes da foto: a blusa e a bolsa são camisa, a saia é calça.
- O preto em volta do cabelo vira o tom escuro da cor com cabelo claro, como na foto. Enfeites de cor bem diferente do cabelo (a faixa da Erika, a da Agatha) ficam como estão.
- Os olhos no mapa são pretos: a cor dos olhos só muda a foto.

## Camadas da foto

Cada peça é a diferença entre a célula dela e a base. A foto é montada em `src/modules/look/render.ts`, nesta ordem:

1. A base.
2. O que cada peça descobre ou pinta de pele (roupa, chapéu, sapatos e cabelo).
3. O cabelo, os sapatos, a roupa e o chapéu, um por cima do outro: o cabelo comprido fica atrás da roupa e o chapéu fica por cima do cabelo (na Sabrina, o sapato vai por cima da roupa).
4. Os acertos da Leaf do jogo (os poucos pixels em que a foto original não é a soma das peças), que entram só quando as peças são as da Leaf.

## Cores

- Cada pixel de uma peça pertence a uma cor: pele, olhos, cabelo, camisa, calça, sapato ou nenhuma. O contorno preto nunca muda (menos o do cabelo claro, acima).
- A roupa se divide em **camisa** e **calça** (ou saia), cada uma com a própria cor, mesmo sendo uma opção só.
- A sombra do cabelo no rosto e o sombreado de pele das roupas seguem a cor da pele escolhida.
- Os chapéus têm as cores fixas do desenho; só a pele que aparece neles muda.
- Cada peça tem uma cor principal (a mais usada). A cor escolhida troca a principal, e as outras cores da peça (sombras, brilhos e detalhes) acompanham com a mesma relação de matiz, saturação e brilho que tinham com ela (`src/modules/look/color.ts`). Com a cor da própria peça, nada muda.
- São 8 tons de pele, 8 de olhos, 20 de cabelo, 22 de camisa, 20 de calça e 9 de sapato.

## Onde aparece

- **A foto, no bot:** no cartão de treinador (`.perfil`, o Ver cartão do Cable Club e da Union Room), na foto de frente das batalhas entre jogadores e das multi, no Hall of Fame, no pódio do ranking e na comparação de tamanho da Pokédex.
- **A foto, no site:** no perfil, no pódio do ranking, no Início (Seu jogo) e no cartão do jogador no mapa.
- **O boneco do mapa, no bot:** no `.jogar` (a pé, de Bicycle e surfando, o seu e o dos outros jogadores no mesmo mapa), no pedaço do mapa da loja, nas telas do PC, nas cenas do "Da última vez…" e na cabeça das listas do ranking.
- **O boneco do mapa, no site:** no mapa ao vivo (o seu e o dos outros, parado, andando, de Bicycle e surfando), no boneco da viagem, no mapa do `.viagem`, na tela Personagem e na cabeça das listas de pessoas (Início, ranking, quem está online).

## Onde fica salvo

- No save, `look` guarda `{ v: 2, roupa, cabelo, chapeu, sapato, cores: { pele, olhos, cabelo, camisa, calca, sapato } }` na Leaf e `{ v: 3, cores: { pele, olhos, cabelo, bone, jaqueta, calca, sapato } }` no Red. Um visual inválido, do formato antigo ou do outro personagem vale como o padrão.
- O visual viaja como um código curto: 10 caracteres na Leaf (4 peças e 6 cores) e `r` mais 7 caracteres no Red (as 7 cores). O site e o bot conferem o código antes de salvar, e cada personagem só aceita o código dele.
- As cores do Red seguem o mesmo caminho, com `red` no lugar: `/img/foto/red-frente-<código>.png`, `/img/personagem/red-<código>-<lado>….png` e, no bot, `red.png@<código>` e `OBJ_EVENT_GFX_RED_NORMAL@<código>`.
- As imagens do site levam o código no nome, então mudam junto com o visual: `/img/foto/leaf-frente-<código>.png` e `/img/personagem/leaf-<código>-<lado>[-bike|-surf][-andando].png`, com `?v=` da versão do desenho (o hash das folhas e do código que as monta). Sem visual, o boneco continua em `/img/personagem/green-<lado>….png`. Os jogadores na API vêm com `visual` (o código) quando a Leaf não está no padrão.
- No bot, o arquivo do boneco com o visual é `green_normal.png@<código>` (e `OBJ_EVENT_GFX_GREEN_NORMAL@<código>` no lugar do gráfico), montado e guardado na memória como os outros.

## Arquivos

| Arquivo | O que guarda |
|:--|:--|
| `data/look/leaf-folha.png` | A folha da foto com o OG e todas as peças. |
| `data/look/leaf-mapa-frente.png` | A folha do boneco do mapa de frente (a do amigo). |
| `data/look/leaf-mapa.png` | Todos os quadros do boneco do mapa, peça por peça. |
| `src/modules/look/catalog.ts` | As opções, as cores, o padrão e o código curto. |
| `src/modules/look/render.ts` | O recorte da folha, as camadas, os ajustes e a foto montada. |
| `src/modules/look/overworld.ts` | O boneco do mapa: o recorte, as camadas, as cores e as tiras no formato do jogo. |
| `src/modules/look/red.ts` | As cores do Red: a parte de cada pixel e os desenhos do jogo repintados. |
| `src/modules/look/red.test.ts` | O código do Red e o teste de que as cores do jogo dão os desenhos do jogo. |
| `src/modules/look/color.ts` | A relação entre a cor principal e as outras cores de cada peça. |
| `src/modules/look/look.test.ts` | O teste pixel a pixel da foto contra a folha. |
| `src/modules/look/overworld.test.ts` | O teste pixel a pixel do boneco do mapa contra a folha do amigo e contra o jogo. |
| `tools/look/conferencia.ts` | Gera as folhas de conferência (a folha ao lado da montagem, as peças do mapa nas quatro direções e combinações). |
| `src/site/client/pages/personagem.ts` | A tela Personagem do site. |
