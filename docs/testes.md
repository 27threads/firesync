# Testes e esteira

Nov 14, 2026 · vale para todo código do projeto

## Regras

1. **TDD em todo o desenvolvimento.** O teste vem antes do código: escreva o teste, veja ele falhar (vermelho), escreva o mínimo de código para ele passar (verde) e melhore o código com o teste passando (refatorar).
2. **Todo bug ganha um teste antes da correção.** Encontrou um bug: escreva um teste que reproduz o bug e **falha**. Corrija. O teste passa e fica no repositório para o bug nunca voltar. Um PR de correção sem esse teste não entra.
3. **Todo PR com código roda a esteira** e só entra na `main` se ela passar (RNF08).
4. **A cobertura só sobe.** O mínimo fica no arquivo de configuração. Quando a cobertura medida passar do mínimo, suba o mínimo no mesmo PR.
5. **Testes testam comportamento, não implementação.** Entrada e saída pela interface pública. Nada de testar função privada ou contar chamadas internas. Assim dá para refatorar sem quebrar teste.
6. **Sem código morto.** Import, variável, função ou classe sem uso, e código comentado, não entram. A esteira checa com o `ruff` (regras F, configuradas no `ruff.toml`) e com o `vulture`. Se for um falso positivo, ignore só aquela linha (`# noqa: <regra>`) e escreva o motivo. No front, quando existir, o mesmo vale com `noUnusedLocals` e `noUnusedParameters` no TypeScript.
7. **A `main` é protegida.** Só entra por PR e só com todos os jobs da esteira verdes.

## Tipos de teste

| Tipo | O que testa | Onde | Velocidade | Precisa de |
| --- | --- | --- | --- | --- |
| **Unidade** | Regras puras: filtros, faixa P5–P95, origem do mês, intensidade, alerta, janelas | `data-pipeline/test_pipeline.py`, `backend/tests/domain/` | milissegundos | nada |
| **Caso de uso** | A aplicação com adaptadores falsos nas portas (arquitetura hexagonal) | `backend/tests/application/` | milissegundos | nada |
| **Contrato** | O `api-exemplo.json` e o `alert_rules.json` seguem as regras do `api.md` | `backend/tests/contract/` | milissegundos | nada |
| **Integração** | O código com um Postgres de verdade: importação, SP substituindo NRT, agregação, job NRT com o FIRMS simulado | `data-pipeline/test_banco.py`, `data-pipeline/tests/` | segundos | PostGIS (Docker) |
| **Jornada de usuário (E2E)** | O site inteiro, do jeito que o usuário usa: escolher área, ver calendário, alerta, export | `frontend/e2e/` | segundos por jornada | navegador (Playwright) |

**Proporção:** muitos testes de unidade, alguns de integração e poucas jornadas. As jornadas são lentas e, quando falham, não dizem onde está o erro. A unidade diz na hora.

### Testes de unidade ou caixa-preta?

Os dois, com papéis diferentes. **Não vale trocar os testes de unidade por caixa-preta.**

- Os testes de unidade daqui **já são caixa-preta no nível da função**: chamam a função pública com uma entrada e conferem a saída, sem olhar a implementação. O que não pode é teste caixa-branca, preso aos detalhes internos, porque ele quebra a cada refatoração.
- Só com caixa-preta do sistema inteiro (as jornadas), cada caso de borda vira uma jornada lenta: 29 de fevereiro, 13 cenários, pixel saturado do MODIS. Elas também precisam do site, da API e do banco no ar, e quando falham não dizem qual regra quebrou.
- As jornadas garantem que as peças funcionam juntas. A unidade garante que cada regra está certa.

## TDD na prática: testes que vêm antes do código

Os testes da API e do front foram escritos no repositório antes das telas e dos endpoints:

- **`backend/tests/domain/` e `backend/tests/application/`:** a especificação do núcleo da API (faixa P5–P95, origem e satélite do mês, intensidade, alerta, janelas, IDs H3, calendário). Os valores foram calculados à mão. As especificações implementadas, incluindo o alerta da issue #59, executam sem `xfail`. Novas especificações ainda não implementadas podem usar `xfail(strict=True)`; ao implementar, remova o marcador.
- **`frontend/e2e/responsivo.spec.ts`:** R3–R6 e R8–R10, medidas de layout em 375 px e 768 px no modo demo: texto dos gráficos com pelo menos 10 px, calendário sem rolagem lateral, botões de 44 px na tela de toque, link da curva de detecção, controles do mapa do hero sem se cobrir, página sem rolagem lateral e números dos eixos sem corte. A R7 (toque no segundo mapa) saiu com esse mapa no #149; a R1 e a R2 (texto ao lado do globo do Sobre) saíram com esse globo, que virou a abertura da primeira visita (`frontend/e2e/abertura.spec.ts`, A1 a A8: A6 e A7 medem a roda do mouse no desktop: só rolar para cima aproxima, no globo e no mapa, e o resto de um giro não faz a passagem de volta entre globo e mapa; A8 confere que os botões do mapa têm o mesmo tamanho e peso de letra).
- **`frontend/e2e/jornadas.spec.ts`:** jornadas J1, J3–J9, J12 (bioma achado na busca do mapa vira o calendário) J13 (estado achado pela sigla vira o calendário com o contorno dele), J14 (o pino é arrastado do botão até o mapa, a pessoa diz se é equipe de combate ou centro de comando, ajusta a latitude digitando, e o ponto continua lá na próxima visita) e J15 (o comando cria a operação, adiciona uma equipe e vê o código e o link do WhatsApp, o ponto de outra equipe chega do servidor e o centro de comando marcado aqui vai no lote) e J16 (sem sinal, a equipe marca o ponto e a atualização, o botão Operação mostra quantos esperam, o informe aparece em QR, a linha recebida por SMS entra na fila e tudo sobe sozinho quando a rede volta) e J17 (a equipe registra em combate com dois toques de campos do informe e vê o resumo na lista; o comando marca a frente prevista) e J18 (o comando baixa o CSV, manda o relatório por e-mail e encerra a operação; o painel mostra só o relatório) e J19 (com o service worker ligado, o mapa abre de novo sem sinal, com os pontos da operação; fica em `e2e/semSinal.spec.ts`, e as outras jornadas rodam com o service worker bloqueado para as rotas simuladas valerem), ativas e passando com a API simulada no desktop e no celular. J2 (desenhar no mapa), J10 e J11 (lista "Where to look first") saíram com o segundo mapa no #149; desenhar no mapa do hero e a lista de prioridades ainda não têm jornada. `backend/tests/e2e/` acrescenta duas jornadas (desktop/celular) com front, proxy, API HTTP e PostGIS sintético, sem interceptar endpoints.
- **`frontend/e2e/responsivo.spec.ts`:** R3–R6 e R8–R10, medidas de layout em 375 px e 768 px no modo demo: texto dos gráficos com pelo menos 10 px, calendário sem rolagem lateral, botões de 44 px na tela de toque, link da curva de detecção, controles do mapa do hero sem se cobrir, página sem rolagem lateral e números dos eixos sem corte. A R7 (toque no segundo mapa) saiu com esse mapa no #149; a R1 e a R2 (texto ao lado do globo do Sobre) saíram com esse globo, que virou a abertura da primeira visita (`frontend/e2e/abertura.spec.ts`, A1 a A7: A6 e A7 medem a roda do mouse no desktop: só rolar para cima aproxima, no globo e no mapa, e o resto de um giro não faz a passagem de volta entre globo e mapa).
- **`frontend/e2e/jornadas.spec.ts`:** jornadas J1, J3–J9, J12 (bioma achado na busca do mapa vira o calendário) J13 (estado achado pela sigla vira o calendário com o contorno dele), J14 (o pino é arrastado do botão até o mapa, a pessoa diz se é equipe de combate ou centro de comando, dá um nome, registra uma atualização com status e comentário, ajusta a latitude digitando, e o ponto e a atualização continuam lá na próxima visita) e J15 (o comando cria a operação, adiciona uma equipe e vê o código e o link do WhatsApp, o ponto de outra equipe chega do servidor e o centro de comando marcado aqui vai no lote) e J16 (sem sinal, a equipe marca o ponto e a atualização, o botão Operação mostra quantos esperam, o informe aparece em QR, a linha recebida por SMS entra na fila e tudo sobe sozinho quando a rede volta) e J17 (a equipe registra em combate com dois toques de campos do informe e vê o resumo na lista; o comando marca a frente prevista) e J18 (o comando baixa o CSV, manda o relatório por e-mail e encerra a operação; o painel mostra só o relatório) e J19 (com o service worker ligado, o mapa abre de novo sem sinal, com os pontos da operação; fica em `e2e/semSinal.spec.ts`, e as outras jornadas rodam com o service worker bloqueado para as rotas simuladas valerem), ativas e passando com a API simulada no desktop e no celular. J2 (desenhar no mapa), J10 e J11 (lista "Where to look first") saíram com o segundo mapa no #149; desenhar no mapa do hero e a lista de prioridades ainda não têm jornada. `backend/tests/e2e/` acrescenta duas jornadas (desktop/celular) com front, proxy, API HTTP e PostGIS sintético, sem interceptar endpoints.

