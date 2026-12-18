# Personagem (site)

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

Quem joga com a **Leaf** monta a própria **foto de treinadora**: a foto de frente de 64x64 do FireRed, a mesma do cartão de treinador e do início das batalhas. A tela fica no [site](site.md), em **Personagem** (no menu da conta e no botão **Mudar visual** do perfil). O boneco do mapa e a foto de costas da batalha continuam os da Leaf do jogo. A personalização do Red chega depois: por enquanto a tela avisa isso para quem joga com ele.

## A tela Personagem

- À esquerda, a prévia da foto em tamanho grande (o mesmo PNG que o bot usa), o resumo do que está vestido, **Salvar** e **Voltar ao padrão**.
- **Vestimenta**: as abas **Roupa**, **Cabelo**, **Chapéu** e **Sapatos**, cada opção com a miniatura da Leaf já vestida com ela (os sapatos mostram só as pernas).
- **Cores**: uma fileira de bolinhas para **Pele**, **Olhos**, **Cabelo**, **Camisa**, **Calça** e **Sapato**.
- Escolher uma roupa ou um cabelo põe as cores daquela peça na folha; depois dá para trocar cada cor à vontade.
- **Salvar** manda o visual para o bot (como os pedidos da [viagem](viagem.md#como-o-site-fala-com-o-bot)) e a resposta aparece na tela: "Visual salvo: a sua foto de treinadora já aparece assim no cartão, nas batalhas e no site."
- **Voltar ao padrão** volta para a Leaf do jogo.
- Sem entrar com o Discord, ou antes de começar o jogo, a tela é um provador: dá para montar e ver, só não dá para salvar.

## As peças

Tudo sai da folha `data/look/leaf-folha.png`, desenhada pelo dono do projeto em cima da foto da Leaf do FireRed. Cada linha da folha é uma parte, e cada opção é a Leaf inteira vestida com aquela peça:

| Parte | Opções |
|:--|:--|
| Roupa (17) | Nenhuma, Leaf, Moça, Aventureiro, Vestido, Casual, Elegante, Esportivo, Banho, Empregada, Artista, Descolado, Misty, Erika, Sabrina, Lorelei, Agatha |
| Cabelo (15) | Careca, Leaf, Moça, Aventureiro, Jovem, Descolado, Elegante, Curtinho, Psíquico, Artista, Misty, Erika, Sabrina, Lorelei, Agatha |
| Chapéu (7) | Nenhum, Leaf, Aventureiro, Jovem, Maníaco, Elegante, Red |
| Sapatos (4) | Descalça, Leaf, Tênis, Sapato |

O padrão é sempre a opção **Leaf** de cada parte, com as cores da Leaf: a foto fica igual à do jogo.

### Como a folha é recortada

- Cada célula tem 64x64, o mesmo quadro da foto do jogo (sem realinhar nada).
- As linhas começam em y = 4, 80, 155 e 230. A coluna 0 é o **OG** (a foto original, só para conferência: o rótulo "OG" nas linhas 4 a 7 da célula é ignorado) e a opção n começa em x = 62 + 45 · (n − 1).
- O fundo `#e7ffdf` vira transparente.
- A primeira opção de cada linha é a mesma base: a Leaf careca, de roupa de baixo branca, descalça e com a Poké Ball.
- O teste `src/modules/look/look.test.ts` confere pixel a pixel que a montagem de cada opção sozinha dá exatamente a célula da folha (47 de 47: os 4 OG e as 43 peças).

## Camadas

Cada peça é a diferença entre a célula dela e a base. A foto é montada em `src/modules/look/render.ts`, nesta ordem:

1. A base.
2. O que cada peça descobre ou pinta de pele (roupa, chapéu, sapatos e cabelo).
3. O cabelo, os sapatos, a roupa e o chapéu, um por cima do outro: o cabelo comprido fica atrás da roupa e o chapéu fica por cima do cabelo.
4. Os acertos da Leaf do jogo (os poucos pixels em que a foto original não é a soma das peças), que entram só quando as peças são as da Leaf.

## Cores

- Cada pixel de uma peça pertence a uma cor: pele, olhos, cabelo, camisa, calça, sapato ou nenhuma. O contorno preto nunca muda.
- A roupa se divide em **camisa** e **calça** (ou saia), cada uma com a própria cor, mesmo sendo uma opção só.
- A sombra do cabelo no rosto e o sombreado de pele das roupas seguem a cor da pele escolhida.
- Os chapéus têm as cores fixas do desenho; só a pele que aparece neles muda.
- Cada peça tem uma cor principal (a mais usada). A cor escolhida troca a principal, e as outras cores da peça (sombras, brilhos e detalhes) acompanham com a mesma relação de matiz, saturação e brilho que tinham com ela (`src/modules/look/color.ts`). Com a cor da própria peça, nada muda.
- São 8 tons de pele, 8 de olhos, 20 de cabelo, 22 de camisa, 20 de calça e 9 de sapato.

## Onde a foto aparece

- **Bot:** no cartão de treinador (`.perfil`, o Ver cartão do Cable Club e da Union Room), na foto de frente das batalhas entre jogadores e das multi, no Hall of Fame, no pódio do ranking e na comparação de tamanho da Pokédex.
- **Site:** no perfil, no pódio do ranking, no Início (Seu jogo) e no cartão do jogador no mapa. As listas de pessoas continuam com a cabeça do boneco do mapa.

## Onde fica salvo

- No save, `look` guarda `{ v: 2, roupa, cabelo, chapeu, sapato, cores: { pele, olhos, cabelo, camisa, calca, sapato } }`. Um visual inválido ou do formato antigo vale como o padrão.
- O visual viaja como um código curto de 10 caracteres (4 peças e 6 cores); o site e o bot conferem o código antes de salvar, e só quem joga com a Leaf salva.
- As imagens do site ficam em `/img/foto/leaf-frente-<código>.png`.

## Arquivos

| Arquivo | O que guarda |
|:--|:--|
| `data/look/leaf-folha.png` | A folha com o OG e todas as peças. |
| `src/modules/look/catalog.ts` | As opções, as cores, o padrão e o código curto. |
| `src/modules/look/render.ts` | O recorte da folha, as camadas e a foto montada. |
| `src/modules/look/color.ts` | A relação entre a cor principal e as outras cores de cada peça. |
| `src/modules/look/look.test.ts` | O teste pixel a pixel contra a folha. |
| `tools/look/conferencia.ts` | Gera as folhas de conferência (a folha ao lado da montagem e combinações). |
| `src/site/client/pages/personagem.ts` | A tela Personagem do site. |
