# RFC 0005: Informe de campo (entrada das equipes, operação compartilhada e uso sem sinal)

- **Status:** Proposta do Weberson (10/12/2026), esperando a aprovação do Mateus no PR antes do merge
- **Autor:** Claude Code, a pedido do Weberson
- **Data:** 2026-12-09

Fase 2 do plano do produto: o **informe de campo**. A equipe confirma a frente (fogo real ou falso alarme) e manda ao comandante o que costuma passar pelo rádio. O comandante vê no mapa, num lugar só, onde está cada equipe e em que situação.

## Contexto e problema

Desde o PR #218, o mapa já tem o que a equipe precisa para informar:
- o pino de **equipe de combate** ou de **centro de comando**, arrastado até o lugar ou com a latitude e a longitude digitadas;
- **nome ou número** ("Equipe 3", "Brigada Alfa");
- **atualizações** com hora, status (A caminho, Em combate, Controlado, Extinto, Falso alarme) e ação ou comentário.

Mas tudo fica no `localStorage` de quem marcou. A equipe em campo marca no celular e o comandante não vê. Falta:

1. **Dividir**: o que uma equipe lança, o comando e as outras equipes da mesma operação veem.
2. **Saber quem lançou**: cada atualização com a equipe que mandou.
3. **Funcionar sem sinal**: em campo quase não há dados móveis. O informe tem que ser guardado no celular e enviado quando o sinal voltar.

Hoje a API **só lê** o banco: o usuário `firesync_api` tem só `SELECT` ([banco.md](../banco.md)) e não há login. Esta RFC muda isso, só para as tabelas novas do informe.

## Decisões já tomadas

| Data | Decisão | Quem |
|---|---|---|
| 09/12/2026 | Entrar tem que ser fácil. **Nada de e-mail com link** para a equipe | Weberson |
| 09/12/2026 | A operação **nunca fica aberta a todos**: só quem entrou com o código dela vê os pontos e os informes | Weberson |
| 09/12/2026 | Os campos do informe saem de pesquisa (seção "O que a equipe informa") | Weberson |
| 10/12/2026 | **Qualquer pessoa cria uma operação** no site, com limite por IP; sem convite | Weberson |
| 10/12/2026 | Os dados da operação são **apagados 90 dias depois de encerrar**, desde que antes dê para **baixar o relatório ou mandá-lo por e-mail** | Weberson |
| 10/12/2026 | O envio por e-mail usa um **serviço gratuito** (seção "Quanto tempo guardar e o relatório") | Weberson |
| 10/12/2026 | Os **campos do informe** ficam como na tabela de "O que a equipe informa" | Weberson |

## Objetivos / Não-objetivos

**Objetivos**
- **Operação:** o comandante cria uma operação (por exemplo, "Incêndio Serra do Rio Preto") e recebe um código para cada equipe.
- **Entrada fácil:** a equipe entra tocando num link, lendo um QR ou digitando o código. Não precisa de e-mail, senha nem cadastro.
- **Pontos e informes compartilhados:**
  - os pontos (equipe, centro de comando e frente prevista) e os informes ficam no servidor, ligados à operação e à equipe que lançou;
  - o mapa mostra os pontos de todas as equipes da operação.
- **Informe com os campos que o combate já usa:** os do Registro de Ocorrência de Incêndio (ROI) do Sisfogo e os da avaliação inicial usada no combate a incêndio florestal. Todos opcionais, um toque cada.
- **Sem sinal:**
  - o informe vai para uma fila no celular e sobe sozinho quando há rede;
  - a tela mostra o que ainda não subiu.
- **Frente prevista:** o comandante pode marcar antes o local previsto, e a equipe confirma ao chegar.
- **Relatório no fim:** ao encerrar, o comandante baixa o resumo da operação, já com os dados que o ROI pede.

**Não-objetivos (por agora)**
- Mapa inteiro sem sinal. Guardar imagens de satélite para uso offline pesa muito; fica para depois, só para a área da operação.
- Chat, áudio e fotos. Foto pesa e depende de sinal; pode entrar depois.
- Rastreamento contínuo do GPS da equipe. Só a posição que a equipe marca.
- Enviar direto ao Sisfogo. O Sisfogo só aceita instituições com termo de adesão assinado com o Ibama; o firesync gera o relatório para quem preenche o ROI.
- Conta pessoal com e-mail e senha.

## Proposta

### Como a equipe entra (passo a passo)

