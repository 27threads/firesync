# RFC 0006: Para onde o fogo vai, água e caminho até a frente (fase 3)

- **Status:** Aceita pelo Weberson em 15/12/2026 (decisões abaixo). A revisão do Mateus deixou de ser exigida: o Weberson decide no PR.
- **Autor:** Claude Code, a pedido do Weberson
- **Data:** 2026-12-11

Fase 3 do plano do produto aprovado pelo Weberson em 09/12/2026: responder ao comandante três perguntas que hoje ele resolve no rádio e no olho:

1. **Para onde o fogo vai nas próximas 6, 12 e 24 h, e o que ele ameaça?**
2. **Quanto ele cresceu desde a última passagem do satélite?**
3. **Onde há água e pista para a aeronave, e quanto tempo a equipe leva da base até a frente?**

Depende da fase 2 ([RFC 0005](0005-informe-de-campo.md)) só em dois pontos: a base de onde a rota parte pode ser o centro de comando da operação, e a projeção e a rota ficam guardadas no celular junto com a operação. O resto funciona fora de uma operação, para qualquer pessoa no mapa.

## O que já existe

| Peça | Onde | Serve para |
|---|---|---|
| Rothermel (1972) com Albini (1976), chama de Byram e tática de Andrews e Rothermel | `frontend/src/hero/fireBehavior.ts` | Velocidade de avanço da cabeça (m/min) e chama, hoje para três vegetações ao mesmo tempo, porque o card não sabe qual é a do lugar |
| Previsão horária de vento, rajada, temperatura e umidade para 3 dias (Open-Meteo, GFS) | `frontend/src/hero/forecast.ts` | O tempo de cada hora da projeção |
| Inclinação e altitude (Terrarium, AWS) | `frontend/src/hero/terrain.ts` | O efeito do morro no Rothermel |
| Frentes: pixels vizinhos do VIIRS viram um fogo, com contorno, potência e hora | `frontend/src/hero/fireFronts.ts` | O ponto de partida da projeção e a medida do crescimento |
| Estrada e água mais perto do foco (OpenStreetMap, Overpass) | `frontend/src/hero/access.ts` | Hoje só a distância em linha reta, até 5 km |
| Histórico do VIIRS no banco desde 2012 | tabela `focos` | Testar a projeção contra o que o satélite viu depois (seção "Antes de mostrar") |

## 1. Para onde o fogo vai (6, 12 e 24 h)

### Como calcular

**Proposta: a elipse de cada frente, hora a hora, no navegador.** É o método do FARSITE e do FlamMap, com o que o card já calcula:

