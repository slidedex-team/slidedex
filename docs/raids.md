# Raids

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

Todo dia, às 13h e às 20h de Brasília, um chefe aparece num lugar de Kanto (e, com Hoenn liberada, também num de lá) para cada servidor. Quem está lá entra, e todo mundo batalha **ao mesmo tempo**, cada um na sua batalha, tirando o HP do mesmo chefe. A raid só dá **EXP**: o chefe não pode ser capturado.

## Quando e onde

- **De cada servidor:** cada servidor do Discord tem a sua raid, e só quem é dele participa.
- **Horário:** 13h e 20h de Brasília. O aviso sai 15 minutos antes, para dar tempo de chegar. A raid fica aberta por 1 hora.
- **Lugar:** um lugar com mato pelo qual alguém do servidor já passou (quanto mais gente passou por ele, mais chance), diferente do lugar da [aparição](aparicoes.md) quando dá. Nunca na Safari Zone nem na Pokémon Tower.
- **Nível:** a mediana do Pokémon mais forte de cada um que já passou por lá, mais 5 (entre 12 e 75).
- **Chefes:** famílias fortes, como Charizard, Machamp, Gyarados, Snorlax, Dragonite, Tyranitar e Gengar, no estágio do nível. Sem lendários.

## Como participar

1. Vá até o lugar no seu jogo (a pé, pelo `.jogar`, ou pela viagem do site).
2. Na hora, use o botão **Entrar na raid** na tela do jogo.
3. A batalha é a de um selvagem, com as regras do FireRed: dá para atacar, usar itens, trocar de Pokémon e fugir. Poké Ball não funciona e não é gasta.

- **HP de todos:** o chefe tem 4 barras de HP com um treinador, e mais 2 para cada treinador novo. A parte que falta não muda quando alguém entra. O HP e o status (sono, veneno, paralisia...) valem para todo mundo; mudanças de atributo e confusão, só na sua batalha.
- **Vagas:** até 8 treinadores batalhando ao mesmo tempo. Quem fica 5 minutos sem jogar solta a vaga, mas pode continuar a batalha.
- **Equipe caiu:** você volta curado ao Centro Pokémon, sem perder dinheiro, e pode voltar para a raid.
- **Roar, Whirlwind e Teleport** falham: ninguém sai da raid por golpe.

## A EXP

- Quando o chefe cai, quem tirou HP ganha a EXP de derrotar ele, vezes 1 a 3 conforme o HP que tirou (2 barras ou mais valem 3).
- Ela é dividida como no jogo: entre os seus Pokémon que lutaram e não estão desmaiados, com Exp. Share, Lucky Egg e EXP em Dobro.
- **Quem ainda está na batalha** recebe na hora, com os golpes novos e as evoluções.
- **Quem ajudou e já tinha saído** encontra o botão **Receber a EXP da raid** na tela do jogo por 7 dias. Recebe quem lutou, está na equipe e não está desmaiado.
- Não tem dinheiro, item, pontos de temporada nem missão. Se o tempo acabar antes, o chefe vai embora e ninguém ganha EXP.

## Onde aparece

- **Canal do servidor** (o de aparições ou, sem ele, o de avisos): o cartão com o HP ao vivo e quanto cada um tirou, e o fim.
- **Tela do jogo, `.eventos` e `.agora`:** onde é, quando começa e o HP.
- **Site:** o aviso na hora, o "Acontecendo" e o mapa, com o HP e quantos treinadores estão na batalha.

O dono do bot começa uma na hora com `.eventos comecar raid`, no lugar onde ele está no jogo.

## No código

| Arquivo | O que faz |
| --- | --- |
| `src/domain/battle/raid.ts` | As barras do chefe e quanto a EXP vale. |
| `src/modules/raid/rules.ts` | A agenda, os chefes, o nível, as vagas e o HP dividido. |
| `src/modules/raid/service.ts` | A raid de cada servidor na memória e no banco, e a EXP guardada. |
| `src/modules/raid/herald.ts` | O relógio, o cartão no canal, o site e o fim das batalhas abertas. |
| `src/modules/battle/BattleService.ts` | O turno lê o chefe e devolve o HP sem espera no meio, e a EXP é paga junto com o fim da batalha. |
