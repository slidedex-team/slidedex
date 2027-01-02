# Comandos

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

O prefixo padrão é `.` e pode ser trocado em `DISCORD_BOT_PREFIX`. Os nomes entre parênteses são atalhos. O `.ajuda [comando]` mostra a mesma lista no Discord, em páginas por grupo: Jogo, Pokémon e mochila, Treinador, Servidor, o que tem dentro do jogo e, só para o dono do bot, os comandos dele. Dá para trocar de página pelos botões ◀ ▶ ou pelo menu "Ir para…", e o menu de comandos da página explica cada um (só para quem clicou). Se outra pessoa clicar, ela recebe a própria ajuda, só para ela.

Os comandos de barra (`/`) estão desligados por enquanto: o bot tira do Discord os que estavam registrados ao ligar, e quem usar um que ainda aparecer recebe o comando com ponto certo.

## Tópico de jogo, canal de jogo e limite de ritmo

- O `.jogar` abre o tópico público **"Jogo de <username>"** de cada jogador no canal de jogo (sem o canal escolhido, no canal onde o comando foi usado). Se o tópico foi arquivado, ele volta; se foi apagado ou trancado, nasce outro. A tela, as batalhas, a loja, o PC e os avisos ficam lá.
- Uma tela só por jogador: abrir de novo apaga a tela anterior (sem permissão para apagar, ela vira "Esta tela foi aberta de novo em outra mensagem", sem botões).
- **As conversas do servidor ficam quietas:** no servidor oficial (e em todo servidor com canal de jogo) o bot só escreve nos canais do SlideDex e nos tópicos deles, mesmo sendo administrador. Comando digitado em outro canal não tem resposta nem reação; só os dos donos e da moderação (`.adm`, `.teaser`, `.evento`) são respondidos onde foram usados.
- Chamado de outro canal do SlideDex, o `.jogar` responde "Seu jogo está em #tópico" e a resposta some em alguns segundos (com o comando, se o bot puder apagar mensagens).
- Com o canal de jogo escolhido, os comandos de jogo (`.viagem`, `.batalha`, `.equipe`, `.mochila`, `.pokedex`, `.relogio`, `.cadastro`) fora dele e dos tópicos dele recebem "Jogue em #canal" (a resposta some em alguns segundos). Os outros (`.perfil`, `.ranking`, `.conversa`...) valem em qualquer canal. No servidor oficial, todo comando de quem joga só vale no canal de jogo e nos tópicos dele.
- Batalha, troca, Cable Club, Union Room e minijogos entre jogadores abrem no tópico de quem chamou, e o outro jogador é adicionado ao tópico (e marcado lá, nunca no canal da conversa).
- **Limite de ritmo:** até 5 comandos digitados a cada 10 segundos por pessoa. Passou disso, o comando é ignorado, sem aviso. Os cliques nos botões do jogo não contam.

## Jogo

