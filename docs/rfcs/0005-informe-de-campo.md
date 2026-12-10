# RFC 0005: Informe de campo (login das equipes, operação compartilhada e uso sem sinal)

- **Status:** Proposta, esperando as decisões do Weberson (seção "Perguntas em aberto")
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

## Objetivos / Não-objetivos

**Objetivos**
- **Operação:** o comandante cria uma operação (por exemplo, "Incêndio Serra do Rio Preto") e recebe um código para cada equipe.
- **Entrada da equipe:** a equipe entra na operação com o código, uma vez, no celular. Não precisa de e-mail nem senha pessoal.
- **Pontos e atualizações compartilhados:**
  - os pontos (equipe, centro de comando e, depois, frente prevista) e as atualizações ficam no servidor, ligados à operação e a quem lançou;
  - o mapa mostra os pontos de todas as equipes da operação.
- **Informe mais completo** que o comentário livre, sem obrigar nada:
  - fogo confirmado ou falso alarme;
  - altura da chama (faixa);
  - aceiro feito (metros).
- **Sem sinal:**
  - o informe vai para uma fila no celular e sobe sozinho quando há rede;
  - a tela mostra o que ainda não subiu.
- **Frente prevista:** o comandante pode marcar antes o local previsto, e a equipe confirma ao chegar.

**Não-objetivos (por agora)**
- Mapa inteiro sem sinal. Guardar imagens de satélite para uso offline pesa muito; fica para depois, só para a área da operação.
- Chat, áudio e fotos. Foto pesa e depende de sinal; pode entrar depois.
- Rastreamento contínuo do GPS da equipe. Só a posição que a equipe marca.
- Integração com sistemas oficiais (SCI, Prevfogo, bombeiros).
- Conta pessoal com e-mail e senha.

## Proposta

### Quem é quem

```mermaid
flowchart LR
    C[Comandante] -- cria --> O[Operação]
    O -- gera um código por equipe --> K1[Código Equipe 1]
    O -- gera --> K2[Código Equipe 2]
    O -- gera --> KC[Código do comando]
    K1 -- entra no celular --> E1[Equipe 1]
    K2 -- entra --> E2[Equipe 2]
    E1 -- pontos e informes --> O
    E2 -- pontos e informes --> O
    C -- vê tudo, marca frente prevista --> O
```

- **Comando:** cria a operação, gera e revoga códigos, marca a frente prevista e encerra a operação.
- **Equipe:** marca e move os próprios pontos e manda informes. Vê os pontos de todas as equipes da operação.
- **O código:** são 10 caracteres sem letras parecidas (sem 0/O, 1/I), por exemplo `RPT7-K4XQ9`.
  - Pode ir por rádio, WhatsApp ou papel.
  - Quem entra com ele recebe um **token de sessão** (aleatório, de 256 bits). No servidor fica só o hash do token. O token vale até a operação acabar ou até o código ser revogado.

### Dados (migration `008_informe_campo.sql`)

| Tabela | Campos principais |
|---|---|
| `operacao` | `id`, `nome`, `criada_em`, `encerrada_em`, `codigo_comando_hash` |
| `equipe` | `id`, `operacao_id`, `nome` ("Equipe 3"), `papel` (`equipe` ou `comando`), `codigo_hash`, `revogada_em` |
| `sessao` | `token_hash`, `equipe_id`, `criada_em`, `ultimo_uso` |
| `ponto` | `id` (gerado no celular, UUID), `operacao_id`, `equipe_id`, `tipo` (`equipe`, `comando`, `frente_prevista`), `nome`, `geom` (ponto, 4326), `atualizado_em` |
| `atualizacao` | `id` (UUID do celular), `ponto_id`, `equipe_id`, `momento` (hora do celular), `recebida_em` (hora do servidor), `status`, `texto`, `confirmacao` (`fogo`, `falso_alarme` ou nulo), `chama_m` (faixa), `aceiro_m` |

- **Id gerado no celular:** o `id` de ponto e de atualização sai do aparelho. Assim, reenviar a fila depois de uma queda não duplica nada (o `INSERT … ON CONFLICT DO NOTHING` torna o envio idempotente).
- **Duas horas em cada atualização:** `momento` é quando a equipe registrou; `recebida_em`, quando chegou ao servidor. A tela mostra as duas quando diferem muito, por exemplo "registrado 14:10, chegou 15:02, sem sinal".
- **Quem pode gravar:** um papel novo, `firesync_campo`, com `SELECT, INSERT, UPDATE` só nessas cinco tabelas. O `firesync_api` continua só lendo o resto. A API passa a usar os dois papéis.

### API (`/api/v1/ops`)

| Método e rota | Quem | O que faz |
|---|---|---|
| `POST /ops` | qualquer um, com limite por IP | cria a operação; devolve o código do comando (uma vez só) |
| `POST /ops/entrar` `{codigo}` | quem tem o código | devolve `{token, operacao, equipe, papel}` |
| `POST /ops/{id}/equipes` `{nome}` | comando | cria uma equipe e devolve o código dela (uma vez só) |
| `DELETE /ops/{id}/equipes/{equipe}` | comando | revoga o código e as sessões da equipe |
| `GET /ops/{id}/estado?desde=` | membro | pontos e atualizações mudados desde a última consulta |
| `POST /ops/{id}/lote` | membro | envia a fila do celular (pontos e atualizações) de uma vez; responde o que entrou |
| `POST /ops/{id}/encerrar` | comando | encerra; os tokens deixam de valer |

