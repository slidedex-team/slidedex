# Eventos

Todo dia tem um evento valendo no jogo de todo mundo, em todos os servidores do bot. A agenda é fixa (horário de Brasília):

- **Dias de semana:** das 19h às 23h.
- **Sábado e domingo:** do meio-dia às 23h.

Os três tipos se revezam, um por dia:

| Evento | O que faz |
| --- | --- |
| 🌿 **Surto** | No mato de um lugar, metade dos encontros vira a espécie do Surto, no nível da área. É o "mass outbreak" do Emerald (`DoMassOutbreakEncounterTest`, 50%). Os Surtos trazem Pokémon que a [versão](versoes.md) de quem joga não tem naquele mato. |
| ✨ **Chuva de Brilho** | A personalidade de cada selvagem (do jogo e do chat) é sorteada até 8 vezes atrás de um shiny: a chance fica 8 vezes maior. |
| 📈 **EXP em Dobro** | Toda EXP das batalhas do jogo (selvagens e treinadores) vale o dobro, depois do Lucky Egg, do bônus de treinador e do de Pokémon trocado. Vale a batalha que começou durante o evento, até o fim dela. |

## Os Surtos

| Lugar | FireRed | LeafGreen | Nível |
| --- | --- | --- | --- |
| Route 2 | Pikachu | Pikachu | 4 a 6 |
| Route 3 | Sandshrew | Ekans | 6 a 8 |
| Route 4 | Clefairy | Clefairy | 8 a 10 |
| Route 24 | Bellsprout | Oddish | 12 a 14 |
| Route 25 | Eevee | Eevee | 12 a 14 |
| Route 7 | Vulpix | Growlithe | 18 a 20 |
| Route 12 | Scyther | Scyther | 24 a 26 |
| Route 13 | Farfetch'd | Farfetch'd | 24 a 26 |
| Route 15 | Chansey | Chansey | 25 a 27 |
| Safari Zone | Pinsir | Scyther | 23 a 25 |
| Seafoam Islands | Slowpoke | Psyduck | 27 a 31 |
| Pokémon Mansion | Magmar | Growlithe | 32 a 34 |

Com Hoenn liberada, o mesmo Surto vale também para quem joga lá, em qualquer das três versões:

| Em Kanto | Em Hoenn | Pokémon | Nível |
| --- | --- | --- | --- |
| Route 2 | Route 102 | Pikachu | 3 a 5 |
| Route 3 | Route 104 | Surskit | 4 a 6 |
| Route 4 | Route 116 | Meditite | 7 a 9 |
| Route 24 | Route 110 | Roselia | 12 a 14 |
| Route 25 | Route 117 | Eevee | 13 a 15 |
| Route 7 | Route 112 | Vulpix | 14 a 16 |
| Route 12 | Route 119 | Scyther | 25 a 27 |
| Route 13 | Route 118 | Farfetch'd | 24 a 26 |
| Route 15 | Route 121 | Chansey | 26 a 28 |
| Safari Zone | Route 123 | Pinsir | 26 a 28 |
| Seafoam Islands | Meteor Falls | Clefairy | 15 a 20 |
| Pokémon Mansion | Jagged Pass | Magmar | 20 a 22 |

O Surto vale andando pelo mato (a pé, de bicicleta ou na viagem) e no Sweet Scent. O Repel continua valendo (o nível do Surto entra na conta). Na água, na pesca e no Rock Smash nada muda.

## Onde aparece

- **Aviso:** quando o evento começa, um cartão vai para o canal de avisos de cada servidor (`.adm canais avisos #canal`) e para o "Acontecendo" do site. Cada evento é avisado uma vez só, mesmo se o bot reiniciar.
- **Tela do jogo:** embaixo do nome do lugar, uma linha diz qual evento está valendo e até quando.
- **Site:** o Início mostra o "Evento agora" (ou o próximo) e os seguintes da agenda; no Surto, com o link do lugar no mapa. Quando um evento começa, quem está com o site aberto recebe um aviso na hora, em qualquer página (no Surto, com o botão **Ver no mapa**).
- **Mapa do site:** o cartão **Agora no mapa**, no canto, mostra o evento de agora (ou o próximo) e até quando vale, junto com as aparições. No Surto, o lugar fica marcado em amarelo no mapa de Kanto com o nome do evento, o botão **Ver** leva até ele e o painel do lugar avisa que metade do mato é a espécie do Surto. A faixa e a marca trocam sozinhas quando o evento começa ou acaba.
- **`.eventos`** (`agenda`, `surto`): o evento de agora e os próximos 5.

Além dos eventos, cada servidor tem as [aparições](aparicoes.md), um Pokémon forte que todo mundo do servidor pode enfrentar, com o HP dividido, e as [raids](raids.md), um chefe que o servidor derrota junto por EXP.

## Evento na hora (dono do bot)

- `.eventos comecar raid` abre uma [raid](raids.md) no servidor, no lugar onde você está no jogo.
- `.eventos comecar surto|brilho|exp [horas]` começa um evento agora (2 horas se não disser; de 0,25 a 72). O Surto sorteia o lugar. Ele vale no lugar do da agenda enquanto durar e é avisado na hora.
- `.eventos parar` encerra o evento que o dono começou (os da agenda não param).
