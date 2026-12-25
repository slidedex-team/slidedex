# Telas e menus

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

As telas do jogo são desenhadas a cada passo a partir dos tiles, paletas e tilemaps dos decomps, com a fonte do jogo, e mostradas com os **Components V2** do Discord.

## Como a interface funciona

- Os comandos usam prefixo (padrão `.`) e as telas usam Components V2: containers, galerias, botões e menus de seleção, sem embeds.
- Avisos e erros só de texto ("Isso não é seu", "Comece sua jornada") saem como mensagem normal, sem container.
- Toda lista de opções do jogo é um select: mochila, equipe, loja, PC, Pokédex, Fame Checker, Teachy TV, ranking, escolhas dos NPCs e a equipe na batalha.
- Escolher no select só mostra o item ou o Pokémon com a descrição (e o cursor na tela do jogo); a ação fica num botão embaixo (**Usar**, **Comprar**, **Levar para a equipe**, **Assistir**...). Assim dá para ler a descrição antes de gastar o item.
- Listas com mais de 25 opções (o máximo de um select no Discord) ganham os botões de página anterior e próxima. Nas que escolhem na hora, como **Para onde ir? O que fazer?**, a última opção é **Ver mais…**, que abre o resto no mesmo select.
- Não há setas ▲▼ para mover cursor, nem botão B ou Cancelar: quem sai de uma tela é um botão com o destino (**Mochila**, **Menu do PC**, **Voltar**...).

### Sem botões do GBA

- As imagens não desenham o **CANCELAR** nem as dicas de botão do jogo (A, B, L, R, START, SELECT e o direcional): as barras que só tinham dicas ficam vazias na cor delas.
- A lista termina no último item, e quem sai ou volta são os botões da mensagem (**Voltar**, **Mochila**, **Menu do PC**, **Desligar**...).
- Os textos também: diálogos, a Ajuda do jogo, a Teachy TV e os minijogos falam dos botões e menus do Discord, nunca de apertar um botão do Game Boy.

## Emojis