- **Token:** vai no cabeçalho `Authorization: Bearer`, e não em cookie. O front (Cloudflare) e a API (túnel) estão em origens diferentes.
- **CORS:** passa a aceitar `Authorization` e o método `DELETE`.
- **Atualização das telas:** o mapa consulta `estado` a cada 30 s, enquanto a página está aberta e com rede. Não há websocket: menos peça para manter pelo túnel.
- **Abuso:** há limite por IP em `POST /ops` e `entrar` (o `RateLimiter` que já existe) e um teto de equipes e pontos por operação.

### Front

- **"Operação" no menu do mapa:**
  - **criar:** mostra os códigos para copiar ou ler pelo rádio;
  - **entrar com código;**
  - **sair.**
- **Fora de uma operação:** o pino continua como hoje, só no aparelho.
- **Dentro de uma operação:**
  - o pino e as atualizações vão para a fila e sobem;
  - o pino de cada equipe mostra o nome dela;
  - o comandante vê todos.
- **Fila sem sinal:**
  - fica no IndexedDB;
  - sobe quando o navegador avisa que voltou a rede (`online`) e também a cada consulta;
  - um selo mostra "3 informes esperando sinal".
- **Sem sinal ao abrir o mapa:** um service worker guarda a página e o último estado da operação. Assim o mapa abre e mostra os pontos mesmo sem rede, mas sem o fundo de satélite novo.
- **Informe:** os campos novos (confirmação, chama, aceiro) entram no cartão do ponto, todos opcionais, com um toque cada.

### Privacidade e segurança

- **Sem dado pessoal obrigatório:** o nome é da equipe, não da pessoa. Não há e-mail nem telefone.
- **Operação fechada:** os pontos e informes de uma operação só aparecem para quem entrou com o código dela. Nada disso aparece no mapa público.
- **Retenção:** prazo depois do encerramento, a definir (pergunta 4). Depois disso, os dados são apagados.
- **Segredos:** os códigos e os tokens nunca ficam em claro no banco nem no log.

## Alternativas consideradas

- **E-mail com link de entrada:** é mais seguro por pessoa, mas precisa de um serviço de e-mail e de sinal no momento de entrar. Também cria um cadastro com dado pessoal. É ruim para equipe em campo.
- **Entrar com conta Google ou gov.br:** depende de serviço externo e de sinal. A gov.br pede credenciamento do órgão. Pode ser útil mais tarde para comandantes de órgãos públicos.
- **Rádio, só registrar no papel:** é o que existe hoje, mas o comando não tem o mapa da situação.
- **Websocket em vez de consulta a cada 30 s:** é mais imediato, mas tem mais peças e cai fácil com sinal ruim. Os 30 s bastam para a decisão do comandante.

## Riscos e mitigação

| Risco | Mitigação |
|---|---|
| Código vazado (foto do papel, grupo de WhatsApp) | O comando revoga e gera outro em um toque. O código só serve para a operação dele, que acaba |
| Alguém cria operações em massa | Limite por IP em `POST /ops`; operações sem uso somem em 7 dias |
| Hora errada no celular | Duas horas guardadas (a do celular e a do servidor); a tela avisa diferença grande |
| Dois celulares mexem no mesmo ponto sem sinal | Vale a última mudança que chegar; as atualizações são só acrescentadas, nunca reescritas |
| A API passa a gravar no banco | Papel de banco separado, só nas tabelas novas; testes de contrato de cada rota antes do código |

## Plano de implementação (um PR por passo, testes antes do código)

1. **Esta RFC aprovada,** com as respostas às perguntas abaixo.
2. **Banco:** migration 008 e o papel `firesync_campo`; testes de integração com PostGIS.
3. **API:** criar operação, entrar, equipes e revogar; testes de contrato.
4. **API:** `estado` e `lote` idempotente; testes de contrato e de integração.
5. **Front:** "Operação" (criar, entrar, sair) e o pino ligado à operação.
6. **Front:** fila sem sinal (IndexedDB) e o selo "esperando sinal"; jornada nova no celular, com a rede desligada e religada.
7. **Front:** campos do informe (confirmação, chama, aceiro) e frente prevista marcada pelo comando.
8. **Front:** service worker para abrir o mapa sem sinal.
9. **Deploy:** aplicar a migration na VPS e a variável do papel novo no `.env` (passos no [deploy.md](../deploy.md)).

## Perguntas em aberto (decisão do Weberson)

1. **Como a equipe entra?** Recomendado: **código por equipe**, gerado pelo comando, sem e-mail. Alternativas: e-mail com link, ou conta Google ou gov.br.
2. **Quem pode criar uma operação?** Recomendado: **qualquer pessoa no site**, com limite por IP. Alternativa: só quem recebe um convite da equipe do firesync (mais controle, menos uso).
3. **Quem vê os pontos e informes?** Recomendado: **só quem está na operação**. Alternativa: o comando escolhe deixar a operação visível a todos.
4. **Por quanto tempo guardar?** Recomendado: **90 dias depois de encerrar** a operação, com a opção de baixar tudo antes (CSV). Alternativa: guardar por tempo indeterminado para estudo.
5. **Quais campos tem o informe?** Proposta: confirmação (fogo ou falso alarme), altura da chama em faixas (até 1 m, 1 a 2 m, 2 a 4 m, mais de 4 m) e aceiro feito em metros. Falta algo que a equipe sempre passa ao comandante?