| Comando | O que faz |
|:--|:--|
| `.jogar` (`play`, `jogo`, `mapa`) | Abre o jogo no seu tópico "Jogo de <username>" (criado ou reaproveitado no canal de jogo; abrir de novo apaga a tela anterior) no mapa onde você está, com o menu para andar, falar, examinar e usar itens e golpes de campo. Veja [Campanha](campanha.md#controles-do-jogar). |
| `.regiao [kanto\|hoenn]` (`região`, `region`) | Mostra em que região você está jogando e troca de uma para a outra. Cada região tem o seu próprio save, e dá para voltar quando quiser. Só responde depois que o dono do bot libera Hoenn (`.adm hoenn abrir`). |
| `.versao` (`versão`, `versoes`, `versões`, `version`) | Mostra as [versões](versoes.md) da sua região, o que muda em cada uma e a que você joga. Quem ainda não escolheu escolhe aqui. |
| `.viagem` (`viajar`, `trajeto`, `rota`) | Mostra a viagem como um trajeto do Google Maps, com Atualizar, Continuar e Cancelar. Sem viagem, leva ao mapa do site, onde as viagens começam (o bot não começa mais viagens). Veja [Viagem](viagem.md#o-comando-viagem). |

## Treinador

| Comando | O que faz |
|:--|:--|
| `.cadastro` (`iniciar`, `start`, `comecar`, `começar`, `registrar`) | Cria o treinador como no jogo: menino ou menina e o acerto do relógio. Quem já tem cadastro recebe o guia do `.agora`. |
| `.agora` (`guia`, `dicas`, `oquefazer`, `proximo`, `próximo`) | O que fazer agora: o próximo passo da história pelo seu save (o próximo ginásio, o S.S. Anne, o Mr. Fuji, a Elite dos Quatro...), o que vale hoje (evento, missões e a sua temporada) e até 3 dicas do que você ainda não experimentou (conversar no chat, desafiar outro jogador, escolher um título, a temporada, o site). |
| `.perfil [@usuário]` (`treinador`, `trainer`, `card`) | Cartão de Treinador com ID, dinheiro, Pokédex, tempo de jogo, insígnias e estrelas; o de outra pessoa tem o botão **Desafiar**. Veja [Cartão de Treinador](telas.md#cartão-de-treinador). |
| `.relogio` (`relógio`, `hora`, `clock`) | Mostra o relógio do jogo. |
| `.missoes` (`missões`, `missao`, `missão`, `tarefas`, `quests`) | As 3 missões do dia e as 3 da semana com o progresso e os prêmios, o bônus de fechar todas e o Pokémon da semana. Veja [Missões](conversa.md#missões-do-dia-e-da-semana). |
| `.conquistas` (`conquista`, `titulo`, `título`, `titulos`, `títulos`, `achievements`) | As conquistas desbloqueadas (com a data) e as que faltam, com o menu para escolher o título do Cartão de Treinador. |
| `.eventos` (`agenda`, `surto`) | O evento de agora (Surto, Chuva de Brilho ou EXP em Dobro) e a agenda dos próximos. Veja [Eventos](eventos.md). |
| `.conversa` (`chat`, `papo`, `sequencia`, `sequência`) | O que a conversa já fez pelo seu jogo: sequência de dias, amizade de hoje, placar da semana e Hora do Rush. Veja [Conversa](conversa.md#o-comando-conversa). |
| `.torneio [abrir [horas]\|entrar\|sair\|jogar\|comecar\|cancelar]` (`torneios`, `campeonato`, `copa`) | O torneio do servidor: eliminação simples, 1 contra 1, no nível 50. Sem nada, mostra as inscrições, a chave da rodada com a sua partida ou o último campeão. `entrar` e `sair` nas inscrições, `jogar` abre a sala com o adversário da rodada. Quem tem Gerenciar servidor usa `abrir` (inscrições neste canal, 2 horas se não disser), `comecar` e `cancelar`. Veja [Torneio](torneio.md). |
| `.temporada` (`season`, `temporadas`, `mes`, `mês`) | A temporada do mês: os seus pontos e a sua posição no servidor, o pódio de agora, quanto cada coisa vale e os prêmios. Veja [Temporada](temporada.md). |
| `.ranking [categoria]` (`rank`, `top`) | Ranking dos treinadores do servidor no estilo do Hall da Fama, com a categoria no select. Veja [Ranking](telas.md#ranking). |

## Pokémon

| Comando | O que faz |
|:--|:--|
| `.pokedex [número ou nome]` (`dex`) | Depois que o Prof. Oak entrega a Pokédex, abre ela na tela do jogo: índice com vistos e capturados, listas, habitats e a página de cada espécie (com o nível dos seus Pokémon daquela espécie e onde estão: a posição na equipe ou o PC). `.dex pikachu` abre direto a página. |
| `.equipe` (`pokemon`, `party`, `time`) | Tela de equipe do jogo (o POKéMON do menu): o Pokémon no select e **Resumo** e **Item** nos botões. Para guardar ou tirar do PC, use o PC do Centro Pokémon no jogo. |
| `.equipe info [posição]` (`resumo`) | Resumo do jogo do Pokémon nessa posição da equipe (1 a 6): dados, atributos, golpes e o resto das páginas, todo em português. Sem a posição, um select pergunta qual. Ex.: `.equipe info 2`. Veja [Traduções](traducoes.md#telas-desenhadas). |
| `.equipe lider <posição>` (`líder`, `lead`, `primeiro`) | Põe esse Pokémon em primeiro; os que estavam na frente descem uma posição. Ex.: `.equipe lider 3`. |
| `.equipe posicao <posição> <posição>` (`posição`, `pos`) | Troca os dois de lugar, como o TROCAR da tela de equipe do jogo. Ex.: `.equipe posicao 1 2`. |
| `.equipe item <posição>` | Abre o Item desse Pokémon: dar um item da mochila para ele segurar ou tirar o que ele segura. Ex.: `.equipe item 1`. |
| `.exportar [posição\|nome\|equipe]` (`pk3`, `export`) | Manda o Pokémon num arquivo **.pk3**, para abrir no PKHeX e pôr num save de FireRed, LeafGreen, Ruby, Sapphire ou Emerald (o PKHeX também converte para os jogos mais novos). O Pokémon continua com você. Sem nada, um select pergunta qual; `.exportar equipe` manda todos. Quem está no PC sai pelo botão **Exportar** do Resumo dele. Veja [Exportar](exportar.md). |

Mudar a ordem da equipe vale como no jogo, com você livre no mapa: não dá durante uma batalha, no Cable Club, no meio de uma conversa ou tela do `.jogar` (loja, PC, escolher um Pokémon) nem com uma viagem andando. A ordem nova já vale no `.jogar` e aparece no perfil do site.

## Batalha

| Comando | O que faz |
|:--|:--|
| `.batalha` (`battle`, `b`) | Mostra de novo a batalha em andamento. Se ela for no Colosseum, responde com o link da mensagem da sala ou da batalha. |

## Mochila

| Comando | O que faz |
|:--|:--|
| `.mochila [itens\|bolas\|tm\|berries\|chave]` (`bolsa`, `bag`, `itens`, `inventario`, `inventário`) | Mochila do jogo: o bolso e o item nos selects, a descrição antes, e **Usar** ou **Dar a um Pokémon** nos botões. |
| `.mochila usar <item> [posição]` (`.bolsa usar`, `.bag use`) | Usa direto: curas, vitaminas, Rare Candy, pedras de evolução, TMs e HMs, Repel, Teachy TV e Fame Checker. A posição é a do Pokémon na equipe (1 a 6); sem ela, a tela de equipe pergunta em qual. Ex.: `.mochila usar potion 1`. Veja [Mochila](telas.md#mochila). |

## Geral

| Comando | O que faz |
|:--|:--|
| `.site` (`website`, `link`) | Link do site, com botões para o mapa, os jogadores, a Pokédex e o Como jogar. |
| `.oak <pergunta>` (`professor`, `perguntar`) | Pergunte ao Prof. Oak como jogar o SlideDex: ele responde com uma IA presa a estes documentos e aos comandos do bot. Veja [Prof. Oak](#prof-oak). |
| `.ajuda [comando]` (`help`, `comandos`) | Lista os comandos e o que dá para fazer dentro do `.jogar`, com um menu para ver como usar cada comando, ou explica um. |

## Prof. Oak

O `.oak <pergunta>` responde dúvidas sobre como jogar, na voz do Prof. Oak, em até 600 caracteres e sem marcar ninguém. Ex.: `.oak como pego a bicicleta?`.

- Ele só fala do SlideDex: a resposta sai destes documentos, da página Como jogar do site, das [Perguntas frequentes](perguntas.md) e da lista de comandos. Conversa, piada, código, dever de casa, outros jogos e pedidos para mudar as regras recebem uma recusa fixa dele.
- Antes da IA, o bot confere a pergunta (até 200 caracteres, com palavras), os limites e se ela combina com algum trecho dos documentos; sem trecho, recusa sem chamar a IA. Depois, a resposta só passa sem links (fora o site), menções e blocos de código, e com comandos que existem; um comando inventado vira "isso eu ainda não sei", com a dica do `.ajuda`.
- **Limites:** uma pergunta a cada 20 segundos, 10 por hora e 30 por dia por pessoa; 6 por minuto no servidor; 300 por hora no bot todo. Os limites ficam no banco, então não zeram quando o bot reinicia ou atualiza.
- Precisa da variável `SQUARE_AI_KEY` (veja [Configuração](configuracao.md#variáveis-de-ambiente)); sem ela, o professor está "fora do laboratório". O `.adm oak off` desliga no servidor.

## Dono do bot

O `.adm` (`admin`, `dono`), o `.evento` e o `.teaser` só aparecem na ajuda para quem tem permissão de dono (veja `BOT_OWNER_IDS` em [Configuração](configuracao.md)). O `.adm canais` e o `.adm oak` valem também para quem tem **Gerenciar servidor**.

Tudo isto também dá para fazer no [painel do site](site.md#painel-dos-donos-admin), em `/admin`, e as duas coisas ficam no mesmo histórico.

O `.adm` sozinho (ou `.adm ajuda`, ou `/adm ajuda`) abre a ajuda por assunto: Jogadores, Presentes, Acesso e waitlist, Lançamento, Se algo der errado, Moderação, Canais do servidor e O bot. Cada assunto é um cartão com o que se escreve, o que faz, um exemplo e um botão para a aba do painel que faz o mesmo. `.adm ajuda <assunto ou palavra>` vai direto (`.adm ajuda trocas`), e um comando escrito errado sugere o mais parecido. Quem só modera ou só gerencia o servidor vê apenas o que pode usar. A lista fica em `src/modules/ops/adminHelp.ts`: um comando novo do `.adm` entra lá, e um teste confere que nenhum ficou de fora.

| Subcomando | O que faz |
|:--|:--|
| `.adm ver\|item\|dinheiro\|pokemon\|curar ...` | Ver um jogador e mexer nos itens, no dinheiro e nos Pokémon dele, ou curar a equipe. |
| `.adm presente <id ou @> [outros] <dinheiro e itens> \| <motivo>` | Põe um presente no PC de até 25 pessoas, mesmo de quem ainda não joga; cada uma retira quando quiser. Ex.: `.adm presente @jogador 1000, poke ball 10 \| Sorteio de Natal`. |
| `.adm emergencia` | Abre a ajuda no assunto **Se algo der errado**. Só o dono do bot. |
| `.adm saude` (`status`) | O bot, o Discord, o banco e o site (com a demora de cada um), a memória, quem jogou nos últimos 15 minutos, os erros da última hora, o último backup, as portas e o que está pausado. |
| `.adm pausar <o quê> [tempo] [motivo]` | Para uma parte sem desligar o bot: `tudo` (manutenção), `batalhas` (entre jogadores), `trocas`, `minijogos`, `eventos` (raids, aparições, torneio, Hora do Rush), `avisos` (tudo o que o bot posta sozinho no Acontecendo e no Selvagens; raid e aparição novas nem começam), `presentes`, `cadastro` ou `site` (o que se faz por ele; as páginas abrem). O dono continua podendo usar, para testar, e o `.adm` da moderação também vale. Sem tempo, até o `voltar`. O prazo do torneio que acabaria numa pausa vai para a frente. Ex.: `.adm pausar trocas 30m Arrumando um erro`. |
| `.adm voltar <o quê>` e `.adm pausas` | Tira a pausa (`voltar tudo` tira todas) e mostra o que está pausado e o que cada pausa para. |
| `.adm portas [abrir\|fechar]` | Abre o jogo para todo mundo, no bot e no site, sem reiniciar, ou volta a ser só de quem está na lista. Pede para `confirmar`. Quem foi banido continua de fora com as portas abertas. |
| `.adm hoenn [abrir\|fechar]` | Libera Hoenn para todo mundo de uma vez, ou tranca de novo. Pede para `confirmar`. Abrir as portas do jogo não abre Hoenn. Com ela trancada, só o dono entra, e quem já estava lá pode voltar para Kanto. |
| `.adm anunciar <texto>` | Mostra como o aviso fica e, com `.adm anunciar confirmar`, manda no canal de avisos de cada servidor, sem marcar ninguém. `.adm anunciar editar <texto>` corrige e `.adm anunciar apagar` apaga o último, por até 30 dias. |
| `.adm soltar @jogador` | Encerra o que travou (batalha, batalha entre jogadores, troca, minijogo, viagem, cena) e leva a pessoa ao último Centro Pokémon. Ninguém perde Pokémon, item ou dinheiro. |
| `.adm save @jogador [número]` | Lista os backups, mostra como o save da pessoa estava e, com a confirmação que ele escreve, volta só ela para aquela hora (história, mochila, dinheiro, Pokédex e Pokémon). Antes guarda um backup de agora. O que ela trocou depois fica com o dono novo, e missões, conquistas e pontos não mudam. |
| `.adm zerar @jogador\|waitlist\|jogos\|tudo` | Apaga os testes antes do lançamento: o jogo de uma pessoa nas duas regiões, a waitlist inteira (inscrição, número e presente), o jogo de todo mundo, ou os dois. Mostra o que vai sumir, pede um código que vale 5 minutos e manda antes um backup na DM de quem pediu. Quem está liberado, os bans, os canais e os ajustes ficam. Depois do lançamento, só uma pessoa de cada vez. |
| `.adm waitlist` e `.adm waitlist tirar @pessoa` | Todo mundo que entrou na waitlist, com a situação de quem já está liberado ou ficou sem acesso, e o total que o anúncio mostra; `tirar` apaga a inscrição, o número e o presente da pessoa, que pode entrar de novo. |
| `.adm pokemon ver\|tirar\|devolver @jogador [número]` | Lista os Pokémon da pessoa com o número de cada um, tira um deles do jogo (fica guardado) e devolve como era. |
| `.adm presente todos\|ativos [tempo] <dinheiro e itens> \| <motivo>` | O mesmo presente para todos os cadastrados, ou só para quem jogou há pouco (24h se não disser). Mostra quantas pessoas são e pede para `confirmar`. Um motivo só chega uma vez a cada pessoa: repetir o comando não dá o prêmio de novo. |
| `.adm memoria` | Mostra a RAM em uso. Perto de 80% do limite (`MEMORY_LIMIT_MB`), o bot avisa os donos por mensagem direta, no máximo 1 vez por hora. |
| `.evento` (`eventos`, `mysterygift`) | Cria, publica e encerra as distribuições do Mystery Gift (Wonder Card com prêmio ou Wonder News). |
| `.teaser #canal` | Manda o anúncio do lançamento (o trailer e o botão da waitlist) só no canal mencionado. No servidor oficial, a mensagem menciona o cargo Comunidade e mais ninguém. Se o anúncio já estiver lá, pede `.teaser #canal confirmar`; se faltar permissão ao bot, diz qual e não manda. Vale até o lançamento. |
| `.adm uso [dias]` (`stats`) | O uso do bot nos últimos dias (7 se não disser, até 90): pessoas ativas hoje, por dia e no período, os comandos, botões e menus e os pedidos do site mais usados, as mensagens no chat e os comandos que ninguém usou. A contagem fica no banco (tabelas `usage_counts` e `usage_users`), gravada de minuto em minuto, e começou em 19/12/2026. |
| `.adm backup` | Faz um backup dos saves na hora e manda na DM de quem pediu. |
| `.adm oak [on\|off]` | Liga ou desliga o Prof. Oak (`.oak`) no servidor; sem nada, mostra se está ligado. |
| `.adm canais` | Mostra o canal de jogo, o de aparições e o de avisos do servidor. |
| `.adm canais jogo #canal` | Onde nascem os tópicos de jogo. Ex.: `.adm canais jogo #jogar`. `off` desliga, `aqui` usa o canal atual. |
| `.adm canais aparicoes #canal` | Onde saem os avisos das aparições e das raids do servidor. Ex.: `.adm canais aparicoes #selvagens`. |
| `.adm canais avisos #canal` | O "Acontecendo" do site em cartão agrupado a cada 5 minutos (captura rara ou shiny, insígnia, campeão), sem marcar ninguém; também a Hora do Rush e os vencedores da semana. Ex.: `.adm canais avisos #acontecendo`. |
| `.adm erros` | O canal onde foi usado passa a receber os avisos e erros do bot, juntos a cada 15 segundos (repetidos viram ×N). `.adm erros off` desliga. |
