<div align="center">

<img src="docs/images/batalha-frlg.png" alt="Batalha do SlideDex no estilo FireRed" width="480">

# SlideDex

**Pokémon da Gen 3 dentro do Discord, fiel aos jogos originais.**

Jogue a campanha do FireRed pelo Discord: mapas, história, treinadores, ginásios, Pokédex e batalhas com as regras da Gen 3, com a tela do jogo desenhada a partir dos gráficos dos decomps.

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2022.12-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2?logo=discord&logoColor=white)](https://discord.js.org/)
[![Components V2](https://img.shields.io/badge/Discord-Components%20V2-5865F2?logo=discord&logoColor=white)](https://discord.com/developers/docs/components/overview)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle%20ORM-SQLite%20%2F%20libSQL-C5F74F?logo=drizzle&logoColor=black)](https://orm.drizzle.team/)
<br>
[![Gen 3](https://img.shields.io/badge/Pok%C3%A9mon-Gen%203-EE1515)](#fidelidade-aos-jogos)
[![FireRed / LeafGreen](https://img.shields.io/badge/Kanto-FireRed%20%2F%20LeafGreen-F15A22)](https://github.com/pret/pokefirered)
[![Emerald](https://img.shields.io/badge/Hoenn-Emerald-2E9E5B)](https://github.com/pret/pokeemerald)
[![pret decomps](https://img.shields.io/badge/dados-pret%20decomps-8A2BE2)](https://github.com/pret)
[![Idioma](https://img.shields.io/badge/idioma-pt--BR-009C3B)](#tradu%C3%A7%C3%B5es-pt-br)
[![Testes](https://img.shields.io/badge/testes-node%3Atest-informational)](#scripts)

[Recursos](#recursos) ·
[Capturas de tela](#capturas-de-tela) ·
[Comandos](#comandos) ·
[Como rodar](#como-rodar) ·
[Arquitetura](#arquitetura) ·
[Fidelidade](#fidelidade-aos-jogos) ·
[Roadmap](#roadmap)

</div>

## Sobre

O SlideDex é um bot de Pokémon para Discord feito para jogar **o FireRed de verdade**, 1 para 1, dentro do servidor. O comando `.jogar` abre o mapa de Kanto onde você está: dá para andar, falar com as pessoas, entrar nos lugares, batalhar contra treinadores e líderes de ginásio e seguir a história do jogo de Pallet Town até a Liga. Os números de batalha, as fórmulas, os scripts dos mapas, as lojas, os textos e os gráficos saem dos decomps [pret/pokefirered](https://github.com/pret/pokefirered) e [pret/pokeemerald](https://github.com/pret/pokeemerald).

Tudo é em português do Brasil, com os nomes próprios (Pokémon, golpes, itens, habilidades, lugares) em inglês, como nos jogos da época. Os comandos usam prefixo (padrão `.`) e as telas usam **Components V2** do Discord: containers, galerias, botões e menus de seleção, sem embeds. Avisos e erros só de texto ("Isso não é seu", "Comece sua jornada") saem como mensagem normal, sem container. Toda lista de opções do jogo (mochila, equipe, loja, PC, Pokédex, Fame Checker, Teachy TV, ranking, escolhas dos NPCs e a equipe na batalha) é um select: escolher só mostra o item ou o Pokémon com a descrição, e a ação fica num botão embaixo (Usar, Comprar, Levar para a equipe, Assistir...). Listas com mais de 25 opções ganham os botões de página anterior e próxima. Não há setas ▲▼ para mover cursor, nem botão B ou Cancelar: quem sai de uma tela é um botão com o destino (Mochila, Menu do PC, Voltar). Todo nome de Pokémon em negrito vem com o emoji dele (e os itens e as insígnias nas falas, como a **Thunder Badge** com o ícone do estojo, também nas falas dos treinadores na batalha), inclusive no registro das batalhas e nas evoluções (o antes e o depois). No registro das batalhas os itens (Potion, Poké Ball, o item segurado) também saem com o ícone e em negrito, e o treinador adversário aparece com o próprio sprite do mapa como emoji. O registro não repete o que já foi mostrado: depois do Continuar da abertura, da troca obrigatória ou do golpe novo aparece só o que aconteceu naquela hora, e os dois Pokémon que o mesmo treinador manda juntos na dupla saem numa frase só ("enviou **Clefairy** e **Jigglypuff**!", "Gêmeas Eli & Anne querem batalhar!"). Quem fala nos diálogos aparece com o próprio sprite do mapa como emoji (Prof. Oak, Mamãe, Enfermeira, atendentes, líderes, Elite Four, recrutas Rocket e os outros 75 personagens), e as portas e o título do lugar mostram o prédio recortado do mapa (Centro Pokémon, Poké Mart, Ginásio, casas e o laboratório).

Junto com o bot há o site [slidedex.squareweb.app](https://slidedex.squareweb.app): mapa de Kanto e das Sevii Islands com os jogadores, Pokédex, golpes, itens e um guia de como jogar com os comandos separados por assunto. Os tipos aparecem com os mesmos ícones do bot (os emojis FOGO, ÁGUA… do Discord), não com etiquetas recriadas em CSS. No mapa, o seletor "Ir para…" tem busca e organiza os lugares por cidade, rota e ilha, cada um com os prédios e andares de dentro. Quem entra com o Discord também viaja pelo site: clicar em qualquer ponto do mapa (ou usar o botão direito) abre um menu no estilo das janelas do jogo com **Viajar até aqui**, e a viagem vai até aquele bloco exato, mesmo num lugar ainda não visitado, desde que o caminho já esteja aberto no jogo da pessoa (os golpes de campo da equipe, os obstáculos e os guardas da história decidem). Antes de partir, o painel mostra o traçado, o tempo, os passos e o que tem no caminho: os treinadores ainda não enfrentados que enxergam a rota (cada um com um botão que leva até ele no mapa), as cenas da história, os passos no mato com Pokémon selvagem, as cavernas e os Centros Pokémon. Se não der para chegar, o site diz o motivo: o golpe de campo que falta (testando o caminho com Cut, Surf, Strength, Rock Smash, Waterfall e Flash; quando mais de um abre o caminho, cita todos, como "Falta Cut ou Surf" na frente do Ginásio de Vermilion) ou um caminho ainda fechado pela história. O painel "O que você pode fazer agora" agrupa as pessoas e itens por lugar (o seu primeiro), com as iguais juntas ("Pescador ×3" leva a cada um, um de cada vez). O painel "Você está aqui" (e o painel de cada lugar já visitado) também lista os destinos com o tempo de cada um; escolhido o destino, o painel mostra os **trajetos** como no Google Maps: **Mais rápido** e, quando existem e são de fato melhores no que prometem, **Menos mato** (foge dos passos com Pokémon selvagem) e **Sem treinadores** (foge da visão dos treinadores ainda não enfrentados), cada um com o tempo, os passos, o mato e os treinadores; o escolhido fica em azul no mapa e os outros em cinza, e dá para **Partir** com ou sem Repel. O trajeto vai junto no pedido e o bot anda exatamente por ele. Durante a viagem um cartão em cima do mapa mostra o destino, o tempo que falta contando segundo a segundo (pelo relógio do servidor), a hora de chegada, a barra e os passos, com **Seguir** (o mapa acompanha o boneco como um GPS até você arrastar) e **Cancelar**; o caminho já andado fica apagado e o que falta, em azul, e o boneco anda pelo mapa com a animação de caminhada do jogo (os dois passos do sprite, no ritmo de cada bloco, parado na parada ou na chegada). Escolheu o lugar errado? O **Cancelar** aparece logo depois do Partir e, se o bot ainda não buscou o pedido, a viagem nem sai. Parada, a viagem tem **Continuar** e **Cancelar** no cartão, e o painel tem também **Usar Repel**. Viajando, um ponto clicado no mapa (ou uma cidade da lista) entra na **fila de destinos**, com **Limpar fila**. O site só guarda o pedido: o bot busca os pedidos a cada 3 segundos (com o mesmo `SITE_SYNC_TOKEN`), faz tudo como no Discord, inclusive o aviso no canal do último `.jogar`, marcando o jogador, e devolve a resposta para o site mostrar. Cada pessoa só vê e mexe na própria viagem. Abrir o mapa já leva até você (a não ser que o link aponte para outro lugar), e o botão **Ir até mim**, na barra de cima e também junto do zoom, volta para você já com zoom de perto (até o boneco, se estiver viajando), e no celular a pinça segue os dedos, com zoom e arrastar ao mesmo tempo. O mapa se atualiza sozinho: os outros jogadores a cada 5 segundos e, para quem entrou, o próprio progresso assim que o bot salva algo novo (com a aba escondida, para). O site inteiro usa o visual do FireRed: títulos, menu, botões e etiquetas na fonte do jogo (gerada pelo próprio site a partir da fonte do GBA, em `/fonte/frlg.ttf`, sempre em tamanhos que são múltiplos dos pixels originais), as caixas com a moldura das janelas do jogo, a faixa vermelha no topo e o cursor ▶ nos menus. O texto longo continua na fonte normal para ficar fácil de ler.

## Recursos

- **Campanha do FireRed no Discord.** Os mapas de Kanto (cidades, rotas, cavernas, prédios e a Liga) com os scripts originais: diálogos, eventos, itens no chão e escondidos, treinadores que veem você de longe, ginásios, rival e a Team Rocket. A caminhada leva tempo conforme a distância e o mapa é desenhado a partir dos tiles do jogo (no mato alto, a folhagem do jogo cobre as pernas de quem está parado nele, e a Arvorezinha do Cut e a pedra do Rock Smash ficam sempre no mesmo quadro). As setas (Oeste, Norte, Sul, Leste) ficam sempre fixas embaixo do mapa e se desativam quando não há caminho para aquele lado; seguindo em frente até uma porta, escada, tapete de saída ou divisa do mapa, o jogador para na frente dela e a tela pergunta se é para passar (as portas com seta, como as cabines do S.S. Anne, só contam andando para o lado da seta: passando de lado pelo corredor ele segue em frente) (**Sim** ou **Não**), já que às vezes ele só queria pegar um item ou falar com alguém daquele lado (andando de lado a porta não puxa, e buraco no chão só pelo menu). O menu de seleção leva até pessoas, placas, portas e saídas. Nomes repetidos na tela ganham a posição de verdade entre os que aparecem: (da esquerda), (do meio) e (da direita), ou (de cima) e (de baixo) quando estão um acima do outro. Nos mapas com Pokémon selvagem, o botão **🌿 Procurar** ao lado das setas faz a rodada clássica no mato: o jogador vai e volta entre dois blocos de mato (ou de chão de caverna, ou de água surfando), já que girar parado não chama encontro no jogo, por até 30 segundos de caminhada. Cada passo conta como no jogo (a taxa do mapa, Repel, Cleanse Tag, a habilidade do primeiro da equipe, treinadores que veem, veneno e os passos do ovo); se nada aparecer, a tela diz quantos passos foram andados. O `.jogar` tem só as setas, o **🌿 Procurar** e um menu, **Para onde ir? O que fazer?**, com os destinos da tela e, no fim, o START do jogo (🐾 Pokémon e 🎒 Mochila, que abrem numa mensagem só sua para ver a equipe e usar itens como Potion, os golpes de campo, os itens registrados e as Opções). A viagem fica no site (clicando em qualquer ponto do mapa, até em lugares ainda não visitados, com a prévia do caminho) e no `.viagem`, onde **🧭 Viajar** leva a pé até um lugar onde o jogador já esteve (as cidades e os Centros de rota já visitados, as rotas e as entradas de caverna onde ele já pisou), em segundo plano: a lista vem do mais perto ao mais longe, com setas para passar as páginas, e antes de partir a tela mostra o caminho, o tempo previsto, se o Repel está ativo e, quando dá, sugere o **Fly**. Cada passo leva o mesmo que andar pelos botões (0,4 s numa rota a pé, metade correndo ou surfando, um quarto de Bicycle): a viagem nunca é mais lenta que ir clicando, ela só anda sozinha. O caminho é o mais curto por Kanto inteiro, bloco a bloco, passando pelo mato, pelas portarias e pelas cavernas (as escuras só com Flash na equipe), corta a Arvorezinha com Cut e quebra a pedra rachada com Rock Smash quando a equipe sabe o golpe (como o jogador faria; elas voltam quando ele sai do mapa), e não atravessa água sem Surf, o Snorlax nem guardas que ainda bloqueiam. Cada passo segue o jogo (encontros, Repel, veneno, treinadores que veem, cenas da história e os passos do ovo), sem pegar itens do chão. A viagem para no que pararia o jogador e avisa numa mensagem nova no canal onde ela começou, marcando o jogador; o encontro ou a batalha espera sem prazo, com um lembrete depois de 3 horas. A tela mostra onde ele está e a chegada prevista e tem **Usar Repel** (vale dali em diante: quando acaba, outro igual é usado sozinho) e **Cancelar** (ele fica exatamente onde estava naquele instante); parado, ele pode **Continuar viagem**. O bot prevê a hora da próxima parada com o mesmo gerador do jogo, acorda nessa hora e retoma as viagens depois de reiniciar. **A conversa adianta a viagem:** cada mensagem do jogador em qualquer canal de um servidor com o bot encurta o que falta em 15 segundos, e responder ou mencionar outra pessoa vale 30 segundos. Para não virar flood, conta no máximo uma mensagem a cada 30 segundos, e não contam mensagens com menos de 8 letras (sem contar menções, emojis e links), a mesma mensagem repetida nem comandos. O adiantamento nunca pula uma parada: se chegar nela, ela acontece na hora. A tela da viagem e o site mostram quanto a conversa já adiantou e uma barra com a porcentagem do caminho, e a mensagem de chegada traz o diário da viagem: quantos selvagens, treinadores e cenas pararam no caminho, o tempo desde a saída e quanto a conversa adiantou. Na parada do selvagem há **🏃 Fugir** ao lado de **Batalhar**: a batalha começa e a fuga é tentada na hora, com a chance do jogo (pela velocidade); dando certo, a viagem segue sem passar pela tela da batalha, e se não der, a batalha aparece com o que o selvagem fez. Depois da batalha contra o selvagem da parada (ou o do chat), a viagem continua sozinha, a menos que haja apelido para dar, cena ou desmaio. Antes de partir e na viagem parada, a tela mostra quantos da equipe estão de pé e o HP somado, com aviso quando a equipe está fraca. **Equipe fraca passa no Centro:** se alguém estiver desmaiado ou o HP somado estiver abaixo de 35% ao partir, ao continuar ou quando a viagem segue sozinha depois de uma batalha, ela passa antes no primeiro Centro Pokémon do caminho (das cidades já visitadas, as mesmas do Fly), desde que o desvio não aumente a viagem em mais de 80 passos. Lá a equipe é curada, o Centro vira o lugar para onde o jogador volta se apagar, e a viagem segue sozinha para o destino; a tela avisa antes ("antes, uma parada em…") e a chegada prevista e a barra já contam o desvio. **👤 Personagem (site):** no site, clicar no seu nome abre o menu da conta, com a moldura e a fonte do jogo (Ver no mapa, Personagem, Sair). A tela **Personagem** troca as cores do Red ou da Leaf, como no PokeMMO: boné ou chapéu, cabelo, jaqueta ou blusa, calça ou saia, pele, mochila ou bolsa e sapatos, mais o **Cabelo**, o **Chapéu** e a **Roupa** de personagens do FireRed que usam o mesmo boneco de 9 quadros, combináveis entre si como os cosméticos do PokeMMO. O cabelo (34: Red, Leaf, Blue, Poké Dude, Lass, Beauty, Cooltrainer, Rocker, Giovanni, Lorelei, Prof. Oak, Bill...) vem só o cabelo, alinhado pelos olhos, e o rosto continua o do Red ou da Leaf; quem usa chapéu no jogo ganha a versão sem chapéu. Na foto de frente, sem chapéu, o Red e a Leaf têm cabelo desenhado no tamanho da cabeça deles, com franja até os olhos (curto ou comprido, conforme o cabelo escolhido). O chapéu é uma camada separada por cima do cabelo (Original, Nenhum e os 16 dos personagens: o boné do Red, o chapéu da Leaf, Youngster, Bug Catcher, Camper, Picnicker, Hiker, Sailor, Gentleman, Fisherman, Swimmer, Team Rocket ♂ e ♀, Chef, Capitão e Policial), e o cabelo que passaria por cima dele some. A cor do chapéu pinta só o tecido do chapéu e a cor do cabelo, só o cabelo: os enfeites ficam na cor do jogo (a faixa branca do Black Belt e da Channeler, a fita da Lass, o laço da Crush Girl, a tiara da Daisy, a frente branca do boné do Red, a fita do Gentleman, a faixa do chapéu de palha, o distintivo do Policial e o dourado do Capitão), marcados com K em `estilos.txt` e na lista HAT_MAIN de `lookStyles.ts`. A roupa é recortada pixel a pixel do pescoço para baixo: cada peça do personagem (jaqueta, calça, sapatos, pele, mochila, o cabelo comprido nas costas, que só aparece de costas, e a barba, que vira parte da jaqueta) ganha a cor escolhida para ela com os tons do próprio desenho, e a cabeça do jogador fica por cima. A emenda entre a cabeça e a roupa nova segue o contorno do boneco do personagem: o vão entre a cabeça e o ombro fecha com contorno, a mão levantada na caminhada não sobe até a cabeça e não sobra pixel solto; o cabelo e o chapéu novos trazem o contorno que o boneco do próprio personagem tem em volta deles, e de Bicycle e surfando o que a cabeça nova não cobre da cabeça de antes, ou o cabelo cortado na beira do quadro, também fecha com contorno. De Bicycle e surfando, o bot acha onde está a cabeça em cada quadro (o mesmo desenho do boneco a pé, deslocado) e troca pela cabeça com o cabelo e o chapéu escolhidos (o cabelo comprido da Leaf nas costas continua, na cor do cabelo novo; com um cabelo curto, como o do Hiker ou do Black Belt, ali vai a jaqueta, também a pé, e de lado a nuca e as costas seguem o tamanho do Red; a testa de cada cabelo começa onde começa o rosto do jogador); o desenho da roupa vale só no boneco a pé, e de Bicycle e surfando a roupa entra nas cores dela. O que é chapéu, cabelo e cada peça da roupa em cada um dos 9 quadros de cada personagem fica em `data/look/estilos.txt` (H e A na cabeça, T, B, F, S, G, X e J no corpo, conferido à mão), e as camadas em `src/modules/campaign/lookStyles.ts`; as fotos do cartão e da batalha, que são outro desenho, ganham as cores: o cabelo, o chapéu e a roupa escolhidos pintam o cabelo, o boné e a roupa da foto com os 3 tons de cada um (a cor principal de cada peça do personagem, tirada dos 9 quadros dele; a cor escolhida à mão vale mais, e os enfeites não entram). Na foto de frente (cartão de treinador, ranking e Hall of Fame) o chapéu e o cabelo também mudam de forma, em `src/modules/campaign/lookPhoto.ts`: o chapéu vem da foto do próprio treinador no FireRed (Youngster, Bug Catcher, Camper, Picnicker, Hiker, Sailor, Swimmer, Fisherman, Team Rocket ♂ e ♀, o boné do Red e o chapéu da Leaf), encaixado pela aba no lugar do boné (o do Sailor, que está com a mão no chapéu, é completado pelo outro lado); o cabelo que passaria por cima do chapéu é cortado e ganha contorno; o cabelo do Blue, do Rocker, do Black Belt (com a faixa branca, como no mapa), da Beauty e dos dois Cooltrainers vem da foto deles, encaixado pelos olhos, sempre fechado com contorno preto; o do Bill, o do Prof. Oak e o da Swimmer ♀ usam o espetado do Blue; sem chapéu, o cabelo novo é a silhueta da cabeça (o que sobrou do chapéu ou do cabelo de antes fora dele sai); a Daisy ganha a tiara verde, a Channeler a faixa branca na testa, a Crush Girl o coque com laço vermelho, e os outros cabelos usam um curto ou um comprido parecido, nas cores do personagem (o do Red e o da Leaf, nas cores da foto deles); com um cabelo curto, a Leaf perde as mechas compridas do ombro e do lado do rosto (o cabelo da máscara de `leaf_front.txt` abaixo dos olhos), com contorno novo no braço e no pescoço; com um chapéu diferente do original, o cabelo curto fica rente a ele (no máximo um pixel para fora dos lados do chapéu e nada abaixo dos olhos, fechado com contorno), sem mecha solta no ombro ou no rosto, e o pixel do lado do rosto do Red continua escuro em qualquer cor de cabelo; pedaços soltos e pixels presos por um lado só são limpos; a aba que passa da cabeça e não tem cabelo embaixo fecha com o contorno do chapéu, e os vãos de um pixel abertos por cima, entre o cabelo e a aba, fecham com contorno; sem chapéu, aparece o cabelo. Na foto de costas da batalha o chapéu também muda de forma, quadro a quadro nos 5 quadros do arremesso (`src/modules/campaign/lookBack.ts`): como o FireRed só tem de costas o Red e a Leaf, os bonés (Youngster, Camper, Picnicker, Fisherman, Team Rocket, Capitão e Policial) usam o boné do Red, os chapéus de aba (Leaf, Bug Catcher, Hiker e Gentleman) usam o chapéu da Leaf, encaixados pela nuca e pelo alto da cabeça, e o Swimmer, o Sailor e o Chef viram uma touca com a copa do boné do Red sem a aba (mais alta no Sailor e no Chef), cada um nas cores dele (a faixa do Bug Catcher fica oliva e a do Hiker, do tecido); sem chapéu, a copa do boné vira cabelo com o sombreado liso do cabelo do Poké Dude de costas (a faixa clara no alto, sem as costuras nem a abertura do boné, emendado no cabelo da nuca e sem passar da frente do rosto); a aba do Sailor é enrolada embaixo, o gorro do Chef tem pregas e a faixa mais estreita que a copa, e os quepes do Capitão e do Policial têm a copa chata e mais larga por cima de uma faixa escura; com a roupa de outro personagem, as mangas da camiseta do Red vão na cor da roupa (de costas e também na foto de frente); o que ficava embaixo do chapéu de antes vira cabelo, o que passaria por cima do novo sai e tudo ganha contorno preto; o cabelo comprido de costas segue o cabelo escolhido: a Leaf com um cabelo curto fica com a nuca curta e, no lugar do cabelo comprido, os ombros, a blusa e a alça da bolsa desenhados à mão quadro a quadro, e o Red com um cabelo comprido ganha o cabelo comprido da Leaf do mesmo quadro, encaixado pela orelha, por cima das costas e da mochila e atrás do rosto; onde a aba do chapéu de antes cobria o braço ou o rosto, entra contorno. Os chapéus sem foto de frente no FireRed ganham a forma de um parecido nas cores do boneco do mapa deles: o do Gentleman é o de palha em cáqui com a faixa vermelha, o quepe do Capitão (branco) e o do Policial (azul-escuro) são o boné da Team Rocket com o emblema dourado, e o gorro do Chef é desenhado à mão; cada peça tem paletas de 3 tons no estilo do GBA (pintadas pixel a pixel pelas máscaras de `data/look`, inclusive nos dois passos da caminhada de cada lado), com prévia do personagem de corpo inteiro (a foto do cartão de treinador), do boneco do mapa virando para os 4 lados e da foto de costas da batalha, **Sortear** e **Original**. Sem entrar com o Discord (ou antes de começar o jogo), a tela vira um provador: dá para montar o visual do Red ou da Leaf (o botão **LEAF**/**RED** troca) e ver as prévias, só não dá para salvar. Cada linha tem as setas para passar uma a uma e uma miniatura (o boneco com o cabelo, o chapéu ou a roupa escolhida); clicar nela ou no nome (ou apertar Espaço) abre o **guarda-roupa** daquela parte, com todas as opções lado a lado (o boneco do jogador já vestido com cada uma, ou os 3 tons de cada cor), navegável pelas setas do teclado e fechado com **VOLTAR** ou Esc. A caixa de mensagem quebra as linhas pela largura da tela, sem passar da borda no celular. O visual vai para o bot como os pedidos da viagem (`look` no save, código de 10 caracteres em `src/modules/campaign/look.ts`; os de 6, 7 e 9, de antes dos sapatos, dos estilos e do chapéu, continuam valendo) e aparece no mapa do `.jogar` (andando, de Bicycle e surfando), na loja, para os outros jogadores no mesmo mapa, no mapa do site e também nas fotos do jogador: de costas na batalha (com a animação de jogar a Poké Ball, contra selvagens, treinadores, Safari e multi), no cartão de treinador, no Hall of Fame e no pódio e na lista do ranking (as regras de cada foto ficam em `look.ts`, porque cada uma usa a paleta de um jeito). **Poké Mart:** além de ×1, ×5 e ×10, **✏️ Outra quantidade…** abre uma janela para digitar quanto comprar (até 99 por compra, como no jogo, ou o que o dinheiro paga) ou vender (até tudo o que você tem). **⚙️ Opções:** no mesmo menu do `.jogar` fica a janela OPTION do jogo, com o **Estilo de batalha**: **TROCAR (Shift)**, o padrão, pergunta se o jogador quer trocar de Pokémon quando o treinador vai mandar o próximo, e **FIXO (Set)** não pergunta (nas batalhas duplas nunca há a pergunta, como no jogo). Vale nas batalhas contra treinadores, na Trainer Tower e no e-Reader, e fica salvo no jogo. Ali também ficam duas opções do bot: **🧴 Repel automático**, que, quando o efeito acaba (andando pelos botões ou viajando), usa sozinho outro Repel igual ao último enquanto houver na mochila, e **🙈 Evitar treinadores**, que faz o caminho do Viajar desviar da visão dos treinadores ainda não enfrentados, mesmo ficando mais longo, e só passar na frente de um quando não há outro jeito de chegar (como o Sammy da Viridian Forest ou a Nugget Bridge). A confirmação da viagem tem o mesmo botão. **Atalhos:** o menu Viajar tem **🏥 Último Centro** (o Centro para onde o jogador volta se apagar) e, depois de uma viagem, **↩️ Voltar para…** o bloco exato de onde ela saiu. Saves de antes da lista de lugares visitados ganham sozinhos as cidades já conhecidas (as mesmas do Fly e do Town Map) e as rotas curtas que ligam duas delas. **Fila de destinos:** viajando ou com a viagem parada, o select **Ao chegar, seguir para…** põe até 3 cidades na fila (e o site deixa pôr qualquer ponto exato do mapa). Ao chegar, a viagem segue sozinha para o próximo da fila, com o diário e os passos de cada trecho, e o que não dá mais para alcançar sai da fila com aviso; **Limpar fila** faz a viagem acabar no destino atual. Durante a viagem dá para ver a equipe, a mochila, a Pokédex e o ranking e usar itens como Potion, mas não dá para andar, batalhar com outros jogadores nem trocar; o tempo andando conta no tempo de jogo e o tempo parado esperando, não. **Menus do jeito do Discord:** a mochila (no `.mochila`, na batalha e no Item de um Pokémon), a equipe (`.pokemon`), as telas de usar e de dar item, o Poké Mart (comprar e vender, com o preço e a descrição no menu e **Comprar**/**Vender** e **Sair da loja** embaixo; vender abre a mochila do jogo, com a caixa de dinheiro, o bolso num select e o item e a descrição no outro) e os itens do PC (retirar e guardar na mesma tela, com **Dar a um Pokémon** e **Menu do PC**) não têm as setas ▲▼ nem o B/Cancelar do jogo. Um select escolhe o bolso (Itens, Itens-chave, Poké Balls, TM Case e Berry Pouch) e outro o item, com dois botões de página quando o bolso passa de 25 itens; escolher só mostra (a descrição no menu e o cursor na tela do jogo), e quem faz são os botões: **Usar**, **Dar a um Pokémon**, **Resumo** e **Item**. Assim dá para ler a descrição antes de gastar o item. As outras telas que ainda desenham o **CANCELAR** do jogo (escolher Pokémon na campanha e na batalha, o resumo dos golpes e o Fame Checker) têm o botão **Cancelar** que faz a mesma coisa; na troca obrigatória depois de um desmaio (batalha simples, dupla e multi) não há o que cancelar, então a tela de Pokémon sai sem o CANCELAR e sem o botão, e o **FECHAR** da TM Case, da Berry Pouch e das caixas do PC vira o botão **Fechar**. **Caixas do PC com nome e papel de parede**, como o NAME e o WALLPAPER do menu da caixa no FireRed: vendo uma caixa no PC do Bill, **✏️ Nomear caixa** abre uma janela para digitar o nome (até 8 letras, só os caracteres do teclado do jogo; vazio volta para CAIXA n) e **🖼️ Papel de parede** mostra os 16 do jogo num select (Floresta, Cidade, Deserto, Savana, Rochedo, Vulcão, Neve, Caverna, Praia, Fundo do mar, Rio, Céu, Bolinhas, Centro Pokémon, Máquina e Simples): escolher só mostra na caixa, e **Usar este** troca. O nome aparece no topo da caixa, no select das caixas e nas frases do PC, e os dois ficam no save (`pcBoxes`). Enquanto o jogador anda, os controles continuam na tela, todos desativados, e na chegada só voltam ativos os que dá para usar. Embaixo do mapa fica só o que está acontecendo com o jogador, como no jogo: o Pokémon envenenado com o HP, quanto perdeu no caminho e em quantos passos o veneno tira o próximo HP (1 a cada 5 passos), o Surf e o placar da Safari Zone.
- **A conversa move o jogo.** O SlideDex foi feito para movimentar o chat: cada mensagem de verdade num servidor com o bot conta para o jogo de quem mandou, e responder ou mencionar outra pessoa vale o dobro. Para premiar conversa e não flood, conta no máximo uma mensagem a cada 30 segundos, com pelo menos 8 letras (sem contar menções, emojis e links), sem repetir a anterior e sem ser comando. O que ela faz:
  - **Viagem:** cada mensagem encurta a viagem a pé em 15 segundos (30 conversando com alguém), sem nunca pular uma parada.
  - **Ovos:** cada mensagem conta 64 passos para os ovos da equipe (128 conversando com alguém). A cada 256 passos sai um ciclo de cada ovo, como no stepCounter do jogo; o ovo que fica pronto choca no próximo passo dado no jogo, e a mensagem ganha a reação 🥚.
  - **Amizade:** o primeiro da equipe (fora os ovos) ganha +1 de amizade por mensagem (+2 conversando com alguém), até 30 por dia, com o bônus da Soothe Bell e da Luxury Ball. Quando ele passa de 220, a amizade das evoluções do Golbat, Eevee, Pichu, Cleffa, Igglybuff, Togepi e Chansey, a mensagem ganha a reação 💖.
  - **Sequência de dias:** 5 mensagens no dia (horário de Brasília) cumprem a meta e a sequência anda. Cada dia paga de ₽200 a ₽1.000 (cresce até o 9º dia), com Rare Candy a cada 7 dias seguidos e Master Ball a cada 30; pular um dia zera. O bot responde a mensagem da meta sem notificar.
  - **Ranking semanal:** cada mensagem soma pontos na semana do servidor (segunda a domingo, horário de Brasília). Na virada, o pódio com pelo menos 30 pontos ganha ₽10.000 e 3 Rare Candy, ₽5.000 e 2 ou ₽2.500 e 1, e o resultado sai no canal onde o 1º lugar falou por último. O bot confere de hora em hora e paga as semanas que viraram com ele desligado, uma vez só. O placar também está no `.ranking` (categoria Conversa da semana).
  - **Hora do Rush:** quando o servidor junta 40 mensagens que contam, de 3 pessoas ou mais, em meia hora, o bot avisa no canal e por 20 minutos tudo isso vale o dobro, e os Pokémon selvagens do chat aparecem mais. Outra Hora do Rush só 3 horas depois. A Hora do Rush e o selvagem que está esperando ficam guardados no banco e voltam se o bot reiniciar.
  - **Pokémon selvagem no chat:** num canal com pelo menos 2 pessoas conversando nos últimos 10 minutos, a cada 10 a 18 mensagens que contam (5 a 9 na Hora do Rush) aparece um Pokémon selvagem, no máximo um a cada 10 minutos por servidor (3 na Hora do Rush). Ele sai das tabelas de encontro do FireRed (os comuns aparecem mais) e vai embora em 10 minutos. Quem clicar primeiro em **Batalhar** leva ele para o próprio jogo: a mensagem vira a tela do jogo dessa pessoa com o encontro esperando, a batalha é a da campanha (com captura, EXP e Pokédex) e o nível acompanha a equipe dela (1 a 4 abaixo do mais forte, nunca abaixo do nível em que ele aparece no jogo). Quem está viajando tem a viagem parada ali e continua depois. Não dá para pegar no meio de uma batalha, cena ou caminhada, na Safari Zone, na Pokémon Tower nem na Trainer Tower.
  - O `.conversa` mostra a sequência, a amizade de hoje, o placar da semana e quanto falta para a Hora do Rush.
- **Missões do dia e da semana.** Cada jogador tem 3 missões por dia e 3 por semana, sorteadas só para ele (sempre as mesmas no período): capturar Pokémon (de qualquer tipo ou de um tipo do dia), derrotar selvagens, vencer treinadores, evoluir, chegar ao destino de viagens e conversar no chat. O prêmio cai na hora e aparece no fim da batalha, na chegada da viagem ou numa resposta no chat; fechar as 3 do dia paga 3 Ultra Balls e as 3 da semana, 2 Rare Candy. As do dia trocam à meia-noite de Brasília e as da semana na segunda. O `.missoes` mostra o progresso com barras.
- **Pokémon da semana.** Toda semana uma espécie dos selvagens do FireRed (das que aparecem bastante) vira o Pokémon da semana, a mesma para todo mundo: ela aparece 5 vezes mais nos Pokémon selvagens do chat (com o cartão dourado ⭐), e capturar uma cumpre a missão fixa da semana (₽3.000 e uma Rare Candy).
- **Conquistas e títulos.** 21 conquistas saem do que o jogador já fez (Pokédex, insígnias, Hall of Fame, shinies, ovos chocados, sequência de conversa, mensagens, missões cumpridas e tempo de jogo), nunca voltam a trancar e são avisadas na hora e no canal de atividade. Qualquer uma desbloqueada pode virar o título que aparece em cima do cartão de treinador (`.conquistas`).
- **Golpes e itens de campo:** Cut, Flash, Surf, Strength, Rock Smash, Waterfall e Fly, varas de pescar, Bicycle e Cycling Road (nas Routes 16, 17 e 18 o jogador fica sempre montado, como o ForcePlayerOntoBike), Escape Rope, Repel, Itemfinder, VS Seeker, Poké Flute, Silph Scope, Card Key e elevadores. O chão também mexe com o jogador como no jogo: as setas giratórias do Viridian Gym, do Rocket Hideout e do Rocket Warehouse levam até o bloco de parar, o gelo da Icefall Cave faz escorregar até bater em algo, o gelo fino racha e o rachado vira buraco, e a correnteza das Seafoam Islands arrasta quem está surfando.
- **Cães lendários:** depois que o Celio recebe a Sapphire, Entei, Raikou ou Suicune (conforme o inicial) passa a andar pelas rotas de Kanto com a tabela do `roamer.c`. Ele dá um passo pela tabela quando o jogador cruza uma divisa a pé e pula para outro lugar em portas, warps e Fly. Aparece 1 vez em 4 nos encontros do mapa em que está, foge assim que pode e volta com o HP e o status de quando fugiu.
- **Lugares especiais:** Safari Zone (passos, Safari Balls, isca e pedra), Game Corner com os caça-níqueis e o Prize Room, Day Care, fósseis de Cinnabar, os desenhos dos fósseis de Kabutops e Aerodactyl no Museu de Pewter, trocas com NPCs, tutores de golpes (com a tela de equipe do jogo, APTO!, NÃO APTO! ou APRENDIDO no lugar do HP de cada um, como também o "Sem uso." de quem não evolui com a pedra), Move Deleter, Name Rater, a massagem da Daisy, o recorde do Magikarp, o PC de Bill e o do jogador, a avaliação da Pokédex com o diploma, o Hall of Fame, os créditos e o Trainer Fan Club de Saffron, que ganha e perde fãs com o tempo. Nas cavernas, as pedras do Strength caem pelos buracos e abrem barreiras, e nas Seafoam Islands o jogador cai surfando e é levado pelas correntezas até as pedras pararem a água.
- **Sevii Islands:** o Seagallop leva de Vermilion e entre as ilhas, e todos os mapas das sete ilhas estão no jogo. A Day-Care de Four Island cria dois Pokémon: com a compatibilidade da Gen 3 aparece um ovo, que herda 3 IVs dos pais, golpes de ovo, TMs do pai e os golpes que os dois sabem. O ovo choca andando, a cada 256 passos, com a cena do jogo e a pergunta do apelido (o apelido, aqui e na captura, aceita só o que o teclado de nomes do jogo tem: letras com acento, números, espaço e . , ! ? - / ' " … ♂ ♀, então nada de * _ ` ~ | # virando formatação no Discord). O ovo do Togepi do Water Labyrinth também está lá. O resumo, o PC e a equipe mostram o ovo como no FireRed. Em Two Island o Move Maniac relembra golpes de nível em troca de um Big Mushroom ou dois Tiny Mushroom, e em Cape Brink a velha ensina Frenzy Plant, Blast Burn e Hydro Cannon ao Venusaur, Charizard ou Blastoise na frente da equipe com amizade máxima. A Selphy, do Resort Gorgeous, pede um Pokémon que você já viu e cansa de esperar depois de 250 passos. O homem dos adesivos de Four Island conta as entradas no Hall of Fame e os ovos chocados, e a casa da Lorelei ganha um boneco a cada 25 vitórias na Liga.
- **Navel Rock e Birth Island, como na versão de Switch.** Depois de entrar no Hall of Fame, a MysticTicket e a AuroraTicket aparecem sozinhas no bolso de Itens-chave (no GBA só vinham por Mystery Gift). Com o Rainbow Pass, o Seagallop de Vermilion passa a ir às duas ilhas: em Navel Rock, Ho-Oh no topo e Lugia no fundo (nível 70); na Birth Island, o triângulo anda pela ilha a cada toque e, tocado 10 vezes dentro do limite de passos de cada posição (`field_specials.c`), desperta o Deoxys (nível 30, na forma Attack do FireRed).
- **Treinador do e-Reader em Seven Island.** No GBA o adversário vinha de um cartão do e-Reader; aqui é outro jogador do mesmo servidor, sorteado uma vez por dia entre quem tem pelo menos 3 Pokémon. Ele aparece com a equipe de verdade e fala o perfil da Union Room que escreveu no Easy Chat. Você escolhe 3 Pokémon pelo menu e a batalha é 3 contra 3, sem EXP nem dinheiro, como no jogo.
- **Braille.** As inscrições em braille do Ruby Path (Mt. Ember), da Ruin Valley e do Dotted Hole, com o poema da Sapphire Room, aparecem traduzidas na fala, com as linhas do texto original juntas numa mensagem só.
- **Fame Checker.** O item dos Itens-chave guarda o que você descobre sobre 16 pessoas famosas (Prof. Oak, Daisy, os Líderes de Ginásio, a Elite dos Quatro, Bill, Mr. Fuji e Giovanni): cada placa, revista ou NPC que fala de alguém libera um dos 6 fatos daquela pessoa, e quem você ainda não conheceu aparece como sombra. A tela é a do FireRed, com a lista, os ícones de quem contou cada fato, o lugar e o retrato. Com os 6 fatos descobertos, a pessoa deixa uma mensagem para você. Abra pela mochila ou com `.usar fame checker`, com a pessoa e o fato nos selects e os botões Ver a pessoa, Todos os fatos e Mochila.
- **Pokédex do jogo.** Só abre depois que o Prof. Oak entrega a Pokédex (na volta do Oak's Parcel, FLAG_SYS_POKEDEX_GET); antes disso o `.pokedex` avisa onde conseguir e o cartão de treinador não mostra a linha da Pokédex. Índice com vistos e capturados, ordem numérica, A a Z, por tipo, mais leves e menores, os 9 habitats do FireRed em páginas e a página de cada espécie com foto, categoria, altura, peso, pegada e o texto da Pokédex. A espécie fica vista ao aparecer na batalha e capturada ao entrar no time.
- **National Dex.** Depois do Hall of Fame, com 60 capturados de Kanto e One Island no mapa, o Prof. Oak atualiza a Pokédex: o índice ganha a ordem numérica nacional e o contador de Kanto e Nacional, e as buscas e os habitats vão até o nº 386. Antes disso, como no FireRed, nenhuma evolução para fora de Kanto acontece (Crobat, Blissey, Steelix, Scizor, Bellossom, Espeon…), Ovo e Pokémon de fora de Kanto não entram nem saem nas trocas, o resumo e o Hall of Fame mostram "???" no número, e o cartão de treinador conta só os de Kanto.
- **Trainer Tower e Cerulean Cave.** Na Trainer Tower de Seven Island a recepcionista liga o relógio e você sobe os 8 andares no desafio Simples, Dupla, Eliminatória ou Mista, com os 32 andares e as falas (traduzidas) do trainer_tower_sets.c. Os treinadores mudam de lugar e o andar muda de layout conforme o desafio, a equipe deles vem no nível mais alto da sua, e as batalhas não dão dinheiro nem EXP; perdendo, a equipe é curada e você volta à recepção. No terraço o dono entrega o prêmio do desafio (Up-Grade, Dragon Scale, Metal Coat ou King's Rock) uma vez, para o relógio e grava o recorde no quadro de tempos da recepção. A Cerulean Cave abre quando o Celio liga a máquina da One Island, com o Mewtwo nível 70 no B1F.
- **Cable Club.** O 2º andar dos Centros Pokémon está no jogo: depois da Pokédex a Teala mostra o andar na primeira visita, e a atendente do Direct Corner leva ao Trade Center. Em vez do cabo do Game Link, você escolhe outro treinador do servidor num menu e o convite de troca aparece no canal (as mesmas regras do `.troca`). O Colosseum faz Batalha Simples e Dupla (a equipe inteira) e Multi 2 contra 2 (3 Pokémon de cada, escolhendo o parceiro e depois os 2 adversários): a sala abre no canal, cada um confirma, e a batalha roda com a cena do GBA para todos, a equipe entra curada e volta como estava, sem itens, EXP nem dinheiro. A Union Room (a atendente do meio) é uma sala de verdade: quem do servidor estiver lá aparece no mapa com o nome em cima, e um menu deixa escolher um deles para trocar ou desafiar para uma Batalha Simples ou Dupla; a porta de baixo volta para o 2º andar. A moça do Centro Pokémon de Pewter pede o seu perfil (Easy Chat): você escreve 4 palavras numa janela, ela comenta, e o perfil aparece embaixo do seu nome no menu da Union Room.
- **Minijogos sem fio.** O homem da casa de Cerulean ao lado da loja de bicicletas dá o Powder Jar e troca Berry Powder por Energy Powder, Energy Root, Heal Powder, Revival Herb, as vitaminas e PP Up, com a janela do pó na tela; no quadro da casa ficam os recordes de velocidade do Berry Crush. Com o Powder Jar, o Direct Corner oferece o **Berry Crush** (2 a 5 treinadores): cada um escolhe uma Berry da mochila, todos apertam **Esmagar!** juntos e cada um ganha o pó com a maciez calculada como no `berry_crush.c`; a sala mostra a tela do FireRed com a tampa do esmagador descendo no pote, a moldura colorida do nome de cada um, os impactos de quem apertou (maiores quando apertam juntos), o pó brilhando e o cronômetro. No Joyful Game Corner de Two Island, depois de achar a Lostelle, o pai dela abre o **Pokémon Jump** (2 a 5, com os 100 Pokémon pequenos que sabem pular: aperte **Pular!** quando a corda chega, cedo ou tarde o jogo acaba, pular junto dá bônus e com 5000 pontos todos ganham Berries; a sala mostra a tela do FireRed com os dois Venusaur balançando o cipó, os Pokémon pulando, os pontos e as faixas de bônus LEGAL, IRADO, GENIAL e EXCELENTE com as estrelas) e o **Dodrio Berry Picking** (3 a 5, cada Dodrio alcança 3 colunas: escolha a cabeça pronta e pegue as Berries azuis, verdes e douradas; 10 Berries no chão acabam o jogo e o maior placar com 3000+ ganha uma Berry; a sala mostra a tela do FireRed com a árvore se abrindo conforme o número de jogadores, as Berries caindo, cada Dodrio com a cabeça pronta esticada e o nome embaixo, e a barra de status ficando cinza e vermelha). O líder chama os outros treinadores num menu, a sala abre no canal e o jogo roda na mensagem; os recordes ficam nos quadros do Joyful Game Corner. As salas e as trocas ficam guardadas no banco: se o bot reiniciar, a sala volta para a espera na mesma mensagem (no Berry Crush a Berry usada volta para a mochila) e os botões da troca continuam valendo.
- **Batalhas por turnos com o motor da Gen 3:** ordem de turno, dano, críticos, status, clima, habilidades, itens segurados, golpes de vários turnos, EXP, EVs, evolução e golpes novos. Selvagens, treinadores, batalhas duplas e a Batalha Multi 2v2 entre jogadores. A batalha fica salva no banco e sobrevive a reinícios.
- **Captura de verdade:** a fórmula da Gen 3, os balanços da Poké Ball e as bolas especiais.
- **O RNG do FireRed:** cada jogador tem o seu `gRngValue`, o LCG de 32 bits do jogo (`seed * 0x41C64E6D + 0x6073`, `Random()` com os 16 bits de cima). Ele nasce de uma seed de 16 bits, anda um passo por quadro de tempo real (59,73 por segundo, como o `Random()` do VBlank) e é dele que saem os encontros, a natureza e o PID pelo método 1, os IVs, o shiny pelo ID/SID, o item selvagem, os ovos, os caça-níqueis e a batalha inteira, que devolve o estado no fim.
- **Telas do jogo desenhadas a cada passo:** batalha com animações dos golpes, mochila, TM Case e Berry Pouch, equipe, resumo, PC, Poké Mart, cartão de treinador, Teachy TV, caça-níqueis e Pokédex, montadas a partir dos tiles, paletas e tilemaps dos decomps, com a fonte do jogo (incluindo o til de "ã" e "õ", montado a partir do "ñ").
- **Trocas entre jogadores** como no Trade Center do Centro Pokémon.
- **Cadastro como no jogo:** menino ou menina e o relógio de parede do Emerald para acertar a hora, que conta como o RTC do cartucho.
- **Dados completos da Gen 3:** 386 espécies, 354 golpes e todos os itens, com dados conferidos contra os decomps.

## Capturas de tela

<table>
  <tr>
    <td align="center"><img src="docs/images/batalha-frlg.png" width="360" alt="Batalha no FireRed"><br><sub>Batalha (FireRed/LeafGreen)</sub></td>
    <td align="center"><img src="docs/images/batalha-emerald.png" width="360" alt="Batalha no Emerald"><br><sub>Batalha (Emerald)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/captura-frlg.png" width="360" alt="Poké Ball balançando"><br><sub>Captura</sub></td>
    <td align="center"><img src="docs/images/equipe-frlg.png" width="360" alt="Tela de equipe do FireRed"><br><sub>Equipe (FireRed/LeafGreen)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/tm-case-frlg.png" width="360" alt="TM Case do FireRed"><br><sub>TM Case (FireRed/LeafGreen)</sub></td>
    <td align="center"><img src="docs/images/mochila-emerald.png" width="360" alt="Mochila do Emerald"><br><sub>Mochila (Emerald)</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/images/equipe-emerald.png" width="360" alt="Tela de equipe do Emerald"><br><sub>Equipe (Emerald)</sub></td>
    <td align="center"><img src="docs/images/relogio-emerald.png" width="360" alt="Relógio de parede do Emerald"><br><sub>Cadastro: relógio do Emerald</sub></td>
  </tr>
</table>

## Comandos

O prefixo padrão é `.` e pode ser trocado em `DISCORD_BOT_PREFIX`. Os nomes entre parênteses são atalhos.

### Jogo

| Comando | O que faz |
|:--|:--|
| `.jogar` (`play`, `jogo`, `mapa`) | Abre o jogo no mapa onde você está, com o menu para andar, falar, examinar e usar itens e golpes de campo. |
| `.viagem` (`viajar`, `trajeto`, `rota`) | Mostra a viagem como um trajeto do Google Maps: o mapa com o caminho que falta (desenhado pelo site a partir dos blocos de Kanto, com o seu personagem, o destino e os treinadores que veem o caminho), passos dados e os que faltam, a chegada, o que tem no caminho, a fila e os botões Atualizar, Continuar e Cancelar. Sem viagem, leva ao mapa do site e ao menu Viajar. |
| `.batalha` (`battle`, `b`) | Mostra de novo a batalha em andamento. |

### Treinador

| Comando | O que faz |
|:--|:--|
| `.cadastro` (`iniciar`, `start`) | Cria o treinador como no jogo: menino ou menina e o acerto do relógio. |
| `.perfil [@usuário]` (`treinador`, `card`) | Cartão de treinador com ID, dinheiro, Pokédex, tempo de jogo, insígnias e estrelas. O tempo de jogo é o tempo usando o bot: conta direto enquanto você joga, mesmo lendo ou esperando a caminhada, e só para depois de 5 minutos sem nenhum clique ou comando. Quem já jogava antes desse relógio recebeu, uma vez, o tempo estimado pelo ponto da campanha (cidades, insígnias e Hall of Fame). |
| `.relogio` (`hora`, `clock`) | Mostra o relógio do jogo. |
| `.missoes` (`missões`, `tarefas`, `quests`) | As 3 missões do dia e as 3 da semana com o progresso e os prêmios, o bônus de fechar todas e o Pokémon da semana. |
| `.conquistas` (`titulo`, `títulos`) | As conquistas desbloqueadas (com a data) e as que faltam, com o menu para escolher o título do cartão de treinador. |
| `.conversa` (`chat`, `papo`, `sequencia`) | O que a conversa no chat já fez pelo seu jogo: a sequência de dias com o próximo prêmio, a amizade dada hoje ao primeiro da equipe, o placar da semana neste servidor (com o pódio e os prêmios) e a Hora do Rush (ativa ou quanto falta). |
| `.ranking [categoria]` (`rank`, `top`) | Ranking dos treinadores do servidor em uma tela no estilo do FireRed: os três primeiros no palco do Hall of Fame, em pedestais de ouro, prata e bronze, a lista com as outras posições e uma faixa com a sua colocação. As categorias são Pokédex, Insígnias, Hall of Fame (quem virou Campeão com menos tempo de jogo), Shinies, Dinheiro, Tempo de jogo, Passos andados (cada passo a pé, de Bicycle, surfando e nas viagens, contado a partir desta versão), Pokémon Jump, Dodrio Berry Picking, Berry Crush e Conversa da semana (os pontos de conversa deste servidor), com a categoria no select e os botões de página anterior e próxima. |

### Pokémon

| Comando | O que faz |
|:--|:--|
| `.pokedex [número ou nome]` (`dex`) | Depois que o Prof. Oak entrega a Pokédex, abre ela na tela do jogo: índice com vistos e capturados, listas, habitats e a página de cada espécie (com os números dos seus Pokémon daquela espécie). `.dex pikachu` abre direto a página. |
| `.info [número\|ultimo]` (`i`) | Resumo do jogo: dados, atributos, golpes e o resto das páginas, todo em português: os rótulos que o FireRed e o Emerald trazem desenhados em inglês (NAME, TYPE, ATTACK, PROFILE, STATS…) e os ícones de tipo e de concurso são redesenhados com a fonte do jogo (NOME, TIPO, ATAQUE, PERFIL, ATRIBUTOS, FOGO, BELEZA…), e natureza, habilidade e descrição dos golpes vêm traduzidas. |
| `.pokemon [lider <número>]` (`equipe`, `party`, `time`) | Tela de equipe do jogo (o POKéMON do menu): o Pokémon no select e **Resumo** e **Item** nos botões. Para guardar ou tirar do PC, use o PC do Centro Pokémon no jogo. |
| `.troca @treinador` (`trocar`, `trade`) | Troca um Pokémon da equipe com outro treinador. |

### Mochila

| Comando | O que faz |
|:--|:--|
| `.mochila [itens\|bolas\|tm\|berries\|chave]` (`bolsa`, `bag`) | Mochila do jogo: o bolso e o item nos selects, a descrição antes, e **Usar** ou **Dar a um Pokémon** nos botões. `.mochila usar <item> [posição]` (também `.bolsa usar`, `.bag use`) usa direto. |
| `.usar <item> [posição]` (`use`) | O mesmo que `.mochila usar`: curas, vitaminas, Rare Candy, pedras de evolução, TMs e HMs, Repel, Teachy TV e Fame Checker. Na TM ou HM, a tela de equipe mostra APTO!, NÃO APTO! ou APRENDIDO e o botão é **Ensinar**; com 4 golpes você escolhe qual esquecer. A HM não se gasta, e a TM sai da mochila só quando o golpe é aprendido (`.usar hm01`). |

### Geral

| Comando | O que faz |
|:--|:--|
| `.site` (`website`, `link`) | Link do site com o mapa, a Pokédex e o guia. |
| `.ajuda [comando]` (`help`, `comandos`) | Lista os comandos ou explica um. |
| `.adm ver\|item\|dinheiro\|pokemon\|curar\|memoria\|backup\|erros ...` | Ferramentas do dono do bot (fora da ajuda). `.adm memoria` mostra a RAM em uso; perto de 80% do limite o bot avisa os donos por mensagem direta (no máximo 1 vez por hora). `.adm backup` faz um backup dos saves na hora e manda na DM de quem pediu. `.adm erros` faz o canal onde foi usado receber os avisos e erros do bot, juntos a cada 15 segundos (repetidos viram ×N), e `.adm erros off` desliga. |

## Como rodar

**Requisitos:** Node.js 22.12 ou mais novo e um bot no [Discord Developer Portal](https://discord.com/developers/applications) com o **Message Content Intent** ligado.

```bash
git clone https://github.com/slidedex-team/slidedex.git
cd slidedex
npm install
npm run assets               # baixa e monta os gráficos do jogo (uma vez só)
cp .env.example .env.local   # preencha DISCORD_BOT_TOKEN e DISCORD_CLIENT_ID
npm run dev
```

O banco SQLite é criado em `storage/` e as migrações rodam sozinhas ao iniciar. Todo dia às 4h de Brasília (e ao ligar, se o último tiver mais de um dia) o bot copia o banco inteiro para `storage/backups` (ficam os 7 últimos) e manda a cópia compactada por DM aos donos, fora da hospedagem. Para restaurar: desligue o bot, descompacte o `.db.gz` no lugar de `storage/slidedex.db` e apague os arquivos `-wal` e `-shm`. Os emojis ficam todos nos **app emojis** do próprio bot (nada de servidor de emojis): num bot novo, rode `npm run assets` e depois `npm run emojis:setup`. Ao ligar, o bot lê os app emojis dele pelo nome, então funciona mesmo com o `emojis.json` vindo de outro app. Os dados de jogo (`data/generated`) já vêm no repositório.

> [!NOTE]
> **Por que os gráficos não estão no repositório?** Sprites, cenários, mochila, tela de equipe e relógio são arte da Nintendo/Game Freak, então o repositório não redistribui esses arquivos. O `npm run assets` baixa tudo direto das fontes públicas ([pret](https://github.com/pret), em commits fixos, e [PokeAPI/sprites](https://github.com/PokeAPI/sprites)) e monta a pasta `assets/` na sua máquina. Leva alguns minutos na primeira vez; depois fica em cache. Sem essa pasta o bot ainda funciona, mas responde só com texto.

### Variáveis de ambiente

| Variável | Descrição |
|:--|:--|
| `DISCORD_BOT_TOKEN` | Token do bot. |
| `DISCORD_CLIENT_ID` | ID da aplicação. |
| `DISCORD_BOT_PREFIX` | Prefixo dos comandos (padrão `.`). |
| `DISCORD_GUILD_ID` | Servidor de desenvolvimento (opcional). |
| `DATABASE_URL` | Banco libSQL/SQLite (padrão `file:storage/slidedex.db`). |
| `BOT_OWNER_IDS` | IDs extras com permissão de dono, separados por vírgula. O dono do app no Developer Portal já entra sozinho. |
| `LOG_LEVEL` | `debug`, `info`, `warn` ou `error`. |
| `MEMORY_LIMIT_MB` | Limite de RAM do plano (padrão 1024, o `MEMORY` do `squarecloud.app`), usado no aviso de memória. |
| `LOG_CHANNEL_ID` | Canal do Discord da atividade dos jogadores (padrão: o logdex do servidor oficial): novo treinador, capturas (shiny e lendários em destaque), Pokémon recebidos, ovos chocados, evoluções, insígnias, Hall of Fame, trocas, minijogos, vitórias contra o rival, a Elite Four, o Campeão, a Team Rocket e o treinador do e-Reader, toda derrota para treinador (inclusive na Trainer Tower), quem apagou contra Pokémon selvagem, shiny e lendários selvagens (quando aparecem e como acabou se não foram capturados), o resultado das batalhas entre jogadores e os itens-chave e HMs recebidos pela primeira vez, com o emoji de cada coisa (o Pokémon, o item, a insígnia, o sprite do treinador ou do líder, o do jogador no cadastro e o Centro Pokémon), em lotes a cada 5 segundos e sem pingar ninguém. Vazio desliga. |
| `SITE_URL` / `SITE_SYNC_TOKEN` | Endereço do site e o token que o bot usa para mandar as posições dos jogadores e buscar os pedidos de viagem feitos no site (opcional). |
| `DISCORD_CLIENT_SECRET` / `SITE_SESSION_SECRET` | Login com Discord no site (só no processo do site). |

### Scripts

| Script | O que faz |
|:--|:--|
| `npm run dev` | Sobe o bot com reload a cada arquivo salvo. |
| `npm run bot` | Sobe o bot sem reload. |
| `npm run site` | Sobe o site (mapa, Pokédex e guia). |
| `npm run build` / `npm start` | Compila para `dist/` e roda. |
| `npm run typecheck` | Checa os tipos de `src/` e `tools/`. |
| `npm test` | Roda os testes (`node:test`). |
| `npm run assets` | Gera a pasta `assets/` (sprites, batalha, mochila, equipe, resumo e relógio) a partir dos decomps e da PokeAPI. Os gráficos do mapa, PC, loja, troca, caça-níqueis, Teachy TV e Pokédex saem com `tsx tools/scraper/cli.ts <overworld\|pc\|shop\|trade\|slots\|teachy-tv\|pokedex>`. |
| `npm run scrape` | Regera os dados de jogo e todos os gráficos. |
| `npm run scrape:data` | Dados da Gen 3 (PokéAPI + decomps). `--decomp-ref <sha>` fixa a versão dos decomps. |
| `npm run scrape:sprites` | Sprites da Gen 3 (`--range 1-151`, `--force`, `--no-animated`). |
| `npm run scrape:battle` / `scrape:battle-anim` | Gráficos de batalha e as animações dos golpes extraídos dos decomps. |
| `npm run emojis:setup` | Gera todos os emojis do bot a partir dos gráficos do jogo e deixa os **app emojis** do bot iguais a eles: Pokémon (ícone do menu), itens (ícone da mochila do FireRed, um disco por tipo para as TMs e HMs), tipos, categorias de concurso e problemas de status (as etiquetas do jogo escritas em português), barra de HP, personagens, prédios e as 8 insígnias de Kanto. Cria os que faltam, troca só os que mudaram (compara os pixels com os do Discord) e escreve `data/generated/emojis.json`. `--only pokemon,items,labels,hp,overworld` faz só esses grupos, `--dry-run` mostra o que mudaria sem enviar, `--preview <pasta>` salva os PNGs e `--prune` apaga app emojis que não são mais usados. Precisa da pasta `assets/` (`npm run assets`) e do token no `.env.local`. |
| `npm run translations:check` | Mostra a cobertura das traduções pt-BR. |
| `npm run db:generate` | Gera a migração SQL depois de mudar `src/db/schema.ts`. |

## Arquitetura

```mermaid
flowchart LR
  subgraph Discord
    MSG[Mensagens com prefixo]
    BTN[Botões e menus]
  end
  subgraph Bot["src/core"]
    CMD[Registro de comandos]
    INT[Roteador de interações]
  end
  subgraph Modules["src/modules"]
    SVC[Serviços: campanha, batalha, multi, Pokédex, loja, cadastro]
    UI[Components V2]
    RENDER[Renderizadores: mapa, batalha, mochila, equipe, PC, Pokédex]
  end
  subgraph Domain["src/domain (regras puras da Gen 3)"]
    ENGINE[Motor de batalha]
    MON[Pokémon, stats, evolução, itens]
  end
  DB[(SQLite via Drizzle)]
  DATA[(data/generated + assets)]
  MSG --> CMD --> SVC
  BTN --> INT --> SVC
  SVC --> ENGINE
  SVC --> MON
  SVC --> DB
  SVC --> UI
  SVC --> RENDER
  RENDER --> DATA
  ENGINE --> DATA
```

| Pasta | Conteúdo |
|:--|:--|
| `src/core` | Cliente, logger, registro de comandos, eventos e roteamento de botões e modais. |
| `src/commands` | Comandos por prefixo, agrupados por tema (jogo, treinador, pokémon, batalha, mochila, troca, geral, admin). |
| `src/domain` | Regras puras da Gen 3, sem Discord: personality value, stats, naturezas, captura, evolução, itens e o motor de batalha (simples, dupla e multi). |
| `src/db` | Schema Drizzle, cliente libSQL e repositórios (treinadores, Pokémon, mochila, batalhas, campanha, Pokédex e conversa). As migrações ficam em `drizzle/`. |
| `src/modules` | Serviços e apresentação: campanha (mapas, scripts e campo), batalhas, Pokédex, mochila, equipe, loja, cadastro, emojis, i18n e os renderizadores de imagem. |
| `src/modules/chat` | A conversa como motor: as regras puras (dia e semana de Brasília, sequência, ovos, amizade, Hora do Rush, selvagem do chat e pódio), o motor que roda a cada mensagem e o Pokémon selvagem do chat. |
| `src/modules/missions` | Missões do dia e da semana, o Pokémon da semana e as conquistas: as regras puras e o serviço que soma cada acontecimento do jogo. |
| `src/site` | O site: mapa de Kanto em blocos, Pokédex, golpes, itens, guia e login com Discord. |
| `tools/scraper` | Pipeline de dados e gráficos (PokéAPI com cache e decomps). |
| `tools/discord` | Scripts que falam com a API do Discord (emojis). |
| `data/generated` | Dados da Gen 3 em JSON, os scripts e mapas da campanha, a ordem por tipo e os habitats da Pokédex e os manifestos de assets. |
| `data/translations/pt-BR` | Textos traduzidos (Pokédex, golpes, itens, habilidades, efeitos). |
| `assets` | Sprites e gráficos do jogo, gerados por `npm run assets` (fora do git). |

## Fidelidade aos jogos

A regra do projeto é simples: se o jogo faz de um jeito, o bot faz igual. Cada regra é tirada do código dos decomps (pokefirered `ce6406d`, pokeemerald `6794a61`), e o código cita a função ou tabela de origem.

- **Dados:** `gSpeciesInfo`, `gBattleMoves`, `gItems`, `gEvolutionTable`, `gLevelUpLearnsets` e `gTypeEffectiveness` são lidos direto dos decomps. A PokéAPI fornece nomes, textos e learnsets, com os campos `past_*` aplicados para voltar aos valores da Gen 3. Quando as fontes discordam, vale o decomp, e a divergência vai para `validation-report.json`.
- **Batalha:** ordem de turno de `GetWhoStrikesFirst`, dano de `CalculateBaseDamage` com a ordem de arredondamento do jogo, a tabela de tipos na ordem original e os efeitos de golpe por `EFFECT_*`. Na dupla valem as regras de alvo de `GetMoveTarget`, o dano dividido em golpes de área e as telas reduzindo 2×(x/3).
- **Diferenças entre versões:** perda de dinheiro ao desmaiar (FRLG: nível mais alto × multiplicador; Emerald: metade), Amulet Coin, tabelas de Pickup e as habilidades de encontro que só existem no Emerald.
- **Gráficos:** o renderizador lê os tiles 4bpp, as paletas JASC e os tilemaps do GBA e monta a tela de 240×160 nas mesmas posições do jogo. A fonte do jogo é usada nos textos.
- **Personality value:** gênero, shiny, natureza e letra do Unown saem do PV com as fórmulas da Gen 3.

## Dados e assets

| Arquivo | Conteúdo |
|:--|:--|
| `species.json` | 386 espécies: tipos, stats, EVs, habilidades, captura, exp, gênero, ovos, itens segurados, Pokédex e formas. |
| `moves.json` | 354 golpes: tipo, poder, precisão, PP, prioridade, efeito do motor, alvo e flags. |
| `items.json` | Itens com índice da Gen 3, preço, bolso e hold effect. |
| `learnsets.json` | Level-up na ordem do jogo, TM/HM, ovo e tutor, por versão. |
| `evolutions.json` | Métodos de evolução da Gen 3, incluindo Shedinja e a Beleza do Feebas. |
| `type-chart.json` | Tabela de tipos na ordem do jogo. |

Os sprites vêm de [PokeAPI/sprites](https://github.com/PokeAPI/sprites) (`generation-iii`), com as versões FRLG, RS e Emerald (incluindo os animados do Emerald, convertidos para GIF). Os gráficos de batalha (simples e dupla), mapa, mochila, equipe, resumo, PC, Teachy TV, Pokédex e relógio são extraídos dos decomps pelos scripts de `tools/scraper`. Nada disso fica no repositório: tudo é gerado localmente pelo `npm run assets`.

## Traduções (pt-BR)

Os textos que o jogador lê ficam em `data/translations/pt-BR/`. Cada entrada guarda o `en` original e o `pt`. Se o texto em inglês mudar numa raspagem nova, o bot volta a mostrar o inglês até a tradução ser atualizada. O padrão de termos está em [`GLOSSARY.md`](data/translations/pt-BR/GLOSSARY.md).

As telas desenhadas também saem em português. O texto em inglês que vem pintado nos gráficos do FireRed e do Emerald é apagado e escrito de novo na hora de carregar, com a fonte e as cores do jogo (`src/modules/battle-render/localize.ts` e `relabel.ts`):

- **Batalha e equipe:** "Lv" vira "Nv", a etiqueta "HP" vira "PS" e os selos de status viram ENV, PAR, DOR, CON, QUE e DES.
- **Cartão de treinador:** CARTÃO DE TREINADOR, INSÍGNIAS e TREINADOR: nas duas versões.
- **Resumo:** as pílulas e faixas (NOME, TIPO, ATAQUE, PERFIL, HABILIDADE, ATRIBUTOS, GOLPES, EFEITO, DESCRIÇÃO…), os ícones de tipo (FOGO, ÁGUA…) e de concurso (ESTILO, BELEZA, FOFURA, ESPERT, FORÇA) e as descrições dos efeitos de concurso.
- **PC:** DADOS, EQUIPE, FECHAR e VOLTAR. **Troca:** Nv. **Caça-níqueis:** FICHAS e GANHO. **Pokédex:** os ícones de tipo da lista. **Créditos e Teachy TV:** FIM.

## Roadmap

- [x] Captura e batalha selvagem com o motor da Gen 3
- [x] Telas de batalha, mochila, TM Case, Berry Pouch, equipe, resumo e relógio desenhadas a partir dos decomps
- [x] Cadastro com gênero e relógio do Emerald
- [x] Motor de batalha dupla e multi, Batalha Multi 2v2 entre jogadores
- [x] Campanha do FireRed: mapas de Kanto, scripts, treinadores, ginásios e Liga
- [x] Golpes e itens de campo, Safari Zone, Game Corner, Teachy TV e PC
- [x] Trocas entre jogadores e animações de batalha
- [x] Pokédex do jogo com vistos, capturados, listas e habitats
- [x] Move Deleter, Name Rater, avaliação da Pokédex do Prof. Oak e diploma
- [x] Hall of Fame e créditos
- [x] Victory Road com os botões de pedra e Seafoam Islands com as correntezas e os buracos
- [x] Trainer Fan Club de Saffron
- [x] Sevii Islands: mapas, Seagallop, Day-Care de Four Island, ovos e a cena de chocar
- [x] Move Relearner de Two Island e tutor de Cape Brink
- [x] Pisos giratórios e o gelo da Icefall Cave
- [x] Cães lendários: Entei, Raikou ou Suicune andando por Kanto depois do Celio
- [x] National Dex com o Prof. Oak, a ordem nacional e as travas de evolução e troca
- [x] Trainer Tower de Seven Island e Cerulean Cave com o Mewtwo
- [x] 2º andar dos Centros Pokémon com a Teala e o Trade Center do Cable Club (troca com outro jogador do servidor)
- [x] Colosseum do Cable Club (batalhas simples, dupla e multi entre jogadores)
- [x] Union Room (os jogadores do servidor na sala, com troca e batalha)
- [x] Fósseis do Museu de Pewter, bicicleta forçada na Cycling Road e o perfil do Easy Chat
- [x] Berry Powder com a troca de Cerulean, Berry Crush, Pokémon Jump e Dodrio Berry Picking

## Aviso legal

O SlideDex é um projeto de fãs, sem fins lucrativos e **sem nenhuma ligação** com a Nintendo, a Game Freak, a Creatures Inc. ou The Pokémon Company. Pokémon e todos os nomes, personagens e gráficos relacionados são marcas e propriedade dos seus respectivos donos. O repositório não distribui sprites nem gráficos dos jogos: eles são gerados na máquina de quem roda o bot, a partir dos projetos de decompilação da comunidade [pret](https://github.com/pret) e da [PokeAPI](https://github.com/PokeAPI/sprites). As imagens em `docs/images` são capturas de tela do bot, usadas só para ilustrar o projeto.

## Créditos

- [pret/pokefirered](https://github.com/pret/pokefirered) e [pret/pokeemerald](https://github.com/pret/pokeemerald), a fonte das regras, dos dados e dos gráficos.
- [PokéAPI](https://pokeapi.co/) e [PokeAPI/sprites](https://github.com/PokeAPI/sprites), pelos nomes, textos e sprites.
- [discord.js](https://discord.js.org/), [Drizzle ORM](https://orm.drizzle.team/), [libSQL](https://github.com/tursodatabase/libsql) e [sharp](https://sharp.pixelplumbing.com/).

<div align="center">
<sub>Feito com carinho por <a href="https://github.com/slidedex-team">slidedex-team</a>.</sub>
</div>
