# RFC 0007: "Esta área" no mapa, segurança da equipe, resultado da operação e reconhecimento

- **Status:** Aprovada pelo Weberson em 11/12/2026 ("pode escrever a RFC 0007, pode seguir"), com as recomendações abaixo
- **Autor:** Claude Code, a pedido do Weberson
- **Data:** 2026-12-11

## Contexto e problema

Abaixo do mapa ainda está a página feita para o NASA Space Apps: "A área no mapa", o calendário de 2003 até hoje (um ano por linha, doze meses por coluna), downloads e o pacote de auditoria, e "Comparado ao usual da época". O Weberson, em 11/12/2026: está "bem fora da proposta", ruim de navegação e "nada intuitivo".

O que está errado:

1. **A área de baixo não acompanha o mapa.** Ela só muda quando se escolhe um lugar na busca ou se desenha uma área (`HERO_AREA_EVENT` em `App.tsx`). Quem arrasta o mapa até Goiás continua vendo o calendário da área anterior, que no começo é a Amazônia.
2. **O calendário mostra 24 anos × 12 meses de uma vez.** Responde a pergunta de quem pesquisa ("como foi cada mês desde 2003?"), não a do comandante ("o que esperar aqui agora?"), e gasta atenção.
3. **Downloads, pacote de auditoria e "Comparado ao usual"** foram feitos para os jurados do desafio.
4. **Para ver isso, o comandante sai do mapa**, que é a ferramenta principal dele.

## Decisões (Weberson, 11/12/2026)

| Decisão | Detalhe |
|---|---|
| A página de baixo sai | O contexto da área vai para um painel **"Esta área"** dentro do mapa |
| O painel segue o mapa | Mostra o que está na tela; com uma frente selecionada, mostra a frente |
| Histórico em poucas linhas | Sem o gráfico de 24 anos na tela do mapa |
| O calendário completo continua existindo | Vai para a página de Dados, com os downloads e o pacote de auditoria, para quem pesquisa |
| Reconhecimento sem ranking | Não premiar só a rapidez; um falso alarme bem informado também conta; conquistas só depois do combate |

## O painel "Esta área"

**Onde:** ao lado do mapa no computador; numa gaveta que sobe de baixo no celular. Abre pelo botão que hoje diz "Ver a temporada nesta área".

**Qual área:**
- com uma frente selecionada, a frente e um raio em volta;
- senão, o que está na tela, a partir do zoom 7 (cerca de 300 km de largura); a API recebe o retângulo da tela como `geojson`;
- mais longe que isso, o lugar escolhido na busca; sem busca, o painel pede para aproximar.
- O nome no topo diz qual é ("Na tela: perto de Goiânia" ou "Frente perto de Niquelândia").

### 1. Histórico do lugar (o que já dá para fazer com a API atual)

| Linha | De onde vem |
|---|---|
| "A temporada aqui costuma ir de julho a outubro, com pico em setembro" | `seasonality[]`: os meses cuja mediana passa de uma fração do mês mais forte |
| "Últimos 7 dias: 120 focos; nesta época costuma haver 80" | `recent.last_7_days` (contexto, não alerta, como decidido em 09/12) |
| "Este mês até agora: …" | `recent.month_to_date` |
| "Ver todos os anos" | Link para o calendário completo na página de Dados, com a mesma área |

### 2. Histórico que pede dado novo

