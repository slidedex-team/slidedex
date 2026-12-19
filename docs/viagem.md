# Viagem

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

A viagem anda sozinha até um lugar, passo a passo, como se o jogador fosse clicando. Ela começa só pelo [mapa do site](#pelo-site): o `.jogar` tem o botão **🧭 Viajar pelo site**, que abre o mapa já no seu personagem. No Discord ficam a execução da viagem (as paradas, a chegada), o `.viagem` para acompanhar e os botões de continuar, usar Repel e cancelar. Os botões e menus antigos de Viajar que ainda estejam em alguma tela só avisam que a viagem é pelo site.

## Para onde dá para ir

- No site, dá para viajar até qualquer ponto do mapa aonde o caminho já esteja aberto no seu jogo, inclusive lugares ainda não visitados. A viagem roda em segundo plano no bot.
- Saves de antes da lista de lugares visitados ganham sozinhos as cidades já conhecidas (as mesmas do Fly e do Town Map) e as rotas curtas que ligam duas delas.

## O comando `.viagem`

- Mostra a viagem como um trajeto do Google Maps: o mapa com o caminho que falta, desenhado pelo site a partir dos blocos de Kanto, com o seu personagem, o destino e os treinadores que veem o caminho.
- Mostra também os passos dados e os que faltam, a chegada, o que tem no caminho e a fila.
- Botões: **Atualizar**, **Continuar** e **Cancelar**.
- Sem viagem, leva ao mapa do site (o botão **Viajar pelo site**).

## Tempo e caminho

- Cada passo leva o mesmo que andar pelos botões: 0,4 s numa rota a pé, metade correndo ou surfando, um quarto de Bicycle. A viagem nunca é mais lenta que ir clicando; ela só anda sozinha.
- O caminho é o mais curto por Kanto inteiro, bloco a bloco, passando pelo mato, pelas portarias e pelas cavernas (as escuras só com Flash na equipe).
- Corta a Arvorezinha com Cut e quebra a pedra rachada com Rock Smash quando a equipe sabe o golpe, como o jogador faria. Elas voltam quando ele sai do mapa.
- Não atravessa água sem Surf, nem o Snorlax, nem guardas que ainda bloqueiam.
- Cada passo segue o jogo: encontros, Repel, veneno, treinadores que veem, cenas da história e os passos do ovo. Itens do chão não são pegos.
- Com **🙈 Evitar treinadores** (nas [Opções](telas.md#opções); a confirmação da viagem tem o mesmo botão), o caminho desvia da visão dos treinadores ainda não enfrentados, mesmo ficando mais longo. Só passa na frente de um quando não há outro jeito de chegar (como o Sammy da Viridian Forest ou a Nugget Bridge).

## Paradas

- A viagem para no que pararia o jogador e mostra a parada na tela de jogo do **tópico** dele, sem spam: se a tela ainda é a última mensagem do tópico, ela é atualizada no lugar. Mensagem nova só sai quando o jogador não está jogando agora (a tela ficou parada mais de 5 minutos), para marcar ele lá, ou quando já há outras mensagens depois da tela (aí a anterior some: uma tela só). Longe do jogo, ele é marcado, recebe uma DM com o link ou nada, como escolheu em **🔔 Avisos do jogo** nas Opções. Nada vai para o canal da conversa.
- O encontro ou a batalha espera sem prazo, com um lembrete depois de 3 horas (no tópico, por DM ou desligado, como os avisos).
- A tela mostra onde ele está e a chegada prevista, com:
  - **Usar Repel:** vale dali em diante; quando acaba, outro igual é usado sozinho (veja também o **🧴 Repel automático** nas [Opções](telas.md#opções));
  - **Cancelar:** ele fica exatamente onde estava naquele instante;
  - **Continuar viagem**, quando está parado.
- O bot prevê a hora da próxima parada com o mesmo gerador do jogo, acorda nessa hora e retoma as viagens depois de reiniciar.

### Pokémon selvagem na parada

- Na parada do selvagem há **🏃 Fugir** ao lado de **Batalhar**.
- O Fugir começa a batalha e tenta a fuga na hora, com a chance do jogo (pela velocidade). Dando certo, a viagem segue sem passar pela tela da batalha; se não der, a batalha aparece com o que o selvagem fez.
- Depois da batalha contra o selvagem da parada (ou o do [chat](conversa.md#pokémon-selvagem-no-chat)), a viagem continua sozinha, a menos que haja apelido para dar, cena ou desmaio.

## A conversa adianta a viagem

- Cada mensagem do jogador em qualquer canal de um servidor com o bot encurta o que falta em 15 segundos. Responder ou mencionar outra pessoa vale 30 segundos.
- Para não virar flood, conta no máximo uma mensagem a cada 30 segundos. Não contam mensagens com menos de 8 letras (sem contar menções, emojis e links), a mesma mensagem repetida nem comandos.
- O adiantamento nunca pula uma parada: se chegar nela, ela acontece na hora.
- A tela da viagem e o site mostram quanto a conversa já adiantou e uma barra com a porcentagem do caminho.

Mais sobre o que a conversa faz no jogo em [Conversa e comunidade](conversa.md).

## Equipe fraca passa no Centro

- Antes de partir e na viagem parada, a tela mostra quantos da equipe estão de pé e o HP somado, com aviso quando a equipe está fraca.
- Se alguém estiver desmaiado ou o HP somado estiver abaixo de 35%, a viagem passa antes no primeiro Centro Pokémon do caminho. Isso vale ao partir, ao continuar ou quando a viagem segue sozinha depois de uma batalha.
- Só entram os Centros das cidades já visitadas (as mesmas do Fly), e só se o desvio não aumentar a viagem em mais de 80 passos.
- Lá a equipe é curada, o Centro vira o lugar para onde o jogador volta se apagar, e a viagem segue sozinha para o destino.
- A tela avisa antes ("antes, uma parada em…"), e a chegada prevista e a barra já contam o desvio.

## Fila de destinos

- Viajando ou com a viagem parada, o select **Ao chegar, seguir para…** põe até 3 cidades na fila. O site deixa pôr qualquer ponto exato do mapa.
- Ao chegar, a viagem segue sozinha para o próximo da fila, com o diário e os passos de cada trecho.
- O que não dá mais para alcançar sai da fila com aviso.
- **Limpar fila** faz a viagem acabar no destino atual.

## Durante a viagem e na chegada

- Dá para ver a equipe, a mochila, a Pokédex e o ranking e usar itens como Potion.
- Não dá para andar, batalhar com outros jogadores nem trocar.
- O tempo andando conta no tempo de jogo; o tempo parado esperando, não.
- A mensagem de chegada traz o diário da viagem: quantos selvagens, treinadores e cenas pararam no caminho, o tempo desde a saída e quanto a conversa adiantou.

## Pelo site

Quem entra com o Discord no [site](site.md) também viaja por ele.

### Escolher o destino

- Clicar em qualquer ponto do mapa (ou usar o botão direito) abre um menu no estilo das janelas do jogo com **Viajar até aqui**.
- A viagem vai até aquele bloco exato, mesmo num lugar ainda não visitado, desde que o caminho já esteja aberto no jogo da pessoa (os golpes de campo da equipe, os obstáculos e os guardas da história decidem).
- O painel "Você está aqui" (e o painel de cada lugar já visitado) também lista os destinos com o tempo de cada um.

### Antes de partir

- O painel mostra o traçado, o tempo, os passos e o que tem no caminho: os treinadores ainda não enfrentados que enxergam a rota (cada um com um botão que leva até ele no mapa), as cenas da história, os passos no mato com Pokémon selvagem, as cavernas e os Centros Pokémon.
- Se não der para chegar, o site diz o motivo:
  - o golpe de campo que falta, testando o caminho com Cut, Surf, Strength, Rock Smash, Waterfall e Flash. Quando mais de um abre o caminho, cita todos, como "Falta Cut ou Surf" na frente do Ginásio de Vermilion;
  - ou um caminho ainda fechado pela história.

### Trajetos

Escolhido o destino, o painel mostra os **trajetos** como no Google Maps:

- **Mais rápido**;
- **Menos mato** (foge dos passos com Pokémon selvagem), quando existe e é de fato melhor nisso;
- **Sem treinadores** (foge da visão dos treinadores ainda não enfrentados), quando existe e é de fato melhor nisso;
- **Todos os treinadores** (passa pela visão de cada treinador ainda não enfrentado), quando enfrenta mais treinadores que o mais rápido. Sem nenhum a enfrentar, aparece desativado com o motivo.

**Todos os treinadores**, como funciona: valem só os mapas por onde o mais rápido já passa (rotas, cidades e cavernas, sem entrar em prédios nem Ginásios; se o destino é uma rota inteira, a viagem acaba ao pisar nela, então os de lá ficam de fora). Os blocos de cada treinador são os mesmos que param o jogador no jogo (a visão até a parede, quem só olha para um lado, as duplas, e só quem ainda não foi vencido; a revanche do Vs Seeker não entra). O caminho vai sempre até a visão mais perto (em tempo de caminhada), marca aquele treinador e procura o próximo; depois do último, segue pelo mais rápido até o destino. Quem não dá para alcançar fica de fora. Na viagem, cada treinador para a viagem como sempre e, depois da vitória, ela continua sozinha (o caminho é refeito a partir dali, já sem quem foi vencido). O resumo da viagem no Discord mostra o trajeto escolhido.

Cada trajeto mostra o tempo, os passos, o mato e os treinadores. O escolhido fica em azul no mapa e os outros em cinza, e dá para **Partir** com ou sem Repel. O trajeto vai junto no pedido e o bot anda exatamente por ele.

### Viajando

- Um cartão em cima do mapa mostra o destino, o tempo que falta contando segundo a segundo (pelo relógio do servidor), a hora de chegada, a barra e os passos.
- **Seguir** faz o mapa acompanhar o boneco como um GPS até você arrastar.
- O caminho já andado fica apagado e o que falta, em azul. O boneco anda pelo mapa com a animação de caminhada do jogo: os dois passos do sprite, no ritmo de cada bloco, parado na parada ou na chegada.
- Escolheu o lugar errado? O **Cancelar** aparece logo depois do Partir e, se o bot ainda não buscou o pedido, a viagem nem sai.
- Parada, a viagem tem **Continuar** e **Cancelar** no cartão, e o painel tem também **Usar Repel**.
- Viajando, um ponto clicado no mapa (ou uma cidade da lista) entra na **fila de destinos**, com **Limpar fila**.

### Como o site fala com o bot

- O site só guarda o pedido. O bot busca os pedidos a cada 3 segundos (com o mesmo `SITE_SYNC_TOKEN`), faz tudo como no Discord, inclusive a tela no tópico de jogo do jogador (atualizada no lugar quando ela é a última mensagem, e sem marcar: foi ele que pediu), e devolve a resposta para o site mostrar.
- Cada pessoa só vê e mexe na própria viagem.