1. **Vegetação do lugar:** uma classe de cobertura do solo no ponto escolhe o modelo de combustível (campo, cerrado ou floresta). Hoje o card mostra os três; com isso, mostra o do lugar e deixa os outros como referência (seção "Vegetação").
2. **Cada hora da previsão:** vento, temperatura e umidade daquela hora entram no Rothermel e dão a velocidade da cabeça. A umidade alta da noite já freia o fogo pelo próprio modelo (umidade do combustível de Simard).
3. **Forma:** o vento na altura da chama dá a razão comprimento/largura da elipse de Anderson (1983), como o FARSITE aplica ([documentação técnica](https://owfflammaphelp62.firenet.gov/LegacyFARSITE/Tech_Elliptical_Dimensions.htm)): `LB = 0,936·e^(0,2566·U) + 0,461·e^(−0,1548·U) − 0,397`, com `U` em mi/h. Dela saem as velocidades do flanco e da cauda. A fórmula será conferida num teste contra os números publicados do BehavePlus antes de entrar.
4. **Crescimento do contorno:** cada canto do contorno atual avança como uma pequena elipse virada para onde o vento sopra naquela hora (princípio de Huygens). Somando as horas, saem três contornos: 6, 12 e 24 h.
5. **Morro:** a inclinação entra no Rothermel pelo ponto da frente. Não há grade de relevo na primeira versão.

**O que esse método não sabe (e o card diz):**
- a vegetação muda no caminho; ele usa a do ponto da frente;
- rio, estrada, aceiro e área já queimada param o fogo; ele não vê;
- fagulhas abrindo focos à frente;
- fogo de copa;
- os modelos de combustível são dos EUA e não foram calibrados para o Brasil. A tese do INPE que calibrou um simulador no Parque Nacional das Emas ([sid.inpe.br, 2012](http://mtc-m16d.sid.inpe.br/col/sid.inpe.br/mtc-m19/2012/11.01.13.13/doc/publicacao.pdf)) é a referência mais próxima para a calibração; um estudo em eucalipto achou o Rothermel subestimando o fogo ([UFLA](https://www.researchgate.net/publication/273489681_MODELAGEM_MATEMATICA_E_AVALIACAO_DO_COMPORTAMENTO_DO_FOGO_EM_LITEIRA_DE_EUCALIPTO)).

**Alternativa descartada por agora: simulação em grade no servidor**, com o [ELMFIRE](https://firelab.berkeley.edu/software) ou o [Cell2Fire](https://arxiv.org/abs/1905.09317), ambos abertos. Veem a vegetação e as barreiras célula a célula, mas pedem um mapa de combustível do Brasil inteiro em grade, processamento na VPS e calibração que ninguém fez para o Cerrado. Fica como passo seguinte se o teste da elipse mostrar que ela erra por causa das barreiras.

### Como aparece

- **No card da frente:** "Em 6 h pode avançar até 1,8 km para nordeste · em 24 h, 5 km", com a hora do cálculo e a previsão usada.
- **No mapa:** os três contornos (6, 12 e 24 h), em linhas finas, **só quando a frente está selecionada**. Com 2.000 frentes num dia, desenhar todas cobriria o mapa.
- **O que está no caminho:** cidades, estradas principais, unidades de conservação e terras indígenas dentro do contorno de 24 h, com a hora estimada em que o contorno chega a cada uma ("Estrada BR-070 em ~5 h").
- **Texto fixo, sempre visível junto da projeção:** "Estimativa pelo vento previsto e pelo tipo de vegetação. Não vê rios, aceiros nem áreas já queimadas." Nada de "validado" ou "precisão".

### Vegetação

Duas fontes possíveis, ambas abertas:

| | MapBiomas (Coleção anual, 30 m) | ESA WorldCover (10 m, 2021) |
|---|---|---|
| Classes | Do Brasil: formação florestal, savânica, campestre, pastagem, agricultura… | Globais: árvores, arbustos, campo, agricultura… |
| Atualização | Anual | Um ano só (2021) |
| Como ler um ponto | A conferir: precisa de arquivo em formato que permita ler um ponto sem baixar o Brasil inteiro (COG) ou de um job que grave a classe por célula no banco | Arquivos COG abertos na AWS, lidos por ponto |

**Recomendo o MapBiomas**, porque separa savana de campo e de floresta, que é justamente a escolha do modelo de combustível. A forma de ler o ponto precisa ser conferida antes do passo 1.

## 2. Quanto cresceu desde a última passagem

Para cada frente, comparando as passagens do VIIRS das últimas 24 h (com 3 satélites, cerca de 6 passagens por dia sem nuvem) e as leituras do GOES-19 a cada 10 min:

- **área do contorno** em cada passagem e a diferença ("cresceu 3,2 km² desde a passagem da 01:40");
- **para onde andou:** a direção e a distância entre o centro dos pixels novos e o contorno anterior ("andou ~1 km para nordeste");
- **velocidade observada** (km/h), que vira o alerta do mapa (seção 4).

É o mesmo princípio do [FEDS da NASA](https://gis.earthdata.nasa.gov/image/rest/services/FireTracking/Fire_Events_Data_Suite_Fire_Perimeters_nrt/MapServer/0), que acompanha cada fogo a cada 12 h a partir do VIIRS, com o limite que a NASA declara: nuvem e fumaça escondem pixels e fazem o fogo parecer menor. O card diz "sem leitura nesta passagem" quando não houve pixel, em vez de "parou".

## 3. Antes de mostrar: o teste contra o passado

A projeção só aparece para todos depois de testada contra o que aconteceu de verdade, com os dados que já estão no banco:

1. Para fogos de temporadas passadas (por exemplo, agosto a outubro de 2024 no Cerrado e na Amazônia), calcular a projeção de 12 h a partir de cada passagem, com a previsão do tempo arquivada daquele dia (o Open-Meteo guarda previsões antigas; a conferir para os anos escolhidos).
2. Comparar com os pixels que o VIIRS viu nas 12 h seguintes:
   - quantos pixels novos caíram dentro do contorno projetado;
   - quanto o contorno exagerou (área projetada sobre a área que de fato teve fogo);
   - separado por bioma, por vegetação e por força do vento.
3. Escrever o resultado em `docs/`, com o que deu errado, e combinar com a equipe o mínimo para publicar.

Para não enganar a nós mesmos: o teste usa só dados que existiam na hora (previsão daquele dia, pixels até aquela passagem), separa os anos usados para ajustar dos usados para conferir e compara com uma referência simples, um círculo que cresce na velocidade média observada. Se a elipse não for melhor que o círculo, ela não entra.

## 4. Alerta no mapa

O plano de 09/12 trocou o alerta "acima do usual" por **velocidade de avanço** e **proximidade de áreas públicas**. Com as seções 1 e 2:

- **Avançando rápido:** velocidade observada (seção 2) ou projetada (seção 1) acima de um limite, por exemplo 1 km/h, a combinar.
- **Perto de gente:** o contorno de 6 h encosta numa cidade, numa estrada principal, numa unidade de conservação ou numa terra indígena.
- A frente ganha um anel no mapa e sobe na fila de triagem, com o motivo escrito ("avançando ~1,4 km/h · Vila X em ~4 h").

## 5. Água e pista para a aeronave

No Brasil, o combate aéreo usa sobretudo o avião Air Tractor AT-802F, que reabastece em pista, e helicópteros com balde (Bambi Bucket, de 400 a 500 litros), que enchem em açude, rio ou lagoa perto do fogo ([Agência Minas](https://www.agenciaminas.mg.gov.br/noticia/aeronaves-da-policia-militar-apoiam-acoes-do-governo-de-minas-de-combate-aos-incendios/); [Diário do Pará](https://diariodopara.com.br/para/graesp-integra-esforco-para-combater-focos-de-incendios-no-territorio-paraense)). O card da frente ganha uma seção "Apoio aéreo":

- **Água para helicóptero:** os 3 pontos de água mais perto da frente (lagoas, represas e rios largos do OpenStreetMap; a base de massas d'água da ANA, a conferir), com distância e tempo estimado de ida e volta. O tempo usa uma velocidade de helicóptero configurável.
- **Pista para avião:** os aeródromos mais perto, públicos e privados, do cadastro aberto da ANAC, com comprimento e piso da pista quando o cadastro trouxer. A ANAC publica as duas listas; falta conferir se o arquivo traz coordenadas e pista ([metadados da ANAC](https://www.anac.gov.br/dadosabertos/areas-de-atuacao/aerodromos/aerodromos-metadados-do-cadastro-de-aerodromos-publicos-pdf/@@display-file)).
- **Lagoa para avião anfíbio:** só lagoas longas, com o limite da norma americana para anfíbios ([NWCG PMS 518](https://www.nwcg.gov/announcement/general/nwcg-standards-for-water-scooping-operations-pms-518)). Fica marcada como opcional, porque esses aviões são raros no Brasil.

Não achei norma do Prevfogo com profundidade mínima de açude para o balde. O card não promete que o ponto serve: mostra o que existe no mapa e a distância, e a decisão é do piloto.

## 6. Da base até a frente

- **Bases:** o centro de comando da operação (fase 2), os quartéis de bombeiros do OpenStreetMap e bases que o comando cadastrar. As bases do Prevfogo, do ICMBio e dos bombeiros não estão em dados abertos que eu tenha achado.
- **Rota de carro** até o ponto de estrada mais perto da frente, com distância e tempo, usando um roteador do OpenStreetMap (decisão abaixo). Estrada de terra e trilha entram com velocidade menor.
- **O último trecho a pé:** da estrada até a frente, em linha reta, com o tempo pela função de caminhada de Tobler, que considera a inclinação. O card diz que é linha reta.
- **Sem sinal:** a rota é calculada na base, com sinal, e fica guardada no celular com a operação.

| Roteador | O que pede | Observação |
|---|---|---|
| Valhalla na própria VPS | Arquivo do Brasil da Geofabrik e memória na VPS (estimativas de blog falam em 4 a 8 GB) | Sem limite de uso nem conta; precisa medir a VPS |
| OSRM na própria VPS | Mais memória que o Valhalla e um processamento demorado | Mais rápido nas respostas |
| openrouteservice hospedado | Uma conta e uma chave | Tem limite diário de uso; ninguém da equipe precisa manter servidor |

As estimativas de memória são de blogs ([comparativo](https://www.pistack.xyz/posts/2026-04-25-graphhopper-vs-osrm-vs-valhalla-self-hosted-routing-engines-guide-2026/); [requisitos do openrouteservice](https://giscience.github.io/openrouteservice/run-instance/system-requirements)). Precisam ser medidas com o arquivo do Brasil.

## Plano (um PR por passo, testes antes do código)

| Passo | O que entra | Pronto quando |
|---|---|---|
| 1 | Vegetação no ponto e o card mostrando só o modelo do lugar | O card de um fogo no Cerrado mostra "Cerrado" e os outros como referência |
| 2 | Crescimento entre passagens | O card mostra a área, a direção e a velocidade observadas, e "sem leitura" quando faltou pixel |
| 3 | Elipse hora a hora (só cálculo, sem tela) | Testes contra números do BehavePlus e contra casos feitos à mão |
| 4 | Teste contra o passado | Resultado em `docs/` e decisão da equipe sobre publicar |
| 5 | Projeção no card e no mapa, com o que está no caminho | Só depois do passo 4 aprovado |
| 6 | Alerta no mapa por velocidade e proximidade | A fila de triagem sobe a frente e diz o motivo |
| 7 | Apoio aéreo: água e pistas | O card lista água e pistas com distância e tempo |
| 8 | Rota da base até a frente e trecho a pé | Rota e tempo no card e no mapa, guardados para uso sem sinal |

## Decisões (Weberson, 15/12/2026)

1. **Método da projeção:** elipse calculada no navegador.
2. **Regra para publicar:** a projeção só aparece depois do teste contra o passado (passo 4), com o mínimo combinado no PR desse passo.
3. **Fonte da vegetação:** MapBiomas.
4. **Roteador:** Valhalla na VPS, depois de medir a memória dela. Se não couber, a decisão volta para o Weberson.
5. **Bases:** não há lista do Prevfogo, do ICMBio nem dos bombeiros. A rota parte do centro de comando da operação (fase 2), dos quartéis de bombeiros do OpenStreetMap ou de uma base que o comando cadastrar no mapa.