- **"Última vez que este lugar queimou: setembro de 2024".** Área que queimou no ano passado tem pouco material para o fogo; área que queima todo ano costuma ser queima de pasto. Fonte: MapBiomas Fogo, área queimada por mês desde 1985 em 30 m ([MapBiomas](https://brasil.mapbiomas.org/en/metodo-mapbiomas-fogo/)). A conferir: se dá para consultar por ponto sem baixar o Brasil inteiro, ou se um job grava por célula no banco.
- **"Maiores incêndios aqui":** os três maiores, com data e área, das cicatrizes do MapBiomas Fogo.

### 3. O que ainda não dizemos ao comandante e reduz o dano

- **Melhor horário para atacar.** Com a previsão hora a hora e o Rothermel do card:
  - as horas em que a chama fica abaixo de 1,2 m, o limite do ataque direto com ferramenta manual na tabela de Andrews e Rothermel ("de 22h às 7h a chama fica baixa: janela para ataque direto");
  - as horas perigosas, com umidade abaixo de 30%, temperatura acima de 30 °C e vento acima de 30 km/h: a regra 30-30-30 dos brigadistas. É regra prática, não índice oficial do INPE ([Itatiaia](https://www.itatiaia.com.br/trends/30-30-30-o-alerta-que-todo-bombeiro-florestal-teme-ao-combater-incendios/)).
- **Zona de segurança da equipe.** Distância mínima de 4 vezes a altura da chama para o local de abrigo (Butler e Cohen, 1998; [NWCG](https://www.nwcg.gov/6mfs/operational-engagement/safety-zone-research)). Pesquisas mais novas (Page e Butler, 2017) pedem mais em vários casos, então o card diz que é o mínimo. Os números serão conferidos nos artigos originais antes de entrar.
- **Quem está no caminho.** Casas, escolas, postos de saúde, linhas de energia e granjas do OpenStreetMap dentro do caminho projetado. Depende da projeção da [RFC 0006](0006-avanco-agua-rota.md).
- **Para onde vai a fumaça.** As estradas e cidades na direção do vento a partir da frente: fumaça na estrada causa acidente e atrapalha a aeronave.

### 4. Resultado da operação (depende da fase 2 no ar)

- **Dos informes da equipe** ([RFC 0005](0005-informe-de-campo.md)): tempo da detecção até o primeiro ataque, do primeiro ataque até o controle, metros de aceiro.
- **Do satélite:**
  - **sem reignição:** nenhum foco novo do VIIRS ou do GOES dentro do contorno nas 48 h depois do "Extinto";
  - **área que queimou:** do MapBiomas Fogo, que sai semanas depois.
- **Bens protegidos:** casas e estradas que estavam no caminho projetado e não queimaram.
- **"Área que deixou de queimar"** (projeção sem combate menos o que queimou) **só depois que a projeção passar no teste contra o passado da RFC 0006.** Antes disso, o número seria um elogio inventado.

### 5. Reconhecimento (depende do item 4)

- **Resumo da operação ao encerrar:** frentes controladas, tempo até controlar, aceiro feito, sem reignição, ninguém ferido, por equipe e com o nome de cada uma.
- **Cartão em imagem** do resumo, para o WhatsApp, o Instagram e o LinkedIn. Também serve aos materiais de divulgação.
- **Reconhecimento do comandante:** "Bom trabalho, Equipe 3", que aparece no celular da equipe.
- **Marcos da temporada por equipe:** "10 frentes controladas", "30 dias sem reignição".
- **Cuidados:**
  - sem ranking entre equipes;
  - não premiar só a rapidez, que empurra ao risco;
  - um falso alarme bem informado também conta;
  - conquistas só depois do combate, nunca durante.

  Pontuação que premia só o que é fácil de contar pode esconder problemas e fazer a equipe esconder erros ([SafetyNow](https://ilt.safetynow.com/when-gamification-works-in-safety-training-and-when-it-backfires/?print=pdf)).

## Plano (um PR por passo, testes antes do código)

| Passo | O que entra | Depende de |
|---|---|---|
| 1 | Painel "Esta área" no mapa, seguindo a tela ou a frente, com a temporada e os últimos 7 dias; a página de baixo sai e o calendário completo vai para a página de Dados | — |
| 2 | Melhor horário para atacar e horas 30-30-30, no card da frente | — |
| 3 | Zona de segurança no card e no mapa | — |
| 4 | Para onde vai a fumaça | — |
| 5 | Última vez que queimou e maiores incêndios (MapBiomas Fogo) | Conferir o acesso ao MapBiomas Fogo |
| 6 | Quem está no caminho | RFC 0006, passo 5 |
| 7 | Resultado da operação | Fase 2 no ar |
| 8 | Resumo, cartão e reconhecimento | Passo 7 |

## O que não foi conferido

- O acesso por ponto ao MapBiomas Fogo.
- Os números de distância de segurança nos artigos originais (foram lidos os resumos).
- O tempo da API para o retângulo da tela no zoom 7; a meta da API é < 100 ms para ~100 × 100 km e < 1,5 s para a Amazônia inteira.