- Todo nome de Pokémon em negrito vem com o emoji dele.
- Os itens e as insígnias nas falas também, como a **Thunder Badge** com o ícone do estojo, inclusive nas falas dos treinadores na batalha (mais em [Registro da batalha](batalha.md#registro-da-batalha)).
- Quem fala nos diálogos aparece com o próprio sprite do mapa como emoji: Prof. Oak, Mamãe, Enfermeira, atendentes, líderes, Elite dos Quatro, recrutas Rocket e os outros 75 personagens.
- As portas e o título do lugar mostram o prédio recortado do mapa: Centro Pokémon, Poké Mart, Ginásio, casas e o laboratório.
- Os emojis ficam nos app emojis do próprio bot (veja [Configuração](configuracao.md#emojis)).

## Telas desenhadas

- Batalha (com as animações dos golpes), mochila, TM Case e Berry Pouch, equipe, resumo, PC, Poké Mart, Cartão de Treinador, Teachy TV, caça-níqueis e Pokédex.
- Montadas a partir dos tiles, paletas e tilemaps dos decomps, com a fonte do jogo, incluindo o til de "ã" e "õ", montado a partir do "ñ".
- O texto em inglês pintado nos gráficos é redesenhado em português (veja [Traduções](traducoes.md#telas-desenhadas)).

## Mochila

- Vale para a mochila do `.mochila`, a da batalha e a do Item de um Pokémon, e para as telas de usar e de dar item.
- Um select escolhe o bolso (Itens, Itens-chave, Poké Balls, TM Case e Berry Pouch) e outro o item, com dois botões de página quando o bolso passa de 25 itens.
- Quem faz são os botões: **Usar**, **Dar a um Pokémon**, **Resumo** e **Item**.
- `.mochila usar <item> [posição na equipe]` usa direto: curas, vitaminas, Rare Candy, pedras de evolução, TMs e HMs, Repel, Teachy TV e Fame Checker.
- Na TM ou HM, a tela de equipe mostra APTO!, NÃO APTO! ou APRENDIDO e o botão é **Ensinar**; com 4 golpes você escolhe qual esquecer. A HM não se gasta, e a TM sai da mochila só quando o golpe é aprendido (`.mochila usar hm01`).

## Equipe e resumo

- O `.equipe` é a tela de equipe do jogo (o POKéMON do menu): o Pokémon no select e **Resumo** e **Item** nos botões.
- Pela posição na equipe (1 a 6): `.equipe info 2` abre o resumo, `.equipe lider 3` põe em primeiro, `.equipe posicao 1 2` troca dois de lugar e `.equipe item 1` abre o Item. Mudar a ordem não vale na batalha, no Cable Club, no meio de algo no `.jogar` nem com a viagem andando.
- Para guardar ou tirar do PC, use o PC do Centro Pokémon no jogo.
- O `.equipe info <posição>` mostra o resumo do jogo (dados, atributos, golpes e o resto das páginas), todo em português; natureza, habilidade e descrição dos golpes vêm traduzidas.

## Poké Mart

- Comprar e vender, com o preço e a descrição no menu e **Comprar**/**Vender** e **Sair da loja** embaixo.
- Vender abre a mochila do jogo, com a caixa de dinheiro, o bolso num select e o item e a descrição no outro.
- Além de ×1, ×5 e ×10, **✏️ Outra quantidade…** abre uma janela para digitar quanto comprar (até 99 por compra, como no jogo, ou o que o dinheiro paga) ou vender (até tudo o que você tem).

## PC

### Itens do PC

- Retirar e guardar na mesma tela, com **Dar a um Pokémon** e **Menu do PC**.
- Escolhido o item, abre a janela RETIRAR/DAR (sem o CANCELAR do jogo) e depois a quantidade ou o Pokémon.

### Pokémon do PC

No PC do Bill, com o Pokémon escolhido (da caixa ou da equipe):

- **Guardar no PC**, **Levar para a equipe** e **Mover** (para outra vaga, caixa ou a equipe; com alguém lá, os dois trocam de lugar).
- **📋 Resumo** abre o resumo do jogo, com o anterior e o próximo da mesma caixa (ou da equipe) e **Voltar ao PC**.
- **👋 Soltar** pergunta antes, e o Pokémon vai embora de vez, com o item que segura. Como no FireRed, não saem o último que luta na equipe, um ovo nem quem segura uma carta, e o único que sabe Surf ou Dive volta.

### Caixas com nome e papel de parede

Como o NAME e o WALLPAPER do menu da caixa no FireRed, vendo uma caixa no PC do Bill:

- **✏️ Nomear caixa** abre uma janela para digitar o nome: até 8 letras, só os caracteres do teclado do jogo; vazio volta para CAIXA n.
- **🖼️ Papel de parede** mostra os 16 do jogo num select: Floresta, Cidade, Deserto, Savana, Rochedo, Vulcão, Neve, Caverna, Praia, Fundo do mar, Rio, Céu, Bolinhas, Centro Pokémon, Máquina e Simples. Escolher só mostra na caixa, e **Usar este** troca.
- O nome aparece no topo da caixa, no select das caixas e nas frases do PC.
- Os dois ficam no save (`pcBoxes`).

## Opções

No mesmo menu do `.jogar` fica a janela OPTION do jogo:

- **Estilo de batalha:** **TROCAR (Shift)** ou **FIXO (Set)** (veja [Batalhas](batalha.md#estilo-de-batalha)).
- **Cena de batalha:** **LIGADA** ou **DESLIGADA**. Desligada, as batalhas da campanha mandam cada turno como imagem parada, sem os GIFs dos golpes.

Em Hoenn a imagem é a tela OPTION do Emerald, com o cursor na linha que acabou de mudar, e há mais uma opção:

- **Moldura:** as 20 do jogo, num select. A escolhida vale nas janelas do mapa, da loja e do PC, e fica no save (`options.windowFrame`).

A janela do menu START não aparece: o select **📋 Menu** do mapa já é o START, e ela seria um clique a mais.

E as opções do bot:

- **🧴 Repel automático:** quando o efeito acaba (andando pelos botões ou viajando), usa sozinho outro Repel igual ao último enquanto houver na mochila.
- **🙈 Evitar treinadores:** o caminho das viagens (que começam pelo site) desvia da visão dos treinadores ainda não enfrentados (veja [Viagem](viagem.md#tempo-e-caminho)).
- **🔔 Avisos do jogo:** onde chegam as paradas e a chegada da viagem, o lembrete da viagem parada e o cabo do Cable Club ligado: **No meu tópico** (marcando você, o padrão), **Por mensagem direta** (a tela chega no tópico sem marcar e o aviso vai na DM com o link) ou **Desligados**. Quem está jogando agora (a tela mexeu nos últimos 5 minutos) não é marcado nem recebe DM: a tela só é atualizada no lugar.

## Cartão de Treinador

- O `.perfil` mostra ID, dinheiro, Pokédex, tempo de jogo, insígnias e estrelas, com o título escolhido nas [conquistas](conversa.md#conquistas-e-títulos) em cima.
- O verso mostra as BATALHAS LINK (vitórias e derrotas no Colosseum).
- O tempo de jogo é o tempo usando o bot: conta direto enquanto você joga, mesmo lendo ou esperando a caminhada, e só para depois de 5 minutos sem nenhum clique ou comando.
- Quem já jogava antes desse relógio recebeu, uma vez, o tempo estimado pelo ponto da campanha (cidades, insígnias e Hall da Fama).

## Ranking

- O `.ranking` mostra os treinadores do servidor numa tela no estilo do FireRed: os três primeiros no palco do Hall da Fama, em pedestais de ouro, prata e bronze, a lista com as outras posições e uma faixa com a sua colocação.
- A categoria fica no select, com os botões de página anterior e próxima.
- Categorias: Pokédex, Insígnias, Hall da Fama (quem virou Campeão com menos tempo de jogo), Shinies, Dinheiro, Tempo de jogo, Passos andados, Batalhas link, Pokémon Jump, Dodrio Berry Picking, Berry Crush, Conversa da semana e Temporada.
- Passos andados conta cada passo a pé, de Bicycle, surfando e nas viagens, a partir da versão em que a categoria entrou. Batalhas link conta as vitórias (empate: menos derrotas). Conversa da semana são os pontos de conversa deste servidor. Temporada são os pontos do mês (veja [Temporada](temporada.md)).
