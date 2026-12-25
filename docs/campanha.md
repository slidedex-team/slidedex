# Campanha do FireRed

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

O `.jogar` abre o mapa de Kanto onde você está: dá para andar, falar com as pessoas, entrar nos lugares, batalhar contra treinadores e líderes de ginásio e seguir a história do jogo de Pallet Town até a Liga. Os mapas, os scripts, as lojas e os textos saem do decomp [pret/pokefirered](https://github.com/pret/pokefirered).

Viajar sozinho até um lugar está em [Viagem](viagem.md); as telas (mochila, equipe, PC, loja) estão em [Telas e menus](telas.md).

## Mapas e scripts

- Os mapas de Kanto (cidades, rotas, cavernas, prédios e a Liga) rodam com os scripts originais: diálogos, eventos, itens no chão e escondidos, treinadores que veem você de longe, ginásios, rival e a Equipe Rocket.
- A caminhada leva tempo conforme a distância.
- O mapa é desenhado a partir dos tiles do jogo. No mato alto, a folhagem do jogo cobre as pernas de quem está parado nele.
- A Arvorezinha do Cut e a pedra do Rock Smash ficam sempre no mesmo quadro.

## Controles do `.jogar`

- O `.jogar` tem só as setas, o **🌿 Procurar** e um menu, **Para onde ir? O que fazer?**, com os destinos da tela.
- No fim do menu fica o START do jogo: **🐾 Pokémon** e **🎒 Mochila**, que abrem numa mensagem só sua para ver a equipe e usar itens como Potion, os golpes de campo, os itens registrados e as [Opções](telas.md#opções).
- As setas (Oeste, Norte, Sul, Leste) ficam sempre fixas embaixo do mapa e se desativam quando não há caminho para aquele lado.
- O menu de seleção leva até pessoas, placas, portas e saídas.
- Nomes repetidos na tela ganham a posição de verdade entre os que aparecem: (da esquerda), (do meio) e (da direita), ou (de cima) e (de baixo) quando estão um acima do outro.
- Enquanto o jogador anda, os controles continuam na tela, todos desativados; na chegada só voltam ativos os que dá para usar.
- Embaixo do mapa fica só o que está acontecendo com o jogador, como no jogo: o Pokémon envenenado com o HP, quanto perdeu no caminho e em quantos passos o veneno tira o próximo HP (1 a cada 5 passos), o Surf e o placar da Safari Zone.

### Portas, escadas e saídas

- Seguindo em frente até uma porta, escada, tapete de saída ou divisa do mapa, o jogador para na frente dela e a tela pergunta se é para passar (**Sim** ou **Não**), já que às vezes ele só queria pegar um item ou falar com alguém daquele lado.
- As portas com seta, como as cabines do S.S. Anne, só contam andando para o lado da seta: passando de lado pelo corredor, ele segue em frente.
- Andando de lado a porta não puxa, e buraco no chão só pelo menu.

## Procurar Pokémon selvagem

- Nos mapas com Pokémon selvagem, o botão **🌿 Procurar** ao lado das setas faz a rodada clássica no mato.
- O jogador vai e volta entre dois blocos de mato (ou de chão de caverna, ou de água surfando), já que girar parado não chama encontro no jogo, por até 30 segundos de caminhada.
- Cada passo conta como no jogo: a taxa do mapa, Repel, Cleanse Tag, a habilidade do primeiro da equipe, treinadores que veem, veneno e os passos do ovo.
- Se nada aparecer, a tela diz quantos passos foram andados.

## Golpes e itens de campo

- Cut, Flash, Surf, Strength, Rock Smash, Waterfall e Fly.
- Caverna escura sem Flash (Rock Tunnel): a tela fica preta fora do círculo de luz, o menu mostra só o que está a até 2 blocos e, andando, o jogador para no primeiro passo em que algo novo entra na luz (item, escada, pessoa, placa, pedra), para ele aparecer no menu.
- Varas de pescar, Bicycle e Cycling Road: nas Routes 16, 17 e 18 o jogador fica sempre montado, como o `ForcePlayerOntoBike`.
- Escape Rope, Repel, Itemfinder, VS Seeker, Poké Flute, Silph Scope, Card Key e elevadores.

### O chão mexe com o jogador

- As setas giratórias do Viridian Gym, do Rocket Hideout e do Rocket Warehouse levam até o bloco de parar.
- O gelo da Icefall Cave faz escorregar até bater em algo; o gelo fino racha e o rachado vira buraco.
- A correnteza das Seafoam Islands arrasta quem está surfando.
- Nas cavernas, as pedras do Strength caem pelos buracos e abrem barreiras. Nas Seafoam Islands o jogador cai surfando e é levado pelas correntezas até as pedras pararem a água.

## Cães lendários

- Depois que o Celio recebe a Sapphire, Entei, Raikou ou Suicune (conforme o inicial) passa a andar pelas rotas de Kanto com a tabela do `roamer.c`.
- Ele dá um passo pela tabela quando o jogador cruza uma divisa a pé e pula para outro lugar em portas, warps e Fly.
- Aparece 1 vez em 4 nos encontros do mapa em que está, foge assim que pode e volta com o HP e o status de quando fugiu.

## Lugares especiais

- **Safari Zone:** passos, Safari Balls, isca e pedra.
- **Game Corner:** os caça-níqueis e o Prize Room.
- **Day-Care**, os fósseis de Cinnabar e os desenhos dos fósseis de Kabutops e Aerodactyl no Museu de Pewter.
- Trocas com NPCs.
- **Tutores de golpes**, com a tela de equipe do jogo: APTO!, NÃO APTO! ou APRENDIDO no lugar do HP de cada um (como também o "Sem uso." de quem não evolui com a pedra).
- Move Deleter, Name Rater, a massagem da Daisy e o recorde do Magikarp.
- O PC de Bill e o do jogador (veja [caixas do PC](telas.md#pc)).
- A avaliação da Pokédex com o diploma, o Hall da Fama e os créditos.
- O **Trainer Fan Club** de Saffron, que ganha e perde fãs com o tempo.

## Sevii Islands

- O Seagallop leva de Vermilion e entre as ilhas, e todos os mapas das sete ilhas estão no jogo.
- **Day-Care de Four Island:** cria dois Pokémon; com a compatibilidade da Gen 3 aparece um ovo, que herda 3 IVs dos pais, golpes de ovo, TMs do pai e os golpes que os dois sabem.
- **Ovos:** chocam andando, a cada 256 passos, com a cena do jogo e a pergunta do apelido. O resumo, o PC e a equipe mostram o ovo como no FireRed. O ovo do Togepi do Water Labyrinth também está lá.
- **Apelidos** (aqui e na captura) aceitam só o que o teclado de nomes do jogo tem: letras com acento, números, espaço e `. , ! ? - / ' " … ♂ ♀`. Assim nada de `` * _ ` ~ | # `` vira formatação no Discord.
- **Move Maniac** (Two Island): relembra golpes de nível em troca de um Big Mushroom ou dois Tiny Mushroom.
- **Cape Brink:** a velha ensina Frenzy Plant, Blast Burn e Hydro Cannon ao Venusaur, Charizard ou Blastoise na frente da equipe com amizade máxima.
- **Selphy** (Resort Gorgeous): pede um Pokémon que você já viu e cansa de esperar depois de 250 passos.
- **Homem dos adesivos** (Four Island): conta as entradas no Hall da Fama e os ovos chocados.
- **Casa da Lorelei:** ganha um boneco a cada 25 vitórias na Liga.
- **Treinador do e-Reader** em Seven Island: outro jogador do servidor (veja [Jogadores juntos](jogadores.md#treinador-do-e-reader)).

## Navel Rock e Birth Island

Como na versão de Switch:

- Depois de entrar no Hall da Fama, a MysticTicket e a AuroraTicket aparecem sozinhas no bolso de Itens-chave (no GBA só vinham por Mystery Gift).
- Com o Rainbow Pass, o Seagallop de Vermilion passa a ir às duas ilhas.
- **Navel Rock:** Ho-Oh no topo e Lugia no fundo (nível 70).
- **Birth Island:** o triângulo anda pela ilha a cada toque e, tocado 10 vezes dentro do limite de passos de cada posição (`field_specials.c`), desperta o Deoxys (nível 30, na forma Attack do FireRed).

## Trainer Tower e Cerulean Cave

- Na **Trainer Tower** de Seven Island, a recepcionista liga o relógio e você sobe os 8 andares no desafio Simples, Dupla, Eliminatória ou Mista, com os 32 andares e as falas (traduzidas) do `trainer_tower_sets.c`.
- Os treinadores mudam de lugar e o andar muda de layout conforme o desafio. A equipe deles vem no nível mais alto da sua.
- As batalhas não dão dinheiro nem EXP; perdendo, a equipe é curada e você volta à recepção.
- No terraço, o dono entrega o prêmio do desafio (Up-Grade, Dragon Scale, Metal Coat ou King's Rock) uma vez, para o relógio e grava o recorde no quadro de tempos da recepção.
- A **Cerulean Cave** abre quando o Celio liga a máquina da One Island, com o Mewtwo nível 70 no B1F.

## Collector Belial

O Belial vem da ROM hack *Satanic Lavender Town*, de 7G06 (2012), e não existe no FireRed original.

- **Onde fica:** a parede de pedra encostada no Poké Mart de Lavender (à direita do telhado) deixa passar, desde a primeira visita, como na hack. Lá dentro as pedras parecem todas iguais e só um caminho leva à porta: as setas andam em linha reta, e a porta só entra no menu quando você chega perto.
- **A caverna:** não dá para voltar por onde entrou. A saída fica atrás do Belial e leva à Route 10, em cima de Lavender. A placa mostra o texto em latim da hack e a tradução.
- **A batalha:** dupla, contra Houndoom, Entei, Maroghost, Gengar, Charizard e Mewtwo, todos no nível 100 com Leftovers, e três Full Restores. Com um Pokémon só em condição de lutar ele não desafia. O Maroghost (o Marowak fantasma da hack, com 255 em todos os atributos) só existe nessa batalha: não entra na Pokédex e não pode ser capturado.
- **Uma vez por dia:** depois da batalha, ganhando ou perdendo, uma pedra fecha a passagem até a meia-noite de Brasília.
- **Perder não custa nada:** aparece a cena dele no escuro, a equipe é curada e você acorda no Centro Pokémon de Lavender, com o mesmo dinheiro, os mesmos itens e os mesmos Pokémon. Na história original o save era perdido; aqui isso nunca acontece.
- Os dados ficam em `data/generated/belial.json` e entram por cima do mundo de Kanto em `src/modules/campaign/belial.ts`. Para tirar tudo da ROM de novo (ela não fica no repositório): `BELIAL_ROM=<arquivo.gba> BELIAL_SYM=<pokefirered.sym> npx tsx tools/scraper/cli.ts belial`.

## Braille

- As inscrições em braille do Ruby Path (Mt. Ember), da Ruin Valley e do Dotted Hole, com o poema da Sapphire Room, aparecem traduzidas na fala.
- As linhas do texto original saem juntas numa mensagem só.

## Fame Checker

- O item dos Itens-chave guarda o que você descobre sobre 16 pessoas famosas: Prof. Oak, Daisy, os Líderes de Ginásio, a Elite dos Quatro, Bill, Mr. Fuji e Giovanni.
- Cada placa, revista ou NPC que fala de alguém libera um dos 6 fatos daquela pessoa; quem você ainda não conheceu aparece como sombra.
- A tela é a do FireRed, com a lista, os ícones de quem contou cada fato, o lugar e o retrato.
- Com os 6 fatos descobertos, a pessoa deixa uma mensagem para você.
- Abra pela mochila ou com `.mochila usar fame checker`: a pessoa e o fato ficam nos selects, com os botões **Ver a pessoa**, **Todos os fatos** e **Mochila**.

## Pokédex

- Só abre depois que o Prof. Oak entrega a Pokédex (na volta do Oak's Parcel, `FLAG_SYS_POKEDEX_GET`). Antes disso o `.pokedex` avisa onde conseguir, e o Cartão de Treinador não mostra a linha da Pokédex.
- Índice com vistos e capturados; listas em ordem numérica, A a Z, por tipo, mais leves e menores; os 9 habitats do FireRed em páginas.
- A página de cada espécie tem foto, categoria, altura, peso, pegada e o texto da Pokédex.
- A espécie fica vista ao aparecer na batalha e capturada ao entrar no time.

### National Dex

- Depois do Hall da Fama, com 60 capturados de Kanto e One Island no mapa, o Prof. Oak atualiza a Pokédex.
- O índice ganha a ordem numérica nacional e o contador de Kanto e Nacional; as buscas e os habitats vão até o nº 386.
- Antes disso, como no FireRed:
  - nenhuma evolução para fora de Kanto acontece (Crobat, Blissey, Steelix, Scizor, Bellossom, Espeon…);
  - Ovo e Pokémon de fora de Kanto não entram nem saem nas trocas;
  - o resumo e o Hall da Fama mostram "???" no número;
  - o Cartão de Treinador conta só os de Kanto.

### Área, tamanho e grito

- **Área e tamanho:** a página do FireRed com o mapa onde a espécie aparece na natureza (as Sevii só depois de visitar a ilha; ou ÁREA DESCONHECIDA) e a silhueta dela ao lado da do treinador, para os capturados.
- **Grito:** manda o grito original do Pokémon como áudio, para os já vistos.

## Town Map e Voar

- Usar o Town Map na mochila abre o mapa de Kanto ou das Sevii já liberadas, com o jogador, o cursor e o nome do lugar. Os selects trocam de mapa e apontam cidades, lugares e rotas.
- Ao usar o Fly, o mapa da região toma a tela, com as cidades visitadas marcadas. O select leva o cursor até a cidade, com o nome na janela do jogo, e o botão **Voar** confirma.
- Como no jogo, o Voar só vai para as cidades do mapa onde você está (Kanto, as ilhas 1 a 3, 4 e 5 ou 6 e 7): entre Kanto e as Sevii Islands, e de um grupo de ilhas para outro, só de Seagallop.

## Da última vez… (Quest Log)

- O jogo grava as últimas cenas: Líderes, Elite e Campeão, rival, selvagens, saída de prédios e cavernas, chegada a cidades, itens da história, compras no Poké Mart, Centro Pokémon e golpes de campo.
- Voltando ao `.jogar` depois de 6 horas sem jogar, aparecem até 4 cenas em cinza com o texto do jogo, como ao continuar o save no FireRed. Um clique em **▶️ Continuar** volta ao mapa.

## Ajuda

- **❓ Ajuda** no menu do `.jogar`, na batalha, no Poké Mart e no PC abre a ajuda do FireRed já no assunto da tela atual: Sobre o jogo, O que fazer, Como fazer, Termos e Tipos.
- Tem também a seção **Como o bot funciona**, com as dúvidas sobre os botões.

## Mystery Gift

- Depois de ganhar a Pokédex, o menu do `.jogar` tem o **Mystery Gift** com os Wonder Cards e as Wonder News do servidor, desenhados como no FireRed.
- O prêmio do cartão (um item ou um Pokémon de evento) sai com o entregador de roupa verde no 2º andar dos Centros Pokémon, uma vez por jogador. O homem das notícias de Cerulean dá Berries para quem tem uma Wonder News.
- O dono do bot cria as distribuições com o `.evento`.

## Cadastro e relógio

- O `.cadastro` cria o treinador como no jogo: menino ou menina. Em Hoenn (`.regiao hoenn` pela primeira vez) o personagem é o de Kanto e só se acerta o relógio.
- O relógio de parede do Emerald acerta a hora, que conta como o RTC do cartucho. Em Hoenn, o relógio do quarto abre na hora escolhida no cadastro e só pergunta se está certa.
