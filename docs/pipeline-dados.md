# Pipeline de dados — o que já foi feito (frente A)

Nov 14, 2026 · branch `a-importador`

## Resumo

O histórico do FIRMS já está baixado e não depende do pedido do Archive Download. Usamos os **resumos anuais por país** (Brasil, versão SP) até 2025 e a **API** para 2026. Um pipeline em Python cadastra as regiões de calibração (os 6 biomas do IBGE) no banco, mantém todos os focos da cobertura (Brasil inteiro), aplica os filtros de qualidade do time de dados e gera uma análise exploratória por satélite.

O banco de teste tem o schema (A4), as regiões cadastradas (A6) e o histórico completo em `focos`, carregado pelo importador com upsert (A5 e A7). Os `agregados`, a série do INPE e o job NRT também estão prontos (seções abaixo).

## Arquitetura atual

```
regioes.json ──▶ python pipeline.py cadastrar ──▶ `regioes` + `celula_regiao` (6 biomas)
                                                        │ (bbox e cobertura vêm daqui)
FIRMS (arquivos anuais por país + API)                  ▼
            │  python pipeline.py download
            ▼
data/raw/country/   CSV do país da cobertura, 1 por sensor e ano (SP, com `type`)
data/raw/api/       CSV de 5 em 5 dias, bbox da cobertura (2026 SP + NRT, NOAA-21)
data/raw/ibge/      polígonos
            │
            ▼  python pipeline.py stage    (sem filtro de qualidade, sem coluna de região)
data/staged/{modis,viirs}/   parquet por arquivo: só pontos dentro da cobertura (Brasil),
                             colunas normalizadas
            │
            ├──▶ python eda.py            → reports/eda.html + CSVs de contagem
            │
            ├──▶ python pipeline.py importar → tabela `focos` (tudo, upsert) + `cobertura`
            │
            ▼  python pipeline.py clean    (filtros do time de dados)
data/processed/{modis,viirs}_{main,lowconf}/satellite=…/daynight=…/year=…/
            + data/processed/clean_report.json (quantas linhas cada filtro tirou)
```

Tudo roda **um arquivo de cada vez**, porque o histórico (~30 milhões de focos no recorte) não cabe na memória de uma vez.

| Arquivo | O que faz |
| --- | --- |
| `data-pipeline/pipeline.py` | `cadastrar`, `download`, `stage`, `importar`, `sem_dados`, `inpe`, `clean` |
| `data-pipeline/agregar.py` | `focos` → `agregados` e `agregados_diarios` |
| `data-pipeline/job_nrt.py` | Rodada do job NRT (a cada 3 h no `Dockerfile` desta pasta) |
| `data-pipeline/migrations/` | Schema do banco ([banco.md](banco.md)) |
| `data-pipeline/regioes.json` | Entrada do `cadastrar`: os 6 biomas (nome, fonte do polígono, URL, campo e valor). Só o `cadastrar` lê este arquivo |
| `data-pipeline/eda.py` | Análise exploratória por satélite, antes dos filtros |
| `data-pipeline/test_pipeline.py` | Self-check dos filtros com casos sintéticos |
| `data-pipeline/test_banco.py`, `data-pipeline/tests/` | Testes de integração num Postgres descartável ([testes.md](testes.md)) |
| `data-pipeline/requirements.txt` | Dependências |

## De onde vêm os dados

| Fonte | Período | Como | Observação |
| --- | --- | --- | --- |
| `data/country/modis/{ano}/modis_{ano}_Brazil.csv` | 2000–2025 | download direto, sem chave | Terra + Aqua juntos; versão `6.03` (C6.1 SP) |
| `data/country/viirs-snpp/...` | 2012–2025 | idem | versão `2` (SP) |
| `data/country/viirs-jpss1/...` (NOAA-20) | 2018–2025 | idem | |
| NOAA-21 | — | **não existe** arquivo por país | só pela API |
| API `/api/area/csv/{KEY}/{FONTE}/{bbox}/{dias}/{data}` | 2026 e NOAA-21 desde 03/2023 | MAP_KEY, no máximo 5 dias por chamada | SP até ~jul/ago 2026, NRT depois |