### Jornadas de usuário

| # | Jornada | Requisito |
| --- | --- | --- |
| J1 | Escolhe uma região pronta e vê o calendário de 2003 até hoje, com o crédito ao FIRMS | RF06, RF08 |
| J2 | Desenha uma área no mapa e recebe o calendário dela | RD01 |
| J3 | Digita latitude, longitude e raio | RD02 |
| J4 | Área fora da cobertura mostra aviso, nunca um calendário de zeros | contrato |
| J5 | Vê os últimos 7 dias contra o normal da época, com a hora da atualização | RF11, RD07 |
| J6 | Mês estimado mostra a faixa de incerteza, e o mês incompleto vem marcado | RD03, contrato |
| J7 | Baixa o pacote de auditoria | RF13 |
| J8 | Dado com mais de 6 h mostra aviso de desatualizado | RNF07 |
| J9 | Muitos pedidos seguidos mostram aviso amigável, não erro | RNF06 |

Cada jornada roda no desktop e no celular. Os seletores usam papéis e textos acessíveis (`getByRole`, `getByLabel`), o que também cobra a acessibilidade (RD04, RNF05).

## Cobertura de linhas

| Parte | Medida | Mínimo | Onde fica o mínimo |
| --- | --- | --- | --- |
| `data-pipeline/` | Linhas e ramos, juntando unidade e integração | **75%**, o medido na esteira do PR #77 (backtest do alerta com o teste das fórmulas) | `data-pipeline/.coveragerc` |
| `backend/src/` | Linhas e ramos | **97,1%**, após as rotas HTTP e os testes com PostGIS sintético | `.github/workflows/ci.yml` |

O `eda.py` (análise exploratória) fica fora da cobertura. Download, `stage`, `clean` e `cadastrar` dependem do FIRMS e do IBGE, e são as próximas partes a ganhar teste.

## A esteira (GitHub Actions)

Arquivo: `.github/workflows/ci.yml`. Roda em todo PR e em todo push na `main`.

**PR só de documentação.** Se todos os arquivos mudados no PR terminam em `.md`, os jobs de teste são pulados (aparecem como "skipped", que a proteção da `main` aceita). Nenhum teste lê `.md`. Basta um arquivo de outro tipo para tudo rodar, inclusive o `docs/api-exemplo.json`, que o contrato testa. Push na `main` sempre roda tudo. Quem decide é o `.github/scripts/roda_testes.sh`, testado pelo `test_roda_testes.sh`. Não troque isso por `paths-ignore` no gatilho: sem o workflow rodar, os checks obrigatórios ficam esperando e o PR trava.

| Job | O que roda |
| --- | --- |
| **Só documentação?** | Testa o filtro e decide se os outros jobs rodam |
| **Código morto** | `ruff check .` (imports, variáveis e redefinições sem uso) e `vulture` (funções, classes e variáveis nunca usadas), fora dos testes |
| **Pipeline · unidade** | `test_pipeline.py` |
| **Pipeline · integração com PostGIS** | Migrations aplicadas duas vezes (precisam rodar de novo sem erro), `test_banco.py`, job NRT com o FIRMS simulado e o relatório de cobertura, que aparece no resumo do job |
| **API · contrato e especificação TDD** | Contrato do `api-exemplo.json` e do `alert_rules.json`, mais a especificação do domínio. As especificações já implementadas não usam `xfail`. Com código em `backend/src/`, também a cobertura mínima de 97,1% com PostGIS |
| **Front · unidade e jornadas** | As jornadas compilam. Com o front criado (`frontend/package.json`), roda os testes de unidade (Vitest), o build (com `tsc`, que barra variável e parâmetro sem uso), sobe o site e roda as jornadas no Chromium |