1. **Comandante, na base, com sinal:** abre o firesync, toca em **"Nova operação"** e dá um nome. Depois toca em **"Adicionar equipe"** para cada uma: "Equipe 1", "Brigada Alfa", "Viatura 12".
2. **O firesync mostra, para cada equipe:**
   - um **link** pronto para mandar no WhatsApp ou SMS;
   - um **QR** na tela, para a equipe apontar a câmera ali mesmo na base;
   - o **código** de 8 letras e números, para ditar pelo rádio (por exemplo, `RPT7 K4XQ`; sem 0/O nem 1/I, que se confundem).
3. **Brigadista:** toca no link (ou lê o QR, ou digita o código) e vê "Você entrou na operação Serra do Rio Preto como Equipe 1". Pronto. Não pede nome, e-mail nem senha.
4. **Daí em diante:** o celular continua dentro da operação, mesmo fechando o navegador ou ficando sem sinal, até o comandante encerrar a operação ou tirar aquela equipe.
5. **Se um código vazar** (foto de um papel, grupo errado): o comandante toca em "Trocar código" daquela equipe. O código velho e os celulares que entraram com ele saem da operação; manda-se o novo.

Para entrar, o celular precisa de sinal uma vez, por isso o melhor é entrar ainda na base. Por trás: o código vira um **token de sessão** guardado no celular; no servidor ficam só os hashes do código e do token.

### Quem cria uma operação

Decidido em 10/12: **qualquer pessoa no site cria**, porque a operação já é fechada (só entra quem tem o código) e há limite por IP contra abuso. A alternativa descartada era só criar quem recebesse um convite da equipe do firesync, depois de cadastrar o órgão ou a brigada (Prevfogo, ICMBio, bombeiros, brigada voluntária): mais controle, mas cada novo comandante dependeria de a equipe do firesync responder.

### O que a equipe informa (pesquisa)