Disponibilidade consultada em 14/11/2026 (`/api/data_availability`):

| Fonte | SP até | NRT até |
| --- | --- | --- |
| MODIS | 2026-08-31 | 2026-11-14 |
| VIIRS S-NPP | 2026-07-31 | 2026-11-02 (encerrado) |
| VIIRS NOAA-20 | 2026-07-31 | 2026-11-14 |
| VIIRS NOAA-21 | 2026-07-31 (SP desde 2023-03-01) | 2026-11-14 |

Diferenças de formato que o `normalize` corrige:

- A API devolve `acq_time` sem zero à esquerda (`14` em vez de `0014`). Sempre UTC.
- A API escreve a versão do MODIS como `61.03`. O arquivo por país usa `6.03`.
- O Archive Download NRT do VIIRS usa `brightness`/`bright_t31`. O SP usa `bright_ti4`/`bright_ti5`.
- **NRT não tem a coluna `type`.** Linhas NRT ficam com `type` vazio e `provisional = True`.

**Variáveis:** `FIRMS_MAP_KEY` e `DATABASE_URL`, como variáveis de ambiente ou no arquivo `data-pipeline/.env` (fora do git).

## Importador (`importar`)

Lê o `stage` (ou um CSV/ZIP do FIRMS passado como argumento) e grava em `focos` **tudo o que está na cobertura**, sem filtro de qualidade. Os filtros entram depois, na agregação.

| Etapa | Regra |
| --- | --- |
| Satélite | `Terra`, `Aqua`, `N` → `SNPP`, `N20`, `N21`. Valor desconhecido faz o arquivo falhar |
| Confiança | VIIRS `l`/`n`/`h` → baixa/nominal/alta. MODIS `< 30` baixa, `30–79` nominal, `≥ 80` alta |
| Data e hora | `acq_date` + `acq_time` (HHMM, UTC) → `datahora_utc` |
| Qualidade | `NRT` se o arquivo vem de uma fonte `*_NRT` (com qualquer versão) ou se a versão termina em `NRT`, `URT` (ultra real-time) ou `RT` (real-time); senão `SP`. A fonte manda porque o FIRMS muda o texto da versão sem avisar: em 11/2026 a fonte NRT passou a mandar `2.1URT`. Versão fora do padrão (número, com ou sem `NRT`/`URT`/`RT` no fim) gera o aviso `firms_unknown_version` no log |
| H3 | célula na resolução da tabela `config` (o banco recusa outra) |
| Chave única | (`satelite`, `lat`, `lon`, `datahora_utc`): `INSERT ... ON CONFLICT DO UPDATE`. Repetidos no mesmo arquivo viram uma linha |
| Transação | um arquivo por transação: entra inteiro ou não entra |
| `cobertura` | período do arquivo por satélite, gravado para todas as regiões (a cobertura é o país, não o bioma), sempre ampliando. Usar a data do último foco de cada bioma confundiria "zero focos" com "sem dados" |

Reimportar o mesmo arquivo não duplica: tudo vira "atualizado".

