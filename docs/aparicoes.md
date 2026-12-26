# Aparições

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

De 2 a 3 vezes por dia, um Pokémon forte aparece num lugar de Kanto (e, com Hoenn liberada, também num de lá) para todo mundo de um servidor. Ele é o mesmo para todos: quem vai até lá no jogo pode enfrentar, e quem fugir ou perder deixa ele com o HP e o status de como a batalha acabou, para o próximo. Ele some quando alguém captura ou derrota, ou depois de 3 horas.

## Quando e onde

- **De cada servidor:** cada servidor do Discord tem a sua aparição, e só quem é dele disputa.
- **Horário:** começam das 10h às 22h de Brasília. Entre o fim de uma e o começo da próxima passam de 2 a 5 horas.
- **Lugar:** um lugar com mato pelo qual alguém do servidor já passou (quanto mais gente passou por ele, mais chance). Nunca na Safari Zone nem na Pokémon Tower.
- **Nível:** a mediana do Pokémon mais forte de cada um que já passou por lá, mais 2 (entre 8 e 70).
- **Quem aparece:** Pokémon fortes ou difíceis de achar, como Snorlax, Lapras, Chansey, Kangaskhan, Tauros, Scyther, Pinsir, Heracross, Porygon, Skarmory, Absol, Aerodactyl e Eevee, além das famílias de Dratini, Larvitar, Bagon e Beldum, que vêm no estágio do nível (Dratini, Dragonair ou Dragonite). Sem lendários. Pode vir shiny (mais fácil durante a Chuva de Brilho).

## Como enfrentar

1. Vá até o lugar no seu jogo (a pé, pelo `.jogar`, ou pela viagem do site).
2. Lá, a tela do jogo mostra o Pokémon com o HP de agora e o botão **Enfrentar**.
3. A batalha é como a de um selvagem: dá para atacar, usar itens, trocar de Pokémon, jogar Poké Ball e fugir.

- **Uma batalha por vez:** enquanto alguém batalha com ele, o botão fica desligado ("Outro treinador está batalhando com ele agora"). A vez de cada um dura no máximo 10 minutos.
- **HP dividido:** fugir, perder ou ficar sem Pokémon deixa ele com o HP e o status de como a batalha acabou. O HP nunca volta a subir.

## Prêmios

- Quem **captura** fica com ele (com o HP que sobrou) e ganha 15 pontos na temporada.
- Quem **derrota** também ganha 15 pontos, e ele some.
- Quem **ajudou** a tirar o HP dele ganha dinheiro pela parte que tirou (no mínimo ₽300) e 3 pontos na temporada. Quem terminou também recebe a parte dele se tirou HP.

## Onde aparece

- **Canal de avisos do servidor** (`.adm canais avisos #canal`): o cartão de quando ele aparece e o do fim (quem capturou ou derrotou, com quem ajudou e quanto cada um ganhou, ou que ele foi embora).
- **Tela do jogo:** embaixo do nome do lugar, a linha com quem apareceu, onde, o HP e até quando. No lugar dele, o HP e o botão **Enfrentar**.
- **`.eventos` e `.agora`:** a aparição de agora do servidor.
- **Site:** o aviso na hora em qualquer página (com **Ver no mapa**) e no "Acontecendo", só para quem é do servidor. No mapa, a linha no cartão **Agora no mapa** com o HP que vai baixando ao vivo, o lugar marcado em laranja e, no painel do lugar, o aviso da aparição.

## No código

| Arquivo | O que faz |
| --- | --- |
| `src/modules/sighting/rules.ts` | Quem aparece, o nível, o lugar, o horário, o HP dividido e a parte de cada um. |
| `src/modules/sighting/service.ts` | A aparição de cada servidor (guardada no banco), a vez de batalhar, o fim da batalha, os cartões e o envio ao site. |
| `src/modules/battle/BattleService.ts` | O fim da batalha devolve o HP e o status para a aparição. |
| `src/site/feed.ts` | O aviso no "Acontecendo" e as aparições de agora no site, só para quem é do servidor. |
