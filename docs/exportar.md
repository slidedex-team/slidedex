# Exportar para os jogos oficiais

O `.exportar` (e o botão **Exportar** do Resumo) manda um arquivo **.pk3**: o Pokémon da terceira geração sozinho num arquivo, com os 80 bytes que o jogo guarda no PC (`struct BoxPokemon`), sem a cifra. É o formato que o PKHeX abre.

## O que fazer com o arquivo

1. Abra o seu save de FireRed, LeafGreen, Ruby, Sapphire ou Emerald no [PKHeX](https://projectpokemon.org/home/files/file/1-pkhex/).
2. Arraste o `.pk3` para uma vaga da caixa e salve.
3. Para um jogo mais novo, abra o save dele no PKHeX e arraste o mesmo `.pk3`: o programa converte se o Pokémon existir naquele jogo.

Os formatos `.pk1` e `.pk2` ficam de fora: a primeira e a segunda geração não têm natureza nem habilidade e usam outro sistema de IVs, então o Pokémon teria de ser inventado.

## O que vai no arquivo

Espécie, apelido, nível (pela EXP), golpes com PP e PP Up, IVs, EVs, natureza, habilidade, gênero, brilho, item, bola, amizade, treinador original (nome, gênero e OT ID), nível e lugar de encontro. O jogo de origem é o FireRed, ou o Emerald para os de Hoenn.

- **Personalidade:** no jogo, o brilho, a natureza, o gênero, a habilidade e a letra do Unown saem do número de personalidade. Um Pokémon que brilha por fora dela (os de evento) ganha no arquivo outro número, com todo o resto igual. O bot avisa quando isso acontece; no bot nada muda.
- **Letras:** o jogo só escreve as letras dele. Um acento que ele não tem sai sem o acento, e emoji sai do nome.
- **Verificador do PKHeX:** o arquivo abre e funciona, mas o verificador de legalidade pode marcar "Invalid". Ele confere se a personalidade, os IVs e o lugar saíram de um encontro do cartucho, e os Pokémon de evento, do chat e das raids do bot não saíram. Isso não impede de pôr num save, mas trocas online e o Pokémon HOME costumam recusar.
- **Lugar:** quem apareceu no chat não tem lugar no jogo e sai como encontro do destino.

O arquivo é uma cópia: o Pokémon continua no bot e nada do que acontecer com o arquivo volta para cá.

O código está em `src/domain/pokemon/pk3.ts` (os bytes) e `src/modules/pokemon/exportPk3.ts` (os números do jogo e a mensagem).