**SP substitui NRT.** O NRT só vale depois do último dia SP de cada satélite. Depois de cada arquivo, o importador apaga os focos NRT de dias que já têm SP (as coordenadas mudam um pouco no reprocessamento, então a chave única não junta os dois e o mesmo fogo contaria duas vezes). O `download` também apaga o arquivo NRT que ficou todo dentro do período SP. A migration `003_focos_nrt.sql` cria um índice só dos focos NRT, ordenado pelo tempo (12 MB), que deixa isso rápido e também atende a camada de focos recentes da API (issue #5).

Teste com os ZIPs de 2024 do repo (Brasil, SP), em ~3 min:

| Satélite | Plano de extração | Importado | Diferença |
| --- | --- | --- | --- |
| Aqua | 319.074 | 318.716 | −0,11% |
| Terra | 208.820 | 208.585 | −0,11% |
| S-NPP | 1.935.740 | 1.932.612 | −0,16% |
| NOAA-20 | 1.988.404 | 1.985.271 | −0,16% |
| NOAA-21 | 1.948.842 | 1.945.784 | −0,16% |

A diferença são focos fora dos 6 biomas (mar e ilhas). A reimportação do MODIS deu 0 novos e 527.301 atualizados. Os 6,4 milhões de focos de 2024 ocupam **1,7 GB** com os índices, então o histórico inteiro do Brasil deve passar de 6 GB.

### Carga completa no banco de teste (14/11/2026)

`python pipeline.py importar` em todo o `data/staged/` (Brasil, 2000 a 14/11/2026): 511 arquivos, **46,4 milhões de focos**, **12 GB** com os índices, 56 min, sem erro. Nenhum dia tem SP e NRT do mesmo satélite.

| Satélite | SP | NRT |
| --- | --- | --- |
| Aqua | 6.219.189 (2002-07-04 a 2026-08-31) | 73.685 (2026-09-01 a 11-14) |
| Terra | 3.834.371 (2000-11-01 a 2026-08-31) | 48.203 |
| S-NPP | 19.359.047 (2012-01-20 a 2026-07-31) | 531.308 (até 2026-11-02) |
| NOAA-20 | 10.971.288 (2018-04-01 a 2026-07-31) | 581.203 |
| NOAA-21 | 4.211.423 (2023-03-01 a 2026-07-31) | 566.272 |

Na VPS, reservar ~30 GB livres para o banco.

## Série do INPE (`pipeline.py inpe`, tarefa A2)

Baixa o histórico mensal de focos do INPE (Programa Queimadas) e soma por **bioma × ano × mês**, com o satélite de referência de cada mês (`satelite`: NOAA-12 até jun/2002, AQUA_M-T depois; comparar só dentro do mesmo satélite) e `parcial` no mês que ainda não acabou, em [`data-pipeline/referencia/inpe_mensal_biomas.csv`](../data-pipeline/referencia/inpe_mensal_biomas.csv) (versionado, 45 KB, 6 biomas, 1998 até a véspera). É o JSON que a página `data.inpe.br/queimadas/estatisticas` carrega. O satélite de referência do INPE é o **AQUA_M-T desde 04/07/2002** (NOAA-12 antes), o mesmo que a gente usa.

Conferência com o nosso Aqua na Amazônia (2003–2025, mesmos filtros dos `agregados`):

| Medida | Resultado |
| --- | --- |
| Correlação mês a mês (276 meses) | 0,998 |
| Correlação ano a ano | 0,997 |
| Mês de pico igual | 23 de 23 anos |
| Nossa contagem / INPE | 1,05 (0,94 a 1,10 por ano) |
| 5 anos mais altos | INPE: 2004, 2005, 2007, 2003, 2006. Nosso: 2005, 2004, 2007, 2003, 2024 |

A forma da curva é a mesma, que é o critério do plano de extração. Os ~5% a mais vêm de o FIRMS e o INPE processarem o Aqua de jeitos diferentes. A validação da série **harmonizada** (B6) é da frente B e usa este mesmo CSV.

## Job NRT (`job_nrt.py`, issue #5)

Mantém o banco atualizado sem a carga inteira. Cada rodada leva ~30 s:

1. baixa as últimas 48 h de `VIIRS_NOAA20_NRT` e `VIIRS_NOAA21_NRT` no bbox da cobertura;
2. `importar` (upsert: o que já está no banco vira "atualizado"). Tudo entra como NRT; uma linha SP para a rodada antes de gravar, porque o SP apagaria o NRT do satélite (bug de 17/11/2026);
3. `agregar` só dos meses da janela (dois meses quando a janela cruza a virada);
4. `sem_dados`;
5. grava `config.atualizado_em`.

Trava no banco: se uma rodada ainda está rodando, a próxima sai sem fazer nada. Testado: rodada real (739 focos novos), segunda rodada sem duplicar (0 novos), trava ocupada e uma rodada dentro do container, ligada ao banco pela rede do Docker.

Na VPS ele roda no container do `Dockerfile` desta pasta, com um laço de 3 h (compose em [banco.md](banco.md)). Em bash, local:

```bash
python job_nrt.py
```

## Nome do lugar (`lugares.py`)

Quem está no campo pensa em município, unidade de conservação ou terra indígena, e não em célula H3. O `lugares.py` cruza cada célula de resolução 4 da cobertura (as mães das células de `celula_regiao`) com três camadas oficiais, listadas em `lugares.json`, e troca a tabela `lugares_celula` (migration 006) inteira numa transação. A API só lê e devolve o `place` de cada item de `alerts.priority` ([api.md](api.md)).

| Camada | Fonte | Regra |
| --- | --- | --- |
| Município e UF | IBGE, Malha Municipal 2024 | O que contém o centro da célula. Na costa e na fronteira, o que mais cobre a célula |
| Unidades de conservação | MMA, CNUC (2024) | As que cobrem 1% da célula ou mais (≈ 18 km²), da maior para a menor parte, até 3 nomes. O CNUC grava em maiúsculas: o nome vira título, com as siglas (APA, RPPN, ARIE) em maiúsculas |
| Terras indígenas | Funai, `tis_poligonais` (WFS, com `maxFeatures`, sem ele o servidor responde 403; em 09/12/2026 respondeu 403 mesmo com ele) | A mesma regra das unidades de conservação |

**Divisas dos estados no mapa do site.** `python lugares.py --estados ../frontend/public/brazil-states.geojson` (sem banco) junta os municípios da mesma malha do IBGE por UF, simplifica em ~1 km, tira as ilhas menores que ~12 km² e grava o contorno externo de cada estado, com o ponto da sigla dentro dele. Os municípios simplificados não encostam perfeitamente, e a união saía com buracos falsos (1.070 só no Pará): eram quase todo o peso do arquivo, que caiu de 1,6 MB para 243 KB (73 KB comprimido). O arquivo fica versionado no front; refazer só com malha nova do IBGE.

**Contorno das 5 regiões para a busca do site.** `python lugares.py --regioes ../frontend/public/brazil-regions.geojson` (sem banco) faz o mesmo por região do IBGE (Norte, Nordeste, Centro-Oeste, Sudeste, Sul). Na busca unificada, escolher uma região manda esse contorno à API como a área do painel. Ele sai da união dos municípios, e não da soma dos estados: estados vizinhos dividem a divisa, e a soma seria um polígono inválido para a API. Os 5 contornos são válidos e o maior (Norte) dá ~100 mil células H3 de resolução 6, abaixo do limite de 250 mil da API. São 128 KB, baixados só quando a pessoa escolhe uma região.

**Índice da busca por nome no site.** `python lugares.py --busca ../frontend/public/places-index.json` (sem banco) grava cada município, unidade de conservação e terra indígena como `[nome, tipo, UF, oeste, sul, leste, norte]`: `m`, `u` ou `t`, a caixa em volta com 3 casas (~110 m). Um nome em vários polígonos vira um lugar só, com a caixa de todos. A UF de uma área protegida é a do município onde cai um ponto da sua maior parte. O site baixa o arquivo só quando a pessoa toca na busca (609 KB, 187 KB comprimido). A versão de 09/12/2026 tem 5.573 municípios, 2.717 unidades de conservação e 655 terras indígenas. O geoserver da Funai responde 403 a downloads automáticos: o `tis_poligonais.zip` (shapefile) foi baixado à mão na página de geoprocessamento da Funai e posto em `data/raw/funai/` antes de rodar o comando.

A parte da célula é medida em área (projeção South America Albers Equal Area), não em graus. Lidas só as colunas usadas: outras colunas dos arquivos da Funai e do MMA têm texto cortado no meio de um caractere e quebram a leitura.

Medido em 23/11/2026 com as camadas reais: 4.773 células no Brasil em 8 s (mais ~80 s para ler as camadas); 9 sem município (centro e célula no mar ou no país vizinho) e 2.840 com unidade de conservação ou terra indígena. Os arquivos (~260 MB) são baixados em `data/raw/` na primeira rodada, fora do git. As camadas mudam pouco: rodar de novo só quando o IBGE, o MMA ou a Funai publicarem versão nova.

## Logs estruturados (`logs.py`, RNF07)

Todo o pipeline (`pipeline.py`, `agregar.py`, `job_nrt.py`) escreve **uma linha JSON por evento** em stderr, que o `docker compose logs` já junta. Nada de `print`: o que importa para depurar tem nome de evento e campos.

```json
{"ts": "2026-11-14T21:00:03.120511Z", "level": "info", "logger": "firesync.job_nrt", "event": "nrt_run_finished", "run_id": "3f2a9c1b7d4e", "duration_ms": 28411, "detections_inserted": 739, "detections_updated": 12, "nrt_replaced_by_sp": 0, "updated_at": "2026-11-14T21:00:02Z"}
```

- `ts` em UTC. Nomes de evento e de campo em inglês, porque o repositório é público.
- Todos os eventos de uma rodada do job NRT levam o mesmo `run_id`. Para seguir uma rodada: `docker compose logs job-nrt | grep '"run_id": "3f2a9c1b7d4e"'`.
- Erro: `level` `error`, com `error_type`, `error_message` e `traceback`. No job NRT, o `step` diz onde parou (`setup`, `download`, `import`, `missing_days`, `aggregate`).
- `LOG_LEVEL=DEBUG` mostra também as decisões de rotina (arquivo já baixado, parquet em dia, cada chamada HTTP com a URL mascarada). O padrão é `INFO`.
- A MAP_KEY nunca entra no log: URL do FIRMS só passa por `mask_key`, e um teste confere isso.

Pontos de decisão registrados:

| Evento | Onde | O que decide ou mostra |
| --- | --- | --- |
| `nrt_run_skipped` (warning) | job NRT | Outra rodada segura a trava: esta sai sem fazer nada |
| `nrt_run_started`, `nrt_download_done`, `nrt_run_finished` | job NRT | Fontes, bbox, bytes baixados, focos novos e atualizados, NRT trocado por SP, duração e o `updated_at` gravado |
| `nrt_run_failed` (error) | job NRT | Etapa onde parou. O `atualizado_em` não muda, a API segue com a rodada anterior |
| `import_file_done`, `import_file_skipped` | `importar` | Tipo do arquivo (MODIS ou VIIRS), linhas lidas, dentro da cobertura, chaves repetidas, satélites, período, novos, atualizados |
| `nrt_replaced_by_sp` | `importar` | Quantos focos NRT saíram porque o SP do satélite chegou |
| `aggregate_started`, `aggregate_window_done`, `aggregate_finished` | `agregar` | Satélite escolhido para cada trecho de meses, focos que entram no calendário (`detections`), linhas mensais e diárias (Aqua não entra no diário), escopo parcial ou completo e se o `data_version` mudou |
| `firms_availability`, `download_api_chunk`, `nrt_file_superseded_by_sp` | `download` | Último dia SP e NRT de cada fonte, trecho baixado de novo por estar perto do fim da disponibilidade, NRT apagado porque o SP chegou |
| `stage_file_done`, `stage_skipped` | `stage` | Linhas no bbox e dentro da cobertura, arquivo sem focos |
| `clean_done` | `clean` | Quantas linhas cada filtro tirou |
| `missing_days_loaded` | `sem_dados` | Dias sem dado por satélite e o último dia SP usado na regra |
| `region_registered`, `regions_removed` (warning) | `cadastrar` | Células de cada região. Região removida apaga, em cascata, as células, os agregados e os fatores dela |
| `command_started`, `command_finished`, `command_failed` | `pipeline.py <etapa>` | Início, duração e erro de cada etapa rodada pela linha de comando |

Os logs da API (endpoint, tempo, número de células, status HTTP) ficam com a frente C, quando a API existir.

## Agregação (`agregar.py`, tarefa B4)

Monta `agregados` a partir de `focos`, em SQL, dentro do banco. É a contagem **bruta**: os fatores são aplicados na API. Fica num módulo separado do importador, como pede o `tarefas.md`.

| Regra | Valor (de [importacao-regioes.md](importacao-regioes.md)) |
| --- | --- |
| Satélite do mês | jan/2003 a jan/2012: Aqua. fev/2012 a out/2026: S-NPP. nov/2026 em diante: NOAA-20. Um por mês, nunca a soma |
| Confiança | só nominal e alta |
| `type` | `type ≠ 0` sai. NRT não tem `type` e fica, provisório ([regras-variaveis.md](regras-variaveis.md)) |
| FRP | vazio, zero ou negativo sai |
| Região | bioma da célula, por `celula_regiao` (cada célula num bioma só) |
| Mês sem focos | não tem linha (a API preenche zero) |
| Antes de 2003 | não entra (Terra fora) |

Cada execução apaga os meses do intervalo e grava de novo numa transação, então rodar duas vezes dá o mesmo resultado. Na mesma transação ela refaz `agregados_diarios` (só VIIRS, por dia, issue #8) e grava a versão em `config` (issue #15, ver [banco.md](banco.md)). As mesmas regras de limpeza existem em pandas no `clean`: mudou uma, mude a outra.

Resultado no histórico completo: 4,68 milhões de linhas (553 MB) em 2,5 min. A soma de `focos_brutos` bate exatamente com os focos filtrados de cada satélite: Aqua 2.711.134, S-NPP 17.883.306, NOAA-20 60.062.

| Consulta | Tempo |
| --- | --- |
| Calendário de uma área de ~100 × 100 km (241 células) | 2–9 ms |
| Calendário da Amazônia inteira (110 mil células) | ~0,8 s (meta do `api.md`: < 1,5 s) |
| Focos recentes, 7 dias, bbox da Amazônia, agrupados por célula | 19 ms com cache (466 ms frio) |
| Focos recentes, 24 h, bbox da Amazônia | 1 ms |

## Filtros de qualidade (`clean`)

Implementados conforme as especificações de filtro do time de dados.

| Regra | MODIS | VIIRS |
| --- | --- | --- |
| `type = 0` (só vegetação) | remove o resto | remove o resto |
| NRT sem `type` | mantém, `provisional = True` | idem |
| `frp` vazio, zero ou negativo | remove | remove |
| Duplicata exata (`latitude`, `longitude`, `acq_date`, `acq_time`, `satellite`) | remove | remove |
| Confiança baixa | `< 30` → arquivo `lowconf` | `l` de dia → arquivo `lowconf` |
| Confiança baixa à noite | — | `l` + `N` removido (Anomalia do Atlântico Sul) |
| Alta confiança | — | coluna `high_conf` (pixel saturado, FRP menos preciso) |
| Pontos vizinhos | **não** junta | **não** junta (fogo grande vira vários pixels) |
| `scan`, `track` | sem filtro | sem filtro |
| Separação dia/noite e satélite | partição `daynight=`/`satellite=` | idem |

## O que os dados mostraram

### Funil de 2020 (Amazônia + Pantanal)

| Etapa | MODIS | VIIRS S-NPP |
| --- | --- | --- |
| Dentro do bbox | 359.792 | 1.470.841 |
| Dentro das regiões | 221.539 | 921.361 |
| `type ≠ 0` removidos | 1.623 | 3.916 |
| `frp ≤ 0` removidos | 33 | 287 |
| `l` à noite removidos | — | 0 |
| **Arquivo principal** | **205.568** | **853.173** |
| Arquivo de baixa confiança | 14.315 | 63.983 |

### Histórico completo após o `clean`

| | MODIS (Terra + Aqua) | VIIRS (S-NPP + NOAA-20 + NOAA-21) |
| --- | --- | --- |
| Dentro das regiões | 5.274.745 | 18.039.745 |
| `type ≠ 0` removidos | 79.984 | 73.666 |
| `frp ≤ 0` removidos | 425 | 6.129 |
| Duplicatas exatas | 0 | 7 |
| `l` à noite | — | 0 |
| **Principal** | **4.890.798** | **16.811.011** |
| Baixa confiança | 303.538 | 1.148.932 |

### Por satélite (antes dos filtros, Amazônia + Pantanal)

| Satélite | Período | Focos | % noite | % NRT sem `type` | FRP mediana | Pixel (`scan`) mediano |
| --- | --- | --- | --- | --- | --- | --- |
| MODIS Terra | 2000-11 → 2026-11 | 1,94 mi | 46% | 1,5% | 17 MW | 1,30 km |
| MODIS Aqua | 2002-07 → 2026-11 | 3,33 mi | 11% | 1,3% | 26 MW | 1,30 km |
| VIIRS S-NPP | 2012-01 → 2026-11-02 | 9,67 mi | 35% | 3,0% | 5,5 MW | 0,44 km |
| VIIRS NOAA-20 | 2018-04 → 2026-11 | 5,90 mi | 37% | 5,6% | 5,5 MW | 0,44 km |
| VIIRS NOAA-21 | 2023-03 → 2026-11 | 2,47 mi | 41% | 13% | 6,0 MW | 0,44 km |

### Razões anuais entre satélites (Amazônia)

| Ano | S-NPP / Aqua | NOAA-20 / S-NPP | NOAA-21 / NOAA-20 |
| --- | --- | --- | --- |
| 2012 | 6,0 | | |
| 2013 | 5,4 | | |
| 2014 | 5,8 | | |
| 2015 | 6,7 | | |
| 2016 | 5,9 | | |
| 2017 | 6,2 | | |
| 2018 | 5,8 | 0,91 (desde abril) | |
| 2019 | 6,2 | 0,98 | |
| 2020 | 7,0 | 0,99 | |
| 2021 | 5,9 | 0,99 | |
| 2022 | 5,9 | 1,04 | |
| 2023 | 6,1 | 1,00 | 0,99 (desde março) |
| 2024 | 6,2 | 1,03 | 0,99 |
| 2025 | **4,8** | 0,99 | 0,97 |
| 2026 (parcial) | 5,4 | 1,12 (S-NPP parou em 02/11) | 0,98 |

### Aqua × Terra como referência (Amazônia, 2012–2023)

| | contra o Aqua | contra o Terra |
| --- | --- | --- |
| Razão anual S-NPP/MODIS | 5,4 a 7,0 | 9,9 a 13,7 |
| Variação da razão mensal (desvio/média) | **0,20** | **0,44** |
| Correlação mensal com o S-NPP | 0,99 | 0,987 |

A série mensal do Terra tem correlação de 0,977 com a do Aqua (2003–2025).

### Tamanho da grade H3 (Aqua, 2002–2025)

| Resolução | Hexágono | Células com fogo | Linhas célula × mês |
| --- | --- | --- | --- |
| 4 | ~1.770 km² | 2.243 | 190 mil |
| 5 | ~253 km² | 11.305 | 508 mil |
| 6 | ~36 km² | 57.517 | 1,05 mi |
| 7 | ~5 km² | 294.237 | 1,85 mi |

Achados:

1. **`l` à noite = 0** em todos os satélites, inclusive no NRT recortado nas regiões. Esse filtro não muda nada aqui. Fica no código para regiões onde ele agir.
2. **Os filtros removem menos de 1%** dos focos. Duplicatas exatas e `frp ≤ 0` são praticamente zero.
3. **Terra e Aqua são bem diferentes.** Os horários de passagem não são os mesmos (Terra ~10:30/22:30 e Aqua ~13:30/01:30 no horário local), e por isso o Terra tem 46% dos focos à noite e o Aqua só 11%.
4. **A FRP mediana do VIIRS é ~5× menor que a do MODIS.** O VIIRS conta muitos fogos fracos que o MODIS não vê.
5. **A razão S-NPP/Aqua muda mês a mês.** Na Amazônia em 2020 foi de 3,7× (abril) a 9,5× (agosto). Tabela completa em `reports/razao_snpp_aqua.csv`. É o dado de entrada da harmonização (frente B).
6. **Os três VIIRS são equivalentes:** NOAA-20/S-NPP e NOAA-21/NOAA-20 ficam entre 0,97 e 1,04 nos anos completos. Isso confirma a regra "um VIIRS por período".
7. **Calibrar contra o Aqua é duas vezes mais estável que contra o Terra** (variação mensal de 0,20 contra 0,44), e o Terra repete a série do Aqua (correlação de 0,977).
8. **S-NPP/Aqua caiu para 4,8 em 2025**, contra ~6 nos anos anteriores. Pode ser efeito da deriva da órbita do Aqua (saiu do A-Train em 2022) ou só um ano de fogo diferente. Precisa ser investigado antes de congelar o fator.
9. No MODIS, **8.331 pares (4%)** de focos na mesma passagem ficam a menos de ~1 km um do outro. Pode ser o efeito "bow-tie" na borda da faixa ou fogos vizinhos de verdade. Não foram removidos.

## Como rodar

Comandos em bash, a partir de `data-pipeline/`:

```bash
pip install -r requirements.txt
python test_pipeline.py          # self-check dos filtros
TEST_DATABASE_URL=... python test_banco.py   # importar, SP x NRT, cobertura e agregar num Postgres descartável
python pipeline.py cadastrar     # precisa do banco com a migration aplicada
python pipeline.py download      # ~3,5 GB; retoma de onde parou
python pipeline.py stage
python pipeline.py sem_dados     # dias sem dado de satélite (FIRMS) -> dias_sem_dados
python pipeline.py inpe          # série mensal do INPE por bioma -> referencia/inpe_mensal_biomas.csv
python pipeline.py importar      # data/staged/ -> focos + cobertura (ou: importar arquivo.csv|.zip ...)
python agregar.py                # focos -> agregados (ou: agregar.py 2026-10 2026-11 para refazer só esses meses)
python lugares.py                # nome do lugar de cada célula res 4 -> lugares_celula (migration 006)
python eda.py                    # reports/eda.html (antes: pip install matplotlib)
python pipeline.py clean
```

Para adicionar uma região de calibração: acrescente uma entrada em `regioes.json` e rode `cadastrar`. Para outro país: troque `config.cobertura_pais` e rode `download` e `stage`. O código não muda.

## Diferenças em relação aos outros documentos

| Ponto | Documento diz | Este pipeline faz | Situação |
| --- | --- | --- | --- |
| Fonte do histórico | Archive Download (pedido) | Resumos anuais por país | Mesmo dado SP, sem fila de aprovação (A1) |
| NOAA-21 | Só reserva no NRT | Baixa também o SP desde 03/2023 | Extra, não atrapalha. É só não usar |
| Terra | Fora do cálculo | Baixado e mantido separado (`satellite=Terra`) | Confirmado. Escala da série: VIIRS, com Aqua só para 2003–2011 e calibração (PR #2) |
| Banco e H3 | Tabelas `focos`, `regioes`, `cobertura` com H3 | Schema (A4), `regioes` com os 6 biomas (A6) e histórico completo em `focos` (A5, A7) | Feito |
| Regiões | Amazônia (e Pantanal) | Cobertura = Brasil inteiro; regiões de calibração = 6 biomas | Decidido no PR #2 |

## Pendências e decisões em aberto

- [x] Terra fora do cálculo (decisão do time de dados, com base na tabela "Aqua × Terra"). O Terra continua baixado e separado
- [x] Escala da série: VIIRS. Aqua só para 2003–2011 e para a calibração (PR #2)
- [x] Só confiança nominal e alta entra em `agregados`. O arquivo `lowconf` do `clean` fica guardado, mas não entra no calendário nem no fator (PR #2)
- [x] Banco de dados: PostgreSQL
- [x] Resolução H3: 6 (aprovada no PR #2, ver [banco.md](banco.md))
- [ ] Investigar a queda de S-NPP/Aqua em 2025
- [x] Baixar a série mensal do INPE (A2, `pipeline.py inpe`)
- [x] Rodar `stage`, `eda` e `clean` no histórico completo
- [x] Importador para o banco (A4–A7)
