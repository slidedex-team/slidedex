# Traduções (pt-BR)

[← Voltar ao README](../README.md) · [Todos os documentos](README.md)

Tudo é em português do Brasil, com os nomes próprios (Pokémon, golpes, itens, habilidades, lugares) em inglês, como nos jogos da época.

## Textos

- Os textos que o jogador lê ficam em `data/translations/pt-BR/`.
- Cada entrada guarda o `en` original e o `pt`.
- Se o texto em inglês mudar numa raspagem nova, o bot volta a mostrar o inglês até a tradução ser atualizada.
- O padrão de termos está em [`GLOSSARY.md`](../data/translations/pt-BR/GLOSSARY.md).
- `npm run translations:check` mostra a cobertura.

## Telas desenhadas

As telas também saem em português. O texto em inglês que vem pintado nos gráficos do FireRed e do Emerald é apagado e escrito de novo na hora de carregar, com a fonte e as cores do jogo (`src/modules/battle-render/localize.ts` e `relabel.ts`):

- **Batalha e equipe:** "Lv" vira "Nv", a etiqueta "HP" vira "PS" e os selos de status viram ENV, PAR, DOR, CON, QUE e DES.
- **Cartão de treinador:** CARTÃO DE TREINADOR, INSÍGNIAS e TREINADOR: nas duas versões.
- **Resumo** (`.equipe info`): os rótulos que o FireRed e o Emerald trazem desenhados em inglês (NAME, TYPE, ATTACK, PROFILE, STATS…) são redesenhados com a fonte do jogo: as pílulas e faixas (NOME, TIPO, ATAQUE, PERFIL, HABILIDADE, ATRIBUTOS, GOLPES, EFEITO, DESCRIÇÃO…), os ícones de tipo (FOGO, ÁGUA…) e de concurso (ESTILO, BELEZA, FOFURA, ESPERT, FORÇA) e as descrições dos efeitos de concurso. Natureza, habilidade e descrição dos golpes vêm traduzidas.
- **PC:** DADOS, EQUIPE, FECHAR e VOLTAR.
- **Troca:** Nv.
- **Caça-níqueis:** FICHAS e GANHO.
- **Pokédex:** os ícones de tipo da lista.
- **Créditos e Teachy TV:** FIM.
- **Fonte:** o til de "ã" e "õ" é montado a partir do "ñ" da fonte do jogo.