## Como rodar no seu computador

```bash
# pipeline: unidade
cd data-pipeline && pip install -r requirements-dev.txt && python test_pipeline.py
```

```bash
# pipeline: integração (precisa de Docker)
docker run -d --rm --name firesync-db-teste -e POSTGRES_PASSWORD=teste -e POSTGRES_DB=firesync_teste -p 5434:5432 postgis/postgis:16-3.4
```

```bash
cd data-pipeline && TEST_DATABASE_URL=postgresql://postgres:teste@localhost:5434/firesync_teste python test_banco.py
```

```bash
# API: unidade e contrato; integração exige um PostGIS descartável
pip install -r backend/requirements-dev.txt
TEST_DATABASE_URL=postgresql://usuario@localhost/banco_descartavel python -m pytest backend/tests -rxX --cov=backend/src --cov-branch --cov-fail-under=97.1
```

```bash
# jornadas: listar (e rodar, quando o front existir)
cd frontend/e2e && npm ci && npx playwright test --list
```

As rotas do informe de campo (`/ops`, inclusive `estado`, `lote` e o informe comprimido) têm testes de contrato com um repositório em memória (`backend/tests/contract/test_ops_routes.py`) e o adaptador do Postgres, de integração (`test_field_repository.py`). No front, a fila do celular, a mistura do estado do servidor com os pontos deste aparelho e o link de entrada são testados em `src/hero/operation.test.ts` e `src/hero/useOperation.test.tsx`; o painel da operação, em `src/hero/OperationPanel.test.tsx`. O esquema do informe de campo (migration 008: opções de cada campo, informe repetido, cascata, prazo de apagar e papéis do banco) é testado em `backend/tests/integration/repositories/test_informe_campo_schema.py`, no banco do job da API. O teste do job NRT (`data-pipeline/tests/`) precisa de um banco próprio, com "teste" no nome, porque apaga as tabelas.

```bash
# código morto (a partir da raiz)
pip install ruff vulture && ruff check . && vulture data-pipeline backend/src backend/vulture_whitelist.py --exclude "tests,test_*.py" --min-confidence 60
```

O arquivo `backend/vulture_whitelist.py` registra apenas as entradas públicas já usadas pelos testes (repositório PostgreSQL e `CalendarService.calculate`). Como a análise exclui testes, esses usos não seriam vistos. A lista inclui também a fábrica Uvicorn e callbacks registrados pelo FastAPI; é explícita, justificada por símbolo e não faz parte do pacote instalado.

O teste `backend/tests/contract/test_api_contract.py` usa `TestClient` por padrão. Com `API_URL`, também executa um smoke test HTTP dos cinco endpoints. A carga sintética C2 é gerada por `backend/scripts/demo_data.py`; comandos em [backend/README.md](../backend/README.md). A verificação com a carga real pertence ao Eduardo: [roteiro](validacao-api-eduardo.md). O nível de alerta da issue #59 tem testes ativos do piso contínuo, tendência, indisponibilidade de dados e resposta HTTP; não há `xfail` restante no domínio.

### Paridade do alerta (issue #64)

`backend/tests/unit/domain/test_alert_parity.py` compara `recent_result` com `avaliar` e `nivel_da_regra` do backtest usando a mesma série diária sintética e a mesma configuração. Verifica soma, mediana, P75, tendência e nível; cobre piso contínuo, igualdade dos limiares, tendência empatada, exclusão do próprio ano, virada do ano, borda inicial da cobertura e 29/02. O extra `test` do backend instala pandas para importar o backtest, sem dependência nova em produção.

As datas comparadas são de 2024: a API usa somente anos anteriores, enquanto o estudo usa os demais anos até 2024, incluindo posteriores quando a data avaliada é mais antiga. Essa diferença de referência é intencional. O teste avalia uma data por vez; para 29/02, ajusta apenas a agenda de avaliação do estudo, sem mudar o calendário dominical de produção. Usa cobertura contínua e nenhuma falha; janelas incompletas no início da série ficam fora dos dois cálculos. Falhas de satélite continuam cobertas pelos testes próprios da API.