Duas fontes:
- **[Resolução Comif nº 4, de 24/09/2025](https://www.in.gov.br/en/web/dou/-/resolucao-n-4-de-24-de-setembro-de-2025-658689599), Anexo III:** os dados mínimos do Registro de Ocorrência de Incêndio Florestal (ROI) que os órgãos de resposta lançam no Sisfogo. Pede também que a frente de combate seja registrada no primeiro ataque e atualizada no máximo a cada 24 horas, e que o ROI seja fechado até 72 horas depois da extinção.
- **Avaliação inicial (size-up) do combate a incêndio florestal nos EUA** (NWCG; formulário "Initial Attack Fire Size Up" dos centros de despacho interagências, [Incident Organizer 2026](https://gacc.nifc.gov/gbcc/dispatch/id-bdc/assets/documents/2026_INCIDENT_ORGANIZER.pdf)): o que o chefe da equipe passa ao despacho ao chegar e, depois, nas atualizações.

O que entra no informe, cada campo opcional:

| Quando | Campo | Opções (um toque) | De onde vem |
|---|---|---|---|
| Sempre | **Status** | A caminho, Em combate, Controlado, Extinto, Falso alarme | ROI: as horas de deslocamento, primeiro ataque, controle e extinção saem sozinhas da hora em que cada status foi marcado |
| Ao chegar | **Comportamento do fogo** | Fumaça sem chama, Rasteiro lento, Avançando rápido, Fogo na copa, Fagulhas abrindo focos novos | Size-up ("Character") |
| Ao chegar | **Velocidade de avanço** | Baixa, Moderada, Alta, Extrema | Size-up ("Rate of Spread") |
| Ao chegar e nas atualizações | **Tamanho estimado** | Menos de 1 ha, 1 a 10 ha, 10 a 100 ha, 100 a 1.000 ha, mais de 1.000 ha | Size-up ("Estimated Size") |
| Ao chegar | **Vegetação** | Campo, Cerrado, Mata, Pasto, Lavoura, Outra | ROI ("Vegetação atingida") e size-up ("Fuel Type") |
| Ao chegar e nas atualizações | **O que está ameaçado** | Casas, Estrada, Rede elétrica, Lavoura ou criação, Área protegida, Nada; e a distância (menos de 500 m, 500 m a 2 km, mais de 2 km) | Size-up ("Values At Risk", "Structures Threatened") |
| Ao chegar e nas atualizações | **Precisa de reforço** | Pessoas, Água, Avião, Máquina; ou Não | Size-up ("Additional Resources Needed") |
| Nas atualizações | **Pessoas no combate** | número | ROI ("Quantidade de pessoas envolvidas no combate") |
| No fim | **Como apagou** | Combate direto, Aceiro e queima de alargamento, Chuva, Apagou sozinho | ROI ("Forma de Extinção") |
| No fim | **Causa provável** | Raio, Queima agrícola ou de pasto, Criminosa, Não se sabe | ROI ("Tipo de causa") |
| No fim | **Estrutura atingida** | Nenhuma, Casa, Cerca, Rede elétrica, Outra | ROI ("Estrutura atingida") |
| Sempre | **Ação ou comentário** | texto livre, como hoje | Dificuldades encontradas, o que foi feito |

Assim, sem digitar quase nada, o comandante tem o quadro de cada frente, e no fim sai quase tudo o que o ROI pede (o local, o município e as coordenadas o firesync já tem).

Ficaram de fora vento, declividade e face do terreno, que o size-up dos EUA pede: deixariam o informe longo demais para o celular. Se a equipe quiser, escreve no comentário.

### O que fica guardado (lista completa)

| O quê | Exemplo | Guardado como |
|---|---|---|
| Nome da operação | "Incêndio Serra do Rio Preto" | texto |
| Hora em que foi criada e encerrada | 09/12 14:02 | hora |
| Nome de cada equipe e o papel | "Equipe 3", equipe de combate | texto |
| Código de cada equipe | `RPT7 K4XQ` | **só o hash** (não dá para ler de volta) |
| Sessão de cada celular | — | **só o hash** do token e a hora do último uso |
| Cada ponto | tipo, nome, latitude e longitude, hora | texto, ponto no mapa, hora |
| Cada informe | equipe que lançou, hora em que foi registrado, hora em que chegou, os campos da tabela acima, o comentário | texto e horas |

**Não fica guardado:** nome de pessoa, telefone, e-mail, foto, posição do GPS fora do que a equipe marca. O IP do celular só passa pelo limite de tentativas, na memória da API, e não vai para o banco.

O único texto que pode ter dado pessoal é o comentário livre (por exemplo, se alguém escrever o nome de um morador). A tela do comentário avisa para não pôr nome nem telefone de pessoas.

### Quanto tempo guardar e o relatório

Decidido em 10/12:
- Ao encerrar, o comandante toca em **"Baixar relatório"** e recebe:
  - um **PDF** com o mapa, a linha do tempo de cada equipe e o resumo no formato do ROI;
  - um **CSV** com todos os informes.
- **Enviar por e-mail:** o comandante digita um ou mais endereços na hora. O e-mail leva o PDF e o CSV, e os endereços **não ficam guardados**.
  - Serviço: **Resend, plano gratuito** ([preço](https://resend.com/pricing)): 3.000 e-mails por mês, no máximo 100 por dia, sem prazo para acabar. Uma operação manda poucos e-mails, então o limite sobra.
  - Reserva: o **Brevo** dá cerca de 300 e-mails por dia no plano gratuito, segundo comparativos de 2026 (a página de preços dele não abriu na pesquisa). O e-mail da Cloudflare, onde o site já está, só manda de graça para endereços verificados antes, o que não serve aqui.
  - Para ligar: alguém da equipe cria a conta no Resend, põe os registros de DNS no domínio e a chave no `infra/.env` da VPS (`RESEND_API_KEY`). Sem a chave, o botão de e-mail some e o download continua.
  - Limite por operação: até 20 e-mails por dia, para o botão não virar um jeito de mandar spam.
- Depois de encerrar, os dados ficam **90 dias** para baixar de novo e para o ROI (o ROI fecha até 72 horas depois da extinção). Depois disso, tudo da operação é apagado.

### Comunicação sem internet

O celular, sozinho, não fala com outro celular a quilômetros de distância sem alguma rede: só o rádio da equipe faz isso hoje. O que dá para fazer, do mais simples ao mais trabalhoso:

| Caminho | Como funciona | Precisa de | Alcance | Entra |
|---|---|---|---|---|
| **Fila no celular** | O informe é gravado na hora, sem sinal, e sobe sozinho quando qualquer sinal aparece (na estrada, na base, num morro) | Nada | — | Já no plano (passo 6) |
| **Passar por QR** | Sem rede nenhuma, a equipe mostra um QR com os informes pendentes e outro celular da operação (comandante, viatura que vai sair da área) lê com a câmera. Quem tiver sinal primeiro sobe tudo | Nada | Encontro presencial | Proposto para o passo 6 |
| **Internet por satélite na base ou na viatura** | Uma antena de satélite pequena (por exemplo, Starlink Mini) dá Wi-Fi perto dela; o firesync funciona normalmente ali | Comprar a antena e pagar o plano | Algumas dezenas de metros do Wi-Fi | Não depende do firesync; é escolha de equipamento da operação |
| **Rádio de texto LoRa (Meshtastic)** | Um rádio pequeno, ligado ao celular por Bluetooth, manda texto curto e posição de rádio em rádio, sem internet nem operadora ([Meshtastic](https://meshtastic.org/docs/overview/)). Um rádio na base com internet repassa ao firesync | Um rádio por equipe e um na base | Alguns quilômetros por salto, mais com rádios no meio do caminho e em lugar alto | Não está no plano. O firesync mandaria o informe pelo rádio via Web Bluetooth, que só funciona no Chrome do Android, não no iPhone |
| **Satélite direto no celular** | Mensagem de texto via satélite, sem antena extra. A Vivo anunciou o Vivo Satélite com a Starlink em 26/10/2026, mas ainda sem plano aberto ao público | Celular e plano compatíveis | Onde houver céu aberto | Acompanhar; quando houver SMS por satélite, o firesync pode receber informe por SMS |

O rádio de voz continua sendo o canal principal; o firesync não o substitui.

### Dados (migration `008_informe_campo.sql`)

| Tabela | Campos principais |
|---|---|
| `operacao` | `id`, `nome`, `criada_em`, `encerrada_em`, `apagar_em` |
| `equipe` | `id`, `operacao_id`, `nome`, `papel` (`equipe` ou `comando`), `codigo_hash`, `revogada_em` |
| `sessao` | `token_hash`, `equipe_id`, `criada_em`, `ultimo_uso` |
| `ponto` | `id` (gerado no celular, UUID), `operacao_id`, `equipe_id`, `tipo` (`equipe`, `comando`, `frente_prevista`), `nome`, `geom` (ponto, 4326), `atualizado_em` |
| `informe` | `id` (UUID do celular), `ponto_id`, `equipe_id`, `momento` (hora do celular), `recebido_em` (hora do servidor), `status`, `comportamento`, `velocidade`, `tamanho`, `vegetacao`, `ameacado`, `ameacado_dist`, `reforco`, `pessoas`, `como_apagou`, `causa`, `estrutura`, `texto` |

- **Id gerado no celular:** o `id` de ponto e de informe sai do aparelho. Assim, reenviar a fila depois de uma queda não duplica nada (`INSERT … ON CONFLICT DO NOTHING`).
- **Duas horas em cada informe:** `momento` é quando a equipe registrou; `recebido_em`, quando chegou ao servidor. A tela mostra as duas quando diferem muito, por exemplo "registrado 14:10, chegou 15:02, sem sinal".
- **Quem pode gravar:** um papel novo de banco, `firesync_campo`, com `SELECT, INSERT, UPDATE, DELETE` só nessas cinco tabelas. O `firesync_api` continua só lendo o resto.
- **Apagar no prazo:** o job diário apaga as operações com `apagar_em` vencido.

### API (`/api/v1/ops`)

| Método e rota | Quem | O que faz |
|---|---|---|
| `POST /ops` | ver "Quem cria uma operação" | cria a operação e devolve a sessão do comando |
| `POST /ops/entrar` `{codigo}` | quem tem o código | devolve `{token, operacao, equipe, papel}` |
| `POST /ops/{id}/equipes` `{nome, papel}` | comando | cria a equipe e devolve o código dela (uma vez só) |
| `POST /ops/{id}/equipes/{equipe}/trocar` | comando | revoga o código e as sessões da equipe e devolve um código novo |
| `GET /ops/{id}/estado?desde=` | membro | pontos e informes mudados desde a última consulta |
| `POST /ops/{id}/lote` | membro | envia a fila do celular de uma vez; responde o que entrou |
| `GET /ops/{id}/relatorio.pdf`, `.csv` | comando | o relatório da operação |
| `POST /ops/{id}/relatorio/email` `{para}` | comando | manda o PDF e o CSV para os endereços, sem guardá-los |
| `POST /ops/{id}/encerrar` | comando | encerra; os tokens deixam de valer e começa a contar o prazo |

- **Token:** vai no cabeçalho `Authorization: Bearer`, não em cookie. O front (Cloudflare) e a API (túnel) estão em origens diferentes.
- **CORS:** passa a aceitar `Authorization`.
- **Atualização das telas:** o mapa consulta `estado` a cada 30 s, enquanto a página está aberta e com rede. Não há websocket: menos peças para manter pelo túnel.
- **Abuso:** há limite por IP em `POST /ops` e `entrar` (o `RateLimiter` que já existe) e um teto de equipes e pontos por operação.
- **Código errado:** depois de 10 tentativas erradas de um IP em 1 hora, `entrar` bloqueia aquele IP por uma hora. Com 8 caracteres de 32 símbolos, adivinhar um código é inviável.

### Front

- **"Operação" no menu do mapa:** criar, entrar com código, ver as equipes e seus códigos (comando), sair.
- **Fora de uma operação:** o pino continua como hoje, só no aparelho.
- **Dentro de uma operação:**
  - o pino e os informes vão para a fila e sobem;
  - o pino de cada equipe mostra o nome dela;
  - o comandante vê todos.
- **Fila sem sinal:**
  - fica no IndexedDB;
  - sobe quando o navegador avisa que a rede voltou (`online`) e também a cada consulta;
  - um selo mostra "3 informes esperando sinal".
- **Sem sinal ao abrir o mapa:** um service worker guarda a página e o último estado da operação. Assim o mapa abre e mostra os pontos mesmo sem rede, mas sem o fundo de satélite novo.
- **Informe:** os campos da tabela acima entram no cartão do ponto como fileiras de botões, mostrando primeiro os de "ao chegar" ou os de "no fim", conforme o status.

## Alternativas consideradas

- **E-mail com link de entrada:** descartado pelo Weberson. É difícil para a equipe em campo, precisa de sinal no momento de entrar e cria cadastro com dado pessoal.
- **Entrar com conta Google ou gov.br:** depende de serviço externo e de sinal. A gov.br pede credenciamento do órgão. Pode servir mais tarde só para comandantes de órgãos públicos.
- **Operação aberta a todos:** descartado pelo Weberson.
- **Rádio, só registrar no papel:** é o que existe hoje, mas o comando não tem o mapa da situação e o ROI é preenchido de memória depois.
- **Websocket em vez de consulta a cada 30 s:** é mais imediato, mas tem mais peças e cai fácil com sinal ruim. Os 30 s bastam para a decisão do comandante.

## Riscos e mitigação

| Risco | Mitigação |
|---|---|
| Código vazado (foto do papel, grupo de WhatsApp) | O comando troca o código em um toque; quem entrou com o velho sai. O código só serve para aquela operação, que acaba |
| Alguém cria operações em massa | Limite por IP em `POST /ops`; operações sem nenhum informe somem em 7 dias |
| Hora errada no celular | Duas horas guardadas (a do celular e a do servidor); a tela avisa diferença grande |
| Dois celulares mexem no mesmo ponto sem sinal | Vale a última mudança que chegar; os informes são só acrescentados, nunca reescritos |
| E-mail usado para spam | Só o comando manda, até 20 por operação por dia, e só com o relatório da própria operação |
| Dado pessoal no comentário livre | Aviso na tela; o comentário é apagado com a operação no fim do prazo |
| A API passa a gravar no banco | Papel de banco separado, só nas tabelas novas; testes de contrato de cada rota antes do código |

## Plano de implementação (um PR por passo, testes antes do código)

1. **Esta RFC aprovada** pelo Mateus no PR.
2. **Banco:** migration 008, o papel `firesync_campo` e a limpeza no prazo; testes de integração com PostGIS.
3. **API:** criar operação, entrar, equipes e trocar código; testes de contrato.
4. **API:** `estado` e `lote` idempotente; testes de contrato e de integração.
5. **Front:** "Operação" (criar, entrar com link, QR ou código, sair) e o pino ligado à operação.
6. **Front:** fila sem sinal (IndexedDB), o selo "esperando sinal" e a passagem de informes por QR entre celulares da operação; jornada nova no celular, com a rede desligada e religada.
7. **Front:** campos do informe e frente prevista marcada pelo comando.
8. **API e front:** relatório em PDF e CSV, envio por e-mail (Resend) e encerrar a operação.
9. **Front:** service worker para abrir o mapa sem sinal.
10. **Deploy:** aplicar a migration na VPS e a variável do papel novo no `.env` (passos no [deploy.md](../deploy.md)).

## Revisão

O Weberson aprovou a proposta em 10/12/2026 e pediu a aprovação do Mateus no PR antes do merge. Nenhum passo do plano começa antes do merge desta RFC.

**Em aberto:** se o rádio de texto LoRa (Meshtastic) entra no plano, como um passo a mais depois do passo 9.
