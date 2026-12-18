# Site

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

Junto com o bot há o site [slidedex.squareweb.app](https://slidedex.squareweb.app) (`.site` manda o link). Ele sobe com `npm run site` e fica em `src/site`.

## O que tem

- Mapa de Kanto e das Sevii Islands com os jogadores.
- Pokédex, golpes e itens.
- Um guia de como jogar, com os comandos separados por assunto.
- Os tipos aparecem com os mesmos ícones do bot (os emojis FOGO, ÁGUA… do Discord), não com etiquetas recriadas em CSS.
- Login com o Discord, que libera a [viagem pelo site](viagem.md#pelo-site) e a tela [Personagem](personagem.md).

## Mapa

- O seletor **Ir para…** tem busca e organiza os lugares por cidade, rota e ilha, cada um com os prédios e andares de dentro.
- Abrir o mapa já leva até você (a não ser que o link aponte para outro lugar).
- O botão **Ir até mim**, na barra de cima e também junto do zoom, volta para você já com zoom de perto (até o boneco, se estiver viajando).
- No celular, a pinça segue os dedos, com zoom e arrastar ao mesmo tempo.
- O mapa se atualiza sozinho: os outros jogadores a cada 5 segundos e, para quem entrou, o próprio progresso assim que o bot salva algo novo. Com a aba escondida, para.

### Painéis

- **O que você pode fazer agora:** agrupa as pessoas e itens por lugar (o seu primeiro), com as iguais juntas ("Pescador ×3" leva a cada um, um de cada vez).
- **Você está aqui** (e o painel de cada lugar já visitado): lista os destinos com o tempo de cada um, para [viajar](viagem.md#pelo-site).

## Visual do FireRed

- Títulos, menu, botões e etiquetas na fonte do jogo, gerada pelo próprio site a partir da fonte do GBA (em `/fonte/frlg.ttf`), sempre em tamanhos que são múltiplos dos pixels originais.
- As caixas com a moldura das janelas do jogo, a faixa vermelha no topo e o cursor ▶ nos menus.
- O texto longo continua na fonte normal para ficar fácil de ler.

## Bot e site

- O bot manda as posições dos jogadores e busca os pedidos de viagem feitos no site com o `SITE_SYNC_TOKEN` (veja [Configuração](configuracao.md#variáveis-de-ambiente)).
- O login com Discord usa `DISCORD_CLIENT_SECRET` e `SITE_SESSION_SECRET`, só no processo do site.
