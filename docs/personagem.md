# Personagem (site)

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

Quem joga com a **Leaf** monta a própria **treinadora**: a **foto** de frente de 64x64 do FireRed (a do Cartão de Treinador e do início das batalhas) e o **boneco do mapa**, com as mesmas peças e cores, em todas as direções e quadros (andando, correndo, de Bicycle e surfando). A tela fica no [site](site.md), em **Personagem** (no menu da conta e no botão **Mudar visual** do perfil). Só a foto de costas da batalha continua a da Leaf do jogo. Quem joga com o **Red** monta o [visual dele](#o-visual-do-red) na mesma tela.

## O visual do Red

Quem joga com o **Red** também monta o próprio visual na tela Personagem, com as abas **Roupa**, **Cabelo**, **Chapéu** e **Sapatos** e as mesmas cores da Leaf. A foto sai da folha `data/look/red-folha.png`, desenhada por um amigo do dono do projeto (ainda em andamento), com o mesmo motor da foto da Leaf (`render.ts`, `photoModel`):

| Parte | Opções |
|:--|:--|
| Roupa (13) | Nenhuma, Red, Jovem, Descolado, Lutador, Mágico, Cientista, Casual, Equipe Rocket, Banho, Brock, Giovanni, Rival |
| Cabelo (7) | Careca, Red, Lutador, Descolado, Maluco, Raspado, Jacinto |
| Chapéu (7) | os chapéus da Leaf: Nenhum, Leaf, Aventureiro, Jovem, Maníaco, Elegante, Red |
| Sapatos (2) | Descalço, Red |

- Na folha do Red, a linha das roupas começa em y = 14 e a dos cabelos em y = 99. A base (careca, de cueca e descalço) fica em x = 63, e cada opção 46 px depois; da 3ª roupa em diante a folha anda 1 px a mais (`RED_SHEET` em `red.ts`). O "og" da folha é a foto do jogo.
- Os chapéus são os da folha da Leaf, postos na cabeça do Red 1 px mais alto, com os mesmos ajustes da Leaf. O sapato do Red sai da foto do jogo (das linhas 58 em diante, abaixo da barra da calça), 1 px mais alto, nos pés da base.
- Cada roupa diz o que é camisa e o que é calça (as cores só de cima, só de baixo e a linha da cintura) e o que é enfeite e nunca muda de cor, igual na foto e no mapa: a mochila, a camiseta e o azul-marinho da jaqueta da roupa do Red (embaixo o mesmo azul é a sombra do jeans), o letreiro branco do Jovem, as listras do Descolado, a faixa preta do Lutador, a camisa branca, a gravata e a capa do Mágico, a blusa rosa debaixo do jaleco do Cientista, o "R", o cinto e as luvas da Equipe Rocket, a parte laranja do colete do Brock, a gola e o lenço do Giovanni e o bolso e as munhequeiras do Rival. Nos cabelos, a faixa vermelha do Lutador e a roxa do Maluco (o cabelo dele no mapa não tem faixa). No sapato, que é azul-marinho, o detalhe vermelho e a ponta branca.
- As cores do Red trocam com a mesma conta da Leaf (`relate`, em `color.ts`, em OKLCH): a principal da peça vira exatamente a cor escolhida, e as sombras e os brilhos são ela mais escura ou mais clara. A principal é a cor que mais se vê na peça, não o contorno. No jaleco do Cientista e na camiseta do Casual, que são brancos, quem vira a escolhida é o tom do corpo da peça (`corpo`, como na Leaf), e a peça troca de cor inteira.
- As mechas claras na diagonal do cabelo Red têm cor de pele na folha, mas são o brilho do cabelo: acompanham a cor dele e não mudam com a pele. Da linha 15 do quadro para baixo a mesma cor é a testa (`trechos`, em `red.ts`).
- No mapa, cada roupa é o corpo do boneco do jogo que se veste assim, com as cores da foto: Jovem (Youngster), Descolado (Cooltrainer), Lutador (Black Belt), Mágico e Cientista (Scientist), Equipe Rocket (Rocket), Giovanni (ele mesmo) e Casual, Brock e Rival (Bill). **Só a roupa do Red tem mochila**, como na foto, e só o Mágico tem capa. Na Bicycle e no surf, que esses bonecos não têm, a roupa é pintada em cima do corpo da base. As cores da camisa e da calça de cada uma estão em `CLOTHES`, em `red.ts`; as que não estão lá são os enfeites. A Bicycle nunca muda de cor com a roupa. De Bicycle e no surf de lado, o pé tem a cor do sapato.
- O teste `src/modules/look/red.colors.test.ts` confere toda peça com toda cor da paleta, na foto e em todos os quadros do mapa: a escolhida aparece exata e é a mais comum da parte (a exceção é o cabelo Maluco no mapa, em que o contorno e a nuca têm mais pixels), nada foge da matiz dela, enfeite e pele não mudam e nenhum pixel fica com a cor velha.
- Furos de 1 pixel da folha (um pixel vazio cercado pela peça, como no cabelo Red junto do olho) ficam com o pixel da base ou com o contorno.
- As listas de cores são as da Leaf, com a cor do Red na frente (o padrão) e, no fim, a cor principal de cada peça do Red, para toda peça sair igual à folha. No sapato, a primeira é o **Azul-marinho** do sapato do jogo, e o **Vermelho** vem no fim.
- Com o visual do jogo, a foto é a do jogo, pixel por pixel. Mudou qualquer coisa, a foto é montada da folha (o corpo da base do amigo não é o mesmo da foto do jogo).
- O boneco do mapa sai da folha `data/look/red-mapa.png` (o mesmo formato da `leaf-mapa.png`: uma linha por peça, todos os quadros andando, correndo, de Bicycle e surfando), montada pelo mesmo motor do mapa da Leaf (`overworld.ts`, `mapModel`). É um primeiro desenho gerado pelo `tools/look/red-mapa.ts`: a base é a da Leaf com corpo de menino (cueca no lugar do maiô), a roupa Red é o corpo do Red do jogo, as outras roupas vêm de `tools/look/roupas-mapa.ts` (rode depois dele), os cabelos vêm de bonecos do jogo (Blue, Black Belt, Cooltrainer, Rocker e Bill) e os chapéus são os da Leaf. O amigo vai melhorar a folha à mão; depois disso, não rode o gerador de novo (ele reescreve o arquivo).
- Com o visual do jogo, o boneco do mapa é o do jogo, sem mudar nada; na Bicycle os pés ficam nos pedais, então o sapato não aparece.
- O teste `src/modules/look/red.test.ts` confere que cada roupa e cada cabelo sozinhos saem idênticos à folha, pixel por pixel (com os furos tapados), e que o visual do jogo dá a foto e o boneco do jogo.
- **O Red de costas na batalha** (os 5 quadros do arremesso da Poké Ball) veste a roupa, o cabelo e o chapéu escolhidos, nas duas regiões. A folha é `data/look/red-costas.png`: um quadro de 64x64 por coluna e uma peça por linha (a base e, na ordem do catálogo, roupas, cabelos e chapéus). Dá para corrigir direto no PNG. O sapato não aparece de costas. Com o visual do jogo, o desenho é o do jogo, pixel por pixel (`src/modules/look/redBack.ts` e `redBack.test.ts`). A Leaf de costas continua a do jogo.
- Debaixo de um chapéu, o cabelo curto do boneco do mapa usa um desenho próprio na nuca e atrás da orelha (`TUCKED`, em `overworld.ts`).
- Um visual salvo no formato de antes (`v: 3`, só as cores, que valeu por algumas horas em 19/12/2026) vira o Red do jogo com aquelas cores.

## A tela Personagem

- À esquerda, a prévia da foto em tamanho grande (o mesmo PNG que o bot usa), o boneco do mapa andando nas quatro direções (de frente, de costas, para a esquerda e para a direita), o resumo do que está vestido, **Salvar** e **Voltar ao padrão**.
- **Vestimenta**: as abas **Roupa**, **Cabelo**, **Chapéu** e **Sapatos**, cada opção com a miniatura da Leaf já vestida com ela (os sapatos mostram só as pernas).
- **Cores**: uma fileira de bolinhas para **Pele**, **Olhos**, **Cabelo**, **Camisa**, **Calça** e **Sapato**. Cores quase iguais (o Escarlate, o Vermelho e o Carmim) aparecem uma vez só, e a cor escolhida e a da peça vestida aparecem sempre (`distinctColors`, em `palette.ts`). Um visual salvo com uma cor que não aparece continua valendo.
- Escolher uma roupa ou um cabelo põe as cores daquela peça na folha; depois dá para trocar cada cor à vontade.
- **Salvar** manda o visual para o bot (como os pedidos da [viagem](viagem.md#como-o-site-fala-com-o-bot)) e a resposta aparece na tela: "Visual salvo: a sua foto de treinadora já aparece assim no cartão, nas batalhas e no site."
- **Voltar ao padrão** volta para a Leaf do jogo.
- Sem entrar com o Discord, ou antes de começar o jogo, a tela é um provador: dá para montar e ver, só não dá para salvar.
- O seletor **Leaf / Red** no topo troca de personagem para testar. O do seu gênero vem marcado "(o seu)"; no outro, a tela vira modo de teste: dá para montar e ver a foto e o boneco, mas no lugar do **Salvar** fica **Voltar para** o seu, e o site recusa salvar o código do outro (cada personagem só aceita o código dele). A API é `GET /api/eu/visual?genero=red|leaf`, que responde com `teste: true` quando o gênero pedido não é o do jogo.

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
5. **Cor do sapato:** a cor da Leaf agora é o **Vermelho** do sapato dela (antes a cor pintava a meia azul, que agora fica sempre azul). Com o Vermelho, o sapato da Leaf e o Tênis ficam como na folha (brancos com a faixa vermelha); com outra cor, o corpo branco do sapato fica dessa cor e a faixa vira um tom mais escuro dela. O Sapato é Preto e, nele, a cor escolhida pinta o miolo e o contorno preto fica. O antigo "Vermelho" virou **Azul** (um visual salvo com `vermelho` vale como o Vermelho da Leaf).
6. **Cabelo claro:** com uma cor de cabelo clara (luz a partir de 0,5) que não é a da própria peça, o contorno preto do cabelo vira um tom escuro da cor (a mesma matiz), como os cabelos claros do jogo, e as mechas pretas de dentro viram uma sombra dela (`strandTone`, em `color.ts`), para o cabelo branco não ficar metade preto. Com cabelo escuro o preto fica. **Menos no cabelo da Erika:** nele todo o preto, por fora e por dentro, vira um tom bem escuro da cor escolhida com qualquer cor que não a própria, na foto e no boneco (`mechas`, `deepTone`); a faixa e o contorno do rosto ficam.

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

- Debaixo de um chapéu, o cabelo só aparece onde cabe: na altura da copa e da aba nada passa por cima nem pelos lados dele, e abaixo dele o cabelo sai inteiro (`underHat`, em `overworld.ts`).
- O chapéu Elegante no mapa é o do Bug Catcher, com a palha e a fita nas cores da foto (`STRAW`, em `overworld.ts`). A palha dele tem as cores da pele na folha, mas é chapéu em todos os lados. O que a folha tem abaixo da aba é o cabelo do Bug Catcher e não é desenhado. O boné Jovem também sai com o bege da foto (`HAT_TINTS`).
- Os bonés Jovem e Maníaco são o do Youngster: a borda dele, que no desenho tem o cabelo castanho do Youngster no meio da testa, sai inteira na cor do contorno (`capEdge`). Na foto, a aba do Jovem é da cor do boné (`ADJUSTS`).
- Debaixo de um chapéu, a nuca do cabelo Red sai na cor do cabelo, com a sombra só na borda (`napes`): o desenho dela é quase todo da cor da sombra e parecia preto.
- As luvas da Sabrina são brancas como na foto e aparecem em todos os quadros (na folha têm o amarelo do boneco dela). O laço da Moça é azul, de costas e de lado.
- O cabelo Raspado do mapa é desenhado em `acertos-mapa.ts`: a linha do cabelo na altura da testa dos outros bonecos do jogo, a costeleta e a nuca.
- Os acertos de pixels soltos das duas folhas estão em `tools/look/acertos-mapa.ts`; rode-o antes do `roupas-mapa.ts`. Na Bicycle de frente, o guidão fica na frente do peito com qualquer roupa, como no jogo.
- Cada peça é a diferença entre o quadro dela e o da base, como na foto. De frente o cabelo comprido fica atrás da roupa; de costas e de lado ele cai por cima dela. O chapéu fica por cima de tudo, e o sapato da Sabrina por cima do vestido.
- A cor principal de cada parte da peça no mapa vira a cor escolhida e as outras acompanham (`color.ts`). Ela é contada em cada lado (de frente, de costas e de lado); quando a mais usada é só o contorno, a certa está declarada em `LEAF_MAP_RULES` (`overworld.ts`).
- O amigo desenhou algumas peças no mapa com outra cor que a da foto (a Misty loira, o vestido da Lorelei cinza). Com a cor da própria peça, o boneco sai com a cor da **foto**. As blusas brancas (Moça, Casual, Elegante, Artista) ficam como ele desenhou. A lista das que mudam está em `overworld.test.ts`.
- O que ficou da roupa de baixo da base dentro de uma roupa (o branco e o roxo do peito) é da roupa e muda junto com ela.
- Os quadros de costas e de lado de alguns cabelos trazem pontos soltos do corpo do boneco de onde vieram (a calça laranja da Erika, as mãos do Psíquico): o que não encosta na cabeça não é desenhado.
- O preto em volta do cabelo vira o tom escuro da cor com cabelo claro, como na foto. Os enfeites ficam como no desenho, os mesmos da foto: a faixa da Erika, a bolsa amarela da Leaf, o avental da Agatha, a camisa branca da Empregada, as luvas da Sabrina.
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
- **A cor escolhida é a que aparece.** Cada peça tem uma cor principal (a mais usada, ou a declarada quando a mais usada é só a sombra). Ela vira **exatamente** a cor escolhida, e as sombras e os brilhos são essa mesma cor mais escura ou mais clara (`src/modules/look/color.ts`, em OKLCH, que separa luz, croma e matiz como o olho vê). Nenhum pixel sai com outra matiz: com preto, branco ou cinza, nada fica colorido. Com a cor da própria peça, a foto é a folha, pixel por pixel.
- **Sombras e brilhos legíveis.** Numa cor escura o brilho abre pouco (o cabelo preto não fica cinza), numa clara ele usa no máximo metade do que falta para o branco e, quando a peça desenhada era escura e a cor escolhida é quase branca (o branco, o loiro), o brilho vira uma sombra leve, para a peça não virar uma mancha lisa. A conta é a mesma para a Leaf e o Red, sem ajuste por peça. A sombra do amarelo puxa para o laranja, não para o verde.
- **Corpo da peça.** Em algumas peças a cor da lista é a sombra ou um detalhe do desenho (a calça do Artista, a blusa do Elegante, o branco dos tênis). O campo `corpo` diz a cor da maior parte (ou as cores, quando são dois tons quase iguais, como no jaleco do Cientista): é ela que vira a cor escolhida.
- **Trechos.** Quando a mesma cor é de partes diferentes em lugares diferentes do desenho, `trechos` diz de quem ela é em cada pedaço (as luvas da Sabrina, a capa do Mágico, o brilho do cabelo Red). No mapa, o que a cor sozinha não resolve é decidido por pixel em `dot` (`MapSpec`).
- **Enfeites** (`fixas` em `render.ts`) ficam como no desenho com qualquer cor: a bolsa da Leaf (sempre amarela), as presilhas azuis dos cabelos Moça e Jovem, os prendedores da Misty e da Lorelei, a faixa da Erika, o lenço e as barras brancas do Aventureiro, a renda do Vestido, o coração do Casual, a corrente do Elegante, as luvas do Esportivo e da Sabrina, a camisa branca e a Poké Ball da Empregada, o zíper do Descolado, as flores da Erika, o avental e o broche da Agatha.
- **Cores da lista corrigidas:** o Dourado (cabelo Elegante), a Ameixa (Psíquico) e a cor da Misty (agora **Pêssego**, antes Ruivo) tinham o valor da sombra do cabelo, e a bolinha não era a cor que aparecia. Agora são a cor da mecha.
- O short do Aventureiro é **calça** (verde-claro, como na folha); antes a cor da calça só pintava a barra branca dele.
- O teste `src/modules/look/leafColors.test.ts` confere isso em toda peça com toda cor da paleta, na foto e nos 30 quadros do mapa; as poucas peças em que a cor escolhida não é a mais comum estão listadas nele, com o motivo.
- São 8 tons de pele, 8 de olhos, 20 de cabelo, 22 de camisa, 20 de calça e 9 de sapato.

## Onde aparece

- **A foto, no bot:** no Cartão de Treinador (`.perfil`, o Ver cartão do Cable Club e da Union Room), na foto de frente das batalhas entre jogadores e das multi, no Hall da Fama, no pódio do ranking e na comparação de tamanho da Pokédex.
- **A foto, no site:** no perfil, no pódio do ranking, no Início (Seu jogo) e no cartão do jogador no mapa.
- **O boneco do mapa, no bot:** no `.jogar` (a pé, de Bicycle e surfando, o seu e o dos outros jogadores no mesmo mapa), no pedaço do mapa da loja, nas telas do PC, nas cenas do "Da última vez…" e na cabeça das listas do ranking.
- **O boneco do mapa, no site:** no mapa ao vivo (o seu e o dos outros, parado, andando, de Bicycle e surfando), no boneco da viagem, no mapa do `.viagem`, na tela Personagem e na cabeça das listas de pessoas (Início, ranking, quem está online).

## Onde fica salvo

- No save, `look` guarda `{ v: 2, roupa, cabelo, chapeu, sapato, cores: { pele, olhos, cabelo, camisa, calca, sapato } }` na Leaf e `{ v: 4, roupa, cabelo, chapeu, sapato, cores }` no Red, com as listas dele. Um visual inválido, do formato antigo ou do outro personagem vale como o padrão.
- O visual viaja como um código curto: 10 caracteres na Leaf (4 peças e 6 cores) e `r` mais 10 caracteres no Red. O site e o bot conferem o código antes de salvar, e cada personagem só aceita o código dele.
- O visual do Red segue o mesmo caminho, com `red` no lugar: `/img/foto/red-frente-<código>.png`, `/img/personagem/red-<código>-<lado>….png` e, no bot, `red.png@<código>` e `OBJ_EVENT_GFX_RED_NORMAL@<código>`.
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
| `data/look/red-folha.png` | A folha da foto do Red: roupas e cabelos. |
| `data/look/red-costas.png` | A folha do Red de costas na batalha: os 5 quadros de cada peça. |
| `data/look/red-mapa.png` | Todos os quadros do boneco do mapa do Red, peça por peça (primeiro desenho, gerado). |
| `tools/look/roupas-mapa.ts` | Desenha na `red-mapa.png` as roupas do Red a partir dos bonecos do jogo, e o chapéu Elegante inteiro nas duas folhas do mapa. |
| `tools/look/red-mapa.ts` | Gera a `red-mapa.png` a partir da base da Leaf, do Red do jogo e dos cabelos de bonecos do jogo. |
| `src/modules/look/red.ts` | O visual do Red: o recorte da folha, as regras das peças, a foto e o boneco do mapa. |
| `src/modules/look/redBack.ts` | O Red de costas na batalha com o visual escolhido. |
| `src/modules/look/red.test.ts` | O código do Red, o teste pixel a pixel das peças contra a folha e o do visual do jogo. |
| `src/modules/look/color.ts` | A relação entre a cor principal e as outras cores de cada peça. |
| `src/modules/look/palette.ts` | As cores que a tela mostra em cada fileira, sem as quase iguais. |
| `src/modules/look/red.colors.test.ts` | Toda peça do Red com toda cor, na foto e no mapa. |
| `src/modules/look/look.test.ts` | O teste pixel a pixel da foto contra a folha. |
| `src/modules/look/overworld.test.ts` | O teste pixel a pixel do boneco do mapa contra a folha do amigo e contra o jogo. |
| `tools/look/conferencia.ts` | Gera as folhas de conferência (a folha ao lado da montagem, as peças do mapa nas quatro direções e combinações). |
| `src/site/client/pages/personagem.ts` | A tela Personagem do site. |
