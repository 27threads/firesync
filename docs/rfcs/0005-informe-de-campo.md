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
| 10/12/2026 | O **rádio de texto LoRa fica para depois** da fase 2; o informe comprimido já sai pronto para ele (seção "Rádio LoRa: anotado para depois") | Weberson |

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
- Como ficou no passo 8:
  - o PDF é escrito pelo próprio firesync, sem biblioteca; o mapa mostra os pontos nas posições marcadas, com escala e norte, mas sem imagem de fundo;
  - as horas do resumo são as do primeiro informe de cada status, em horário de Brasília, e o PDF pede para conferir com as equipes antes de lançar no ROI;
  - encerrar só funciona com a fila do celular vazia, para nada ficar fora do relatório; as sessões das equipes de combate acabam, e a do comando fica só para o relatório;
  - a conta de 20 e-mails por dia fica na memória da API; reiniciar a API zera a conta do dia.

### Comunicação híbrida (vários caminhos, o que estiver disponível)

**O que as plataformas de campo fazem.** Pesquisa de 10/12/2026:

| Plataforma | Como lida com a falta de sinal |
|---|---|
| ArcGIS Field Maps, o app recomendado pelo NWCG para os mapas de incidente nos EUA ([NWCG](https://nwcg.gov/publications/pms936-1/work-with-incident-data)) | Baixa o mapa e sincroniza de manhã, na base; em campo trabalha em modo avião; sincroniza ao voltar ao acampamento ([guia do Forest Service](https://ftp.wildfire.gov/public/incident_specific_maps/great_basin/Fuels/UT-CPD/Field%20Maps%20Pocket%20Guide.pdf)) |
| Aplicativos de gestão e de monitoramento de pragas no agro brasileiro (Aegro, DataFarm Scouting e outros) | Registram no campo sem sinal e sincronizam sozinhos depois; o Aegro diz que é o padrão dos apps profissionais do setor ([Aegro](https://aegro.com.br/blog/software-agricola/)) |
| John Deere no Brasil e nos EUA | Antena Starlink na máquina, ligada ao modem 4G dela, desde 2024. A empresa diz que 70% das áreas de grãos no Brasil não têm conexão nenhuma ([Teletime](https://teletime.com.br/16/01/2024/john-deere-tera-sinal-da-starlink-em-maquinario-agricola-no-brasil-e-eua/), [The Register](https://www.theregister.com/2024/01/16/john_deere_tractors_get_connectivity/)) |
| TAK, usado no combate a incêndio florestal nos EUA ([WFTAK](https://wftak.wildfire.gov/pages/what-is-wftak)) | O mesmo app usa a rede que houver: celular, Wi-Fi ou rádio em malha (goTenna, Meshtastic). Pelo rádio vão só posição, rota e mensagem curta ([Meshtastic + TAK](https://meshtastic.org/docs/software/android/user/tak/), [Forterra](https://thelastmile.forterra.com/tag/atak/)) |
| Garmin inReach (satélite Iridium) | Mensagem curta e posição por satélite; uma API repassa as mensagens ao sistema da organização ([Garmin](https://developer.garmin.com/inReach/IPC_Outbound.pdf)). Tem mensalidade por aparelho |

O padrão é o mesmo em todas: **gravar no aparelho primeiro e mandar pelo caminho que existir**, com o dado pesado (mapa) baixado antes, na base, e só o dado leve (posição, status, texto curto) indo pelos caminhos fracos.

**O que isso vira no firesync.** Cada informe já tem um `id` gerado no celular e o servidor ignora repetidos. Então o mesmo informe pode chegar por qualquer caminho, ou por dois, sem duplicar. É isso que torna o modelo híbrido possível. Os caminhos, do mais comum ao mais raro:

| Camada | Caminho | O que passa | Precisa de | Quando entra |
|---|---|---|---|---|
| 1 | **Gravar no celular** (fila) | tudo | nada | Passo 6 |
| 2 | **4G ou Wi-Fi**, onde houver | tudo | sinal | Passo 4 |
| 3 | **Wi-Fi de uma antena de satélite na viatura ou na base** (Starlink Mini). A internet vai junto com a equipe, como na máquina da John Deere | tudo | antena (de R$ 300 a R$ 1.199, conforme a promoção) e plano Viagem (cerca de R$ 315 a R$ 339 por mês) ([preços](https://www.minhaconexao.com.br/planos/internet-banda-larga/internet-starlink/precos-starlink)) | Não exige código novo: o celular só vê um Wi-Fi |
| 4 | **Passar por QR** entre celulares da operação, frente a frente | informes pendentes | nada | Passo 6 |
| 5 | **Rádio de texto LoRa** (Meshtastic), depois da fase 2, da equipe até a base ou até a viatura com antena de satélite. Lá, um rádio ligado à internet repassa ao firesync | o informe comprimido, numa mensagem curta: status, campos de um toque, posição e o começo do comentário | um rádio por equipe e um na base | Depois da fase 2 |
| 6 | **Mensagem por satélite direto no celular** (Vivo Satélite com Starlink, anunciado em 26/10/2026, ainda sem plano aberto ao público) | o mesmo informe comprimido, por SMS | celular e plano compatíveis | Quando houver o serviço |

Para que as camadas 5 e 6 sejam só um caminho a mais, e não uma reescrita, o passo 4 já define o **informe comprimido**: os campos de um toque viram códigos curtos, a posição vira números com 5 casas e o texto vai cortado. Assim, um informe cabe numa mensagem de rádio ou de SMS.

Limites conhecidos:
- **Rádio pelo site:** o site só fala com o rádio por Bluetooth no Chrome do Android. No iPhone, o firesync mostra o informe comprimido para copiar no app do rádio.
- **Alcance do rádio:** depende do relevo e da vegetação, e cai quando há muita gente na mesma rede ([WFTAK](https://wftak.wildfire.gov/pages/application-utility)).
- **O mapa novo** (fundo de satélite, focos) só chega pelas camadas 2 e 3. Pelos caminhos fracos chegam os informes, não as imagens.

O rádio de voz continua sendo o canal principal; o firesync não o substitui.

### Rádio LoRa: anotado para depois

Decisão de 10/12/2026: fica fora da fase 2. O que já se sabe, para quando voltar:

- **O que é:** um rádio pequeno, de pouco consumo, que manda texto curto e posição a alguns quilômetros, repassando de rádio em rádio, sem internet nem operadora. O Meshtastic é o programa gratuito que roda nele e conversa com o celular por Bluetooth.
- **Preço de cada rádio, nas lojas dos EUA (meados de 2026):**

  | Modelo | Preço |
  |---|---|
  | Heltec V3, placa sem caixa nem bateria | cerca de US$ 27 ([Rokland](https://store.rokland.com/collections/popular-meshtastic-products)) |
  | Kit inicial RAK WisBlock | cerca de US$ 35 |
  | SenseCAP T1000-E, do tamanho de um cartão, com caixa e bateria | cerca de US$ 55 ([Ameridroid](https://ameridroid.com/collections/meshtastic)) |
  | LilyGO T-Echo, com tela e caixa | US$ 65 a 74 |

  No Brasil, com imposto de importação e frete, a estimativa (não é preço achado) é de R$ 250 a R$ 700 por rádio.
- **Piloto mínimo:** 3 equipes e 1 rádio na base ligado à internet (Wi-Fi da Starlink), ou seja, 4 rádios. A estimativa é de R$ 1.000 a R$ 2.800, mais um rádio num lugar alto, com placa solar, se o relevo pedir.
- **A conferir antes de comprar:** a Anatel exige homologação para usar ou vender equipamento de rádio no Brasil, e a Resolução 14.158/2025 mudou as regras da faixa de 902 a 928 MHz, a que esses rádios usam. Um aviso de consultoria fala em largura mínima de 500 kHz a partir de 06/10/2026 ([IB Lenhardt](https://ib-lenhardt.com/fr/news/anatel-6-db-bandwidth-exemption-to-end-on-october-6-2026)). Se for isso, os modos mais comuns do LoRa, mais estreitos, podem deixar de ser permitidos. Falta ler a resolução e procurar o modelo no sistema de homologação da Anatel.

### Dados (migration `008_informe_campo.sql`)

| Tabela | Campos principais |
|---|---|
| `operacao` | `id`, `nome`, `criada_em`, `encerrada_em`, `apagar_em` |
| `equipe` | `id`, `operacao_id`, `nome`, `papel` (`equipe` ou `comando`), `codigo_hash`, `revogada_em` |
| `sessao` | `token_hash`, `equipe_id`, `criada_em`, `ultimo_uso` |
| `ponto` | `id` (gerado no celular, UUID), `operacao_id`, `equipe_id`, `tipo` (`equipe`, `comando`, `frente_prevista`), `nome`, `geom` (ponto, 4326), `momento` (hora do celular), `recebido_em` (hora do servidor) |
| `informe` | `id` (UUID do celular), `ponto_id`, `equipe_id`, `momento` (hora do celular), `recebido_em` (hora do servidor), `status`, `comportamento`, `velocidade`, `tamanho`, `vegetacao`, `ameacado`, `ameacado_dist`, `reforco`, `pessoas`, `como_apagou`, `causa`, `estrutura`, `texto` |

- **Id gerado no celular:** o `id` de ponto e de informe sai do aparelho. Assim, reenviar a fila depois de uma queda não duplica nada (`INSERT … ON CONFLICT DO NOTHING`).
- **Duas horas em cada informe:** `momento` é quando a equipe registrou; `recebido_em`, quando chegou ao servidor. A tela mostra as duas quando diferem muito, por exemplo "registrado 14:10, chegou 15:02, sem sinal".
- **Quem pode gravar:** um papel novo de banco, `firesync_campo`, com `SELECT, INSERT, UPDATE, DELETE` só nessas cinco tabelas. O `firesync_api` continua só lendo o resto.
- **Apagar no prazo:** `apagar_em` começa em 7 dias depois de criar; cada informe que chega o empurra para 90 dias depois dele; encerrar a operação o fixa em 90 dias depois do encerramento. Assim, uma operação esquecida aberta também some 90 dias depois do último informe. O job NRT, que roda a cada 3 horas, apaga as vencidas no começo de cada rodada, antes de baixar o FIRMS, para uma falha do FIRMS não segurar a limpeza.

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
  - fica no `localStorage` do navegador (decidido no passo 6, em vez do IndexedDB: a fila é pequena, até 200 itens por lote e 500 pontos por operação, e o `localStorage` grava na hora, sem código a mais);
  - sobe quando o navegador avisa que a rede voltou (`online`) e também a cada consulta;
  - um selo no botão "Operação" e uma linha no painel mostram "3 envios esperando sinal" quando o último envio falhou.
- **Passar por QR (passo 6):** o painel mostra os informes que esperam em QR, duas linhas F1 por QR; outro celular da operação lê com a câmera (o leitor do navegador quando existe, senão o jsQR, baixado só nessa hora) ou recebe a linha por SMS ou rádio e cola no painel. Ponto sem informe vai só quando houver sinal. O código da equipe também sai em QR do link de entrada.
- **Sem sinal ao abrir o mapa:** um service worker guarda a página e o último estado da operação. Assim o mapa abre e mostra os pontos mesmo sem rede, mas sem o fundo de satélite novo. No passo 9: o service worker guarda a página e os arquivos do site, as últimas respostas de leitura da API de fogo e até 600 pedaços do mapa de fundo já vistos; o último estado da operação já fica no `localStorage`, e nada de `/ops` (sessão e dados da operação) entra no cache. Só funciona depois de abrir o mapa uma vez com sinal.
- **Informe:** os campos da tabela acima entram no cartão do ponto como fileiras de botões, mostrando primeiro os de "ao chegar" ou os de "no fim", conforme o status. No passo 7: em combate abre "ao chegar" e "agora"; controlado, "agora" e "no fim"; extinto, "no fim" e "agora"; sem status, "mais detalhes" fica fechado; a caminho e falso alarme não pedem campos. Na lista do ponto, os campos aparecem numa linha ("Avançando rápido · 10 a 100 ha · ameaça casas (menos de 500 m)").
- **Frente prevista:** um tipo de ponto em vermelho, com a chama, que só o comando marca (fora de uma operação, qualquer um).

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
4. **API:** `estado` e `lote` idempotente, e o formato do informe comprimido (para rádio e SMS); testes de contrato e de integração.
5. **Front:** "Operação" (criar, entrar com link, QR ou código, sair) e o pino ligado à operação.
6. **Front:** fila sem sinal (`localStorage`), o selo "esperando sinal" e a passagem de informes por QR entre celulares da operação; jornada nova no celular, com a rede desligada e religada.
7. **Front:** campos do informe e frente prevista marcada pelo comando.
8. **API e front:** relatório em PDF e CSV, envio por e-mail (Resend) e encerrar a operação.
9. **Front:** service worker para abrir o mapa sem sinal.
10. **Deploy:** aplicar a migration na VPS e a variável do papel novo no `.env` (passos no [deploy.md](../deploy.md)).

## Revisão

O Weberson aprovou a proposta em 10/12/2026 e pediu a aprovação do Mateus no PR antes do merge. Em 10/12 o Weberson mandou seguir com o plano: os PRs de implementação saem empilhados sobre este e nenhum entra no main antes da aprovação da RFC.

