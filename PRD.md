# PRD – Axos Relatórios (Plataforma de Integridade & END)

## 1. Visão Geral do Produto
O **Axos Relatórios** é uma plataforma SaaS e PWA (Progressive Web App) voltada para o setor de Ensaios Não Destrutivos (END) e Inspeção de Integridade de Equipamentos Industriais (Caldeiras, Vasos de Pressão, Tubulações e Tanques de Armazenamento – NR-13, ASME, Petrobras, ISO).

O sistema resolve os gargalos de digitalização de laudos em campo, permitindo coleta offline-first sem perda de dados, sincronização idempotente em lote, fila de espera assíncrona com Redis para proteger o banco de dados relacional e geração automatizada de relatórios técnicos padronizados e assinados.

---

## 2. Personas e Perfis Operacionais

| Perfil | Código | Responsabilidades Principais |
|---|---|---|
| **Inspetor N2** | `INSP-N2` | Operação em campo, preenchimento de medições (ultrassom, líquido penetrante, partícula magnética), captura de evidências fotográficas offline, submissão para sincronização. |
| **Engenheiro PH** | `ENG-PH` | Profissional Habilitado (Engenheiro Mecânico/Metalúrgico), revisão técnica de laudos, emissão de parecer conclusivo, cálculo de taxa de corrosão/vida residual e assinatura com ART. |
| **Gestor de Planta** | `GSTOR` | Diretoria e gerência industrial, acompanhamento de KPIs, conformidade de prazos, controle de vencimento de laudos e visualização de plantas industriais. |

---

## 3. Requisitos Funcionais e Arquitetura

### 3.1. Frontend PWA (Offline-First)
- **Tecnologias**: React 18, TypeScript, Vite, Dexie.js (IndexedDB).
- **Operação Offline**: Armazenamento de dados de inspeção e imagens/anexos localmente no IndexedDB via Dexie. Depois que o laudo chega ao servidor, as fotos sobem sozinhas para o bucket privado `report-files`; a leitura exige login e confere o hash.
- **Design System & Estética** (especificação em `design/` e regras em `.agents/skills/design-frontend/skill.md`):
  - **Fonte de verdade de tokens**: `design/tokens/products/axos-relatorios.tokens.json`, compilados via `node design/scripts/build-tokens.mjs` para `design/tokens/dist/axos-relatorios.css`.
  - Tema único em tela: **escuro (dark mode)** em todos os sistemas operacionais e PWA. Não existe tema claro nas telas.
  - Tema claro exclusivo para laudos técnicos em PDF/impressão (`theme-print`): papel `#FFFFFF` e tinta `#111111` para conformidade com normas NR-13 e Petrobras.
  - Raio de borda: **5px** em tudo (botão, input, card, modal, badge, tabela, menu). Única exceção: avatar circular.
  - **Nunca usar emojis** (interface, mensagens ou dados de exemplo). Ícones apenas em SVG de traço uniforme (Lucide ou catálogo de métodos de END em `design/brand/icons/end/`), 16px ou 20px, traço 1.75.
  - Toda cor, tamanho, espaçamento e raio vem dos tokens de design compilados. Sem valores soltos.
  - Sem gradientes, sem glassmorphism, sem sombras pesadas, sem animação decorativa.
  - Fontes tipográficas: **Arial** (sistema, sem serifa), com fallback `Helvetica, sans-serif`. Sem serifa no painel, carregamento instantâneo offline. Números com `tabular-nums`.
  - Cores de superfície: fundo `#0B0F14`, superfície `#121821`, superfície-muted `#1A2230`, borda `#263042`, texto `#E8ECF2`, texto-muted `#9AA6B8`.
  - Acento: `#2F6FDB` (botão primário, texto branco). Status com cor + texto em badge.
  - Controles (botão, input, select): altura 40px, raio 5px. Padding de card/modal: 24px.
  - Controle de qualidade visual guiado por `design/docs/qualidade-checklist.md`.

### 3.2. Backend & Fila de Espera Redis
- **Tecnologias**: Python 3.11+, FastAPI, Redis 7+ (hiredis), ARQ (Async Redis Queue), Tenacity.
- **Objetivo da Fila**: Amortecer picos de concorrência quando inspetores reconectam à rede simultaneamente, organizando uma fila de espera ordenada e segura antes da gravação no Supabase/PostgreSQL.
- **Endpoints de Sincronização (`/api/sync`)**:
  - `POST /api/sync/laudo`: Enfileiramento de laudo unitário com verificação de idempotência (hash SHA-256 no Redis com TTL de 24h).
  - `POST /api/sync/batch`: Ingestão atômica de lotes de até 50 inspeções de campo.
  - `GET /api/sync/status/{job_id}`: Consulta do status do processamento (queued, in_progress, completed, failed).
  - `GET /api/sync/dlq`: Monitoramento de Dead Letter Queue para auditoria de falhas irrecuperáveis.
- **Workers Assíncronos**:
  - `sync_worker.py`: Descarrega laudos da fila e persiste no Supabase com transação e retry inteligente.
  - `pdf_worker.py`: Renderização e compressão de laudos técnicos em PDF com QR Code de integridade.
  - `email_worker.py`: Envio de notificações e alertas operacionais.

### 3.3. Deploy e Infraestrutura (EasyPanel / Docker)
- **Suporte Nativo a EasyPanel**:
  - `backend/Dockerfile`: Imagem Python multi-estágio otimizada que serve tanto a API FastAPI quanto o Worker ARQ.
  - `frontend/Dockerfile` & `frontend/nginx.conf`: Build SPA estático com Nginx, compressão gzip e fallback para rotas SPA.
  - `docker-compose.yml`: Ambiente de orquestração local espelhando os serviços de produção (Redis, FastAPI, ARQ Worker e Frontend).

---

## 4. Requisitos Não Funcionais
1. **Segurança**: Criptografia de ponta a ponta, token JWT Supabase e comunicação segura HTTPS/WSS.
2. **Resiliência**: Políticas de retry exponencial via `tenacity` em conexões de banco e Redis; isolamento de falhas em DLQ.
3. **Performance**: Ingestão de laudos no endpoint `/sync` respondendo em menos de 50ms (enfileiramento assíncrono).
4. **Compliance**: Rastreabilidade completa de auditoria em conformidade com normas regulamentadoras (NR-13).

---

## 5. Diretrizes Comportamentais — Base para Todas as Operações (Karpathy Guidelines)

Todas as operações de desenvolvimento neste repositório são regidas pela skill **andrej-karpathy-skills** (https://github.com/multica-ai/andrej-karpathy-skills.git), inspirada nas observações de Andrej Karpathy sobre armadilhas comuns de LLMs em programação. Ela é a **base obrigatória** para qualquer alteração, implementação ou revisão de código.

### 5.1. Think Before Coding (Pense Antes de Codificar)
- Não faça suposições silenciosas. Se houver dúvida, pergunte antes de implementar.
- Apresente múltiplas interpretações quando houver ambiguidade; não escolha silenciosamente.
- Exponha tradeoffs e contras antes de decidir um caminho.
- Se algo estiver confuso, pare. Nomeie o que não está claro e peça esclarecimento.
- Se houver uma abordagem mais simples, diga isso e resista à sobreengenharia.

### 5.2. Simplicity First (Simplicidade em Primeiro Lugar)
- Código mínimo que resolve o problema. Nada especulativo.
- Sem funcionalidades além do que foi solicitado.
- Sem abstrações para código de uso único.
- Sem "flexibilidade" ou "configurabilidade" não solicitadas.
- Sem tratamento de erro para cenários impossíveis.
- Se 200 linhas pudessem ser 50, reescreva em 50.
- Pergunta de validação: "Um engenheiro sênior diria que isso está supercomplicado?" Se sim, simplifique.

### 5.3. Surgical Changes (Mudanças Cirúrgicas)
- Toque apenas o que é necessário. Limpe apenas a sua própria bagunça.
- Não "melhore" código, comentários ou formatação adjacentes.
- Não refatore o que não está quebrado.
- Mantenha o estilo existente, mesmo que faria diferente.
- Se notar código morto não relacionado, mencione — não apague.
- Remova apenas imports/variáveis/funções que **SUAS** mudanças tornaram órfãos.
- Teste de validação: toda linha alterada deve rastrear diretamente à solicitação do usuário.

### 5.4. Goal-Driven Execution (Execução Guiada por Objetivos)
- Defina critérios de sucesso verificáveis. Loop até verificar.
- Transforme tarefas imperativas em objetivos declarativos com verificação:
  - "Adicionar validação" → "Escrever testes para entradas inválidas, então fazê-las passar"
  - "Corrigir o bug" → "Escrever um teste que reproduza o bug, então fazê-lo passar"
  - "Refatorar X" → "Garantir que os testes passem antes e depois"
- Para tarefas de múltiplas etapas, apresente um plano breve:
  ```
  1. [Etapa] → verificar: [checagem]
  2. [Etapa] → verificar: [checagem]
  3. [Etapa] → verificar: [checagem]
  ```
- Critérios de sucesso fortes permitem execução autônoma. Critérios fracos ("faça funcionar") exigem esclarecimento constante.

### 5.5. Sinais de que as Diretrizes Estão Funcionando
- Menos alterações desnecessárias nos diffs (apenas o solicitado aparece).
- Menos reescritas por supercomplicação (código simples de primeira).
- Perguntas de esclarecimento vêm **antes** da implementação, não depois dos erros.
- PRs limpos e minimalistas — sem refatoração "de passagem" ou "melhorias" não solicitadas.

### 5.6. Fonte da Skill
- Repositório: https://github.com/multica-ai/andrej-karpathy-skills.git
- Arquivo base: `CLAUDE.md` (quatro princípios detalhados)
- Exemplos: `EXAMPLES.md` (anti-padrões e correções)

---

## 6. Terminologia — END (Ensaios Não Destrutivos)

O produto é brasileiro. O termo correto é **END** (Ensaios Não Destrutivos). A sigla inglesa proibida é vedada em qualquer capitalização, em UI, textos, comentários, identificadores, mocks, testes ou documentação.

- **END** = Ensaios Não Destrutivos (sempre usar esta sigla).
- Sigla inglesa proibida = vedada. Converter para `END` sem perguntar.
- Prefixo do número do laudo: configurável por tenant via campo `reportPrefix` (padrão `'END'`). Formato do código de laudo: `{PREFIXO}-{MÉTODO}-{ANO}-{SEQ}` (SEQ com 3 dígitos, ex: `END-LP-2026-0042`). Ano vem de `new Date().getFullYear()`.
- Função única de geração: `buildReportCode(prefix, method, year, seq)` em `frontend/src/utils/buildReportCode.ts`, usada em todos os lugares que montam código de laudo.

---

## 7. Autenticação

O login é feito exclusivamente via `supabase.auth.signInWithPassword` (Supabase Auth).

Em ambiente de desenvolvimento, um bloco de login direto pode estar ativo apenas quando `import.meta.env.DEV` for verdadeiro, lendo `VITE_DEMO_EMAIL` e `VITE_DEMO_PASSWORD` do ambiente (arquivo `.env.local`, não versionado). Em build de produção (`!DEV`) esse bloco não existe. Não há sessão simulada, token falso (`mock-access-token`) nem credencial hardcoded em nenhum ambiente. Qualquer referência a `mock-access-token`, `axos-demo` ou e-mail/senha de exemplo deve ser removida sem perguntar.

---

## 8. Hub — Catálogo de Métodos (6 grupos, busca)

**Decisão vigente (05/11/2026): o produto trabalha com 16 métodos** (ver seção 18). A lista de 6 grupos abaixo é histórica.

O Hub exibe todos os modelos técnicos em uma **grade única de botões**, todos visíveis de uma vez, um clique para entrar e trabalhar naquele método.

1. Superfície: LP (Líquido Penetrante), PM (Partícula Magnética)
2. Ultrassom: US (Ultrassom Industrial), ME (Medição de Espessura)
3. Radiográfico: Radiografia Industrial (disponível em breve)
4. Visual & Solda: EVS (Inspeção Visual de Solda)
5. Pintura & Revestimento: PINT (Pintura & Aderência)
6. Vasos de Pressão (NR-13): NR-13

Funcionalidades:
- Barra de busca na largura total do contêiner de métodos (mesma largura dos botões abaixo), altura 48px, raio 5px, borda 1px, ícone de lupa à esquerda. Placeholder: "Buscar por método, sigla ou norma". Atalho "/" foca o campo; Esc limpa. Ao lado direito, dentro do campo, dica "/" em fonte pequena e cor secundária.
- Busca normalizada (sem acento, minúsculas) casando em nome, sigla, norma, aliases e nome da família (a família não é exibida na tela, mas serve como termo de busca).
- Contagem abaixo do campo: "N método(s) disponível(ões)" quando a busca estiver vazia; "N resultado(s)" quando houver busca ativa.
- Ordem alfabética pelo nome do método, `localeCompare('pt-BR', { sensitivity: 'base' })`. Métodos `available:false` ("Em breve") ficam no final, também em ordem alfabética.
- Botões: 52px de altura, padding horizontal 20px, raio 5px, borda 1px, nome do método à esquerda (16px, peso 500) e sigla à direita (14px, cor secundária, `tabular-nums`). Sem ícone, sem caixa alta, sem monoespaçada. Hover: borda no tom de acento e fundo um nível mais claro. Desabilitado ("Em breve"): texto secundário, sem hover, sem foco por clique.
- Contagem "N métodos disponíveis" fica abaixo do campo, alinhada à esquerda, 14px, cor secundária.
- Clique no método abre diretamente a rota `/laudo/{code}` (mesma rota de antes). Suporte a abrir em nova aba com clique do meio ou Ctrl/Cmd+clique (usar `<a>` com `href` real).

Catálogo em `frontend/src/data/methodsCatalog.ts`. Função `getEnabledMethods(tenant)` retorna os métodos disponíveis, com ponto de extensão para habilitação por tenant.

---

## 9. Página de Ultrassom (US) — Feixe Angular

Página dedicada ao ensaio de Ultrassom com feixe angular, baseada no protótipo de mercado `axos-us-feixe-angular.html`.

Blocos da página:
1. **Peça e ensaio:** contratante, nº do desenho, descrição, material, nº da OP/OS, condição da superfície, temperatura, procedimento (nº e revisão), norma de referência, nível de aceitação, data do ensaio, técnica (feixe angular / feixe normal; PAUT e TOFD desabilitados "em breve"), bloco de referência, acoplante.
2. **Transdutores:** tabela de 1 a 5 linhas com identificação, ângulo real (°), frequência (MHz), dimensão, GP (dB), PT (dB), GC (dB).
3. **Registro de calibração detalhado:** seção recolhida (opcional) com aparelho, blocos, velocidade/distância, ganhos, curva DAC (pontos de profundidade/amplitude/ganho), verificações de calibração.
4. **Croqui da junta:** gabarito de junta em V com pointer events, ferramentas "Marcar Indicação", "Lápis", "Desfazer traço", "Limpar traços". Marcador no croqui ligado à tabela de descontinuidades (mesmo número).
5. **Descontinuidades:** tabela com Nº, Local, Comp., Prof., amplitude (%) e dB, Transdutor (seleção entre linhas da tabela), Obs. Colunas avançadas opcionais: classificação (planar/volumétrica), avaliação (aceita/rejeitada), ação (nenhuma/reparo/reensaio). Contadores de total e rejeitadas.
6. **Evidências:** anexos com legenda (tela do aparelho, fotos, relatório de calibração).
7. **Conclusão:** observações e limitações de acesso, veredito com 4 opções (Aprovado, Reprovado, NEC, Aprovado condicional). Alerta vermelho se houver indicação rejeitada e veredito Aprovado. Bloco de liberação condicional (responsável, cargo, data, motivo obrigatório).
8. **Assinatura:** executante, nível (N1/N2/N3), nº do certificado, órgão certificador (campo livre), validade da qualificação com selo calculado (vencido bloqueia emissão), data de emissão, vistos opcionais (responsável, contratante), espaço para hash e QR.

Tipos: `frontend/src/types/us.ts` (`UsTechnicalData`). Configuração de obrigatórios: `frontend/src/config/usFieldConfig.ts`. Componentes compartilhados em `frontend/src/components/laudo/` (`Croqui`, `ValidityBadge`, `VerdictBlock`, `EvidenceBlock`, `SignatureCard`).

O veredito é do inspetor e não é o status de workflow. O status de workflow (draft, submitted, approved, issued, returned) é do servidor.

---

## 10. Configuração da Empresa Emissora

Dados da empresa emissora (tenant) armazenados em `tenants` do Supabase:

- Razão social, nome fantasia, CNPJ (14 dígitos, validado)
- Endereço: logradouro, número, complemento, bairro, cidade, UF, CEP
- Telefone, e-mail
- Responsável técnico: nome e registro profissional
- Prefixo do relatório: 2 a 6 caracteres (A-Z, 0-9), padrão `END`
- Logo: caminho (`logo_path`) e SHA-256 (`logo_sha256`)

Storage:
- Bucket privado `tenant-assets`, caminho `{tenant_id}/logo/{sha256}.{ext}`
- Somente PNG e JPG (não SVG), limite 1 MB
- Escrita só do admin do tenant; leitura dos membros do tenant
- Nunca sobrescrever: cada logo nova é um arquivo novo, com o hash no nome

RLS:
- Todos do tenant leem `tenants`; só o papel admin do próprio tenant atualiza

Componentes:
- `DocumentHeader` (`frontend/src/components/laudo/DocumentHeader.tsx`): logo empresa emissora (máx 64px), razão social/nome fantasia, CNPJ, endereço, contato; direita com título do modelo, código do laudo, folha. Aviso "Complete em Configurações" quando faltar dado (só tela). Suporta prop `snapshot`.
- `DocumentFooter` (`frontend/src/components/laudo/DocumentFooter.tsx`): "Gerado por Axos Relatórios", página x de y, trecho do hash, espaço QR. Modo impressão: tema claro, sem avisos.

Vocabulário: empresa emissora = o tenant que usa o app e assina o laudo. Contratante = cliente da inspeção. Obra = local/projeto do contratante. OS = ordem de serviço. Hierarquia: Contratante > Obra > OS > Laudos.

---

## 11. Emissão do Laudo — Snapshot, Número do Servidor e PDF

**Snapshot do cabeçalho (servidor):**
- Em `reports`, a coluna `header_snapshot` (JSONB) armazena os dados da empresa emissora congelados no momento da emissão (transição `approved → issued`): razão social, nome fantasia, CNPJ, endereço completo, telefone, e-mail, responsável técnico, prefixo, logo_path, logo_sha256.
- Preenchido SEMPRE pelo servidor (trigger SQL); o cliente não envia nem altera (campo imutável).
- O snapshot entra no cálculo do `data_hash` (SHA-256), tornando o laudo emitido imutável.

**Número do laudo pelo servidor:**
- O rascunho local mostra "RASCUNHO". O número definitivo `{PREFIXO}-{MÉTODO}-{ANO}-{SEQ(3 dígitos))}` é atribuído pelo servidor na emissão.
- Sequência atômica por tenant/método/ano via função SQL `public.next_report_number(p_tenant, p_method, p_year)` com upsert em `report_number_counters`.
- Prefixo configurável por tenant (`report_prefix`, padrão `END`).
- Não alterar o `sync_worker` nesta tarefa; a chamada à função deve ser documentada na tarefa F (backend de sincronização).

**PDF oficial (revisto em 18/11/2026):**
- Gerado pela API no momento da emissão (`backend/app/pdf/laudo_pdf.py`, WeasyPrint), só com dados do servidor: cabeçalho e rodapé pelo `header_snapshot` (nunca pela configuração atual); cliente, obra, inspetor e qualificação pelo `client_snapshot`; corpo técnico do método; conclusão; **fotos, croqui e esboço**; responsáveis (inspetor, aprovador, emissor, responsável técnico).
- Logo e cada foto conferidas pelo SHA-256 guardado no banco; se algo divergir, o PDF não é gerado.
- Tabela com o SHA-256 de cada evidência e quadro de autenticidade: QR para `axosrelatorios.com/verificar/{documento}/{revisao}`, SHA-256 do conteúdo (`data_hash`) e aviso de que não é assinatura digital ICP-Brasil.
- Um PDF por revisão: guardado no bucket privado `report-pdfs` sem sobrescrever e registrado em `report_pdfs` (apenas inserção). A API só entrega o PDF a quem enxerga o laudo e confere o SHA-256 antes de entregar.
- `QR_BASE_URL` = `https://axosrelatorios.com/verificar`.
- Nomes dos campos por método no PDF: `backend/app/pdf/campos_metodo.json`, gerado do app por `npm run gerar:campos-pdf`.

**Verificação pública (`/verificar/{documento}/{revisao}`):** sem login. Mostra se o laudo é válido ou foi substituído (com a revisão vigente), número, revisão, método, data de emissão, empresa emissora e os SHA-256 do conteúdo e do PDF. Não mostra pessoas, cliente nem obra. Limite de 120 consultas por hora por origem. Quem recebeu o PDF pode conferir o arquivo: o SHA-256 é calculado no próprio aparelho e o arquivo não é enviado.

**Qualificações (SNQC):** o administrador cadastra na Equipe (pessoa, método, nível, número, órgão certificador e validade). No laudo, o inspetor escolhe a sua, do mesmo método; qualificação vencida na data do ensaio não passa.

**Fluxo na tela:** painel "Situação do laudo" nas telas de laudo. O inspetor envia para revisão (só laudo de obra, com qualificação e já sincronizado); administrador ou supervisor aprova, devolve com motivo ou emite. Laudo emitido só muda por nova revisão. Em revisão, aprovado, emitido ou substituído, o formulário fica só leitura.

**Tabelas/Storage:**
- `report_pdfs`: id, tenant_id, report_id, storage_path, sha256, generated_at. Só inserção (trigger bloqueia update/delete). RLS de leitura por tenant.
- `report_number_counters`: tenant_id, method, year, seq (único por tenant+method+year).

---

## 12. Contratantes, Obras e Ordens de Serviço

**Modelo de dados:**
- `clients` (contratantes): id, tenant_id, legal_name, cnpj, address, contact_name, contact_email, contact_phone, active, created_by, created_in_field, needs_review.
- `sites` (obras): id, tenant_id, client_id, name, address, city, uf, contract_ref, situation (active/concluded/cancelled), created_by, created_in_field, needs_review.
- `work_orders` (ordens de serviço): id, tenant_id, client_id, code, site_id, scheduled_for, assigned_to, method (end_method opcional), notes, created_by, created_in_field, needs_review.

**Campos controlados pelo servidor:**
- `tenant_id`, `created_by`, `created_in_field`, `needs_review` são definidos pelo servidor a partir do token JWT e do papel do usuário. O cliente nunca envia esses valores.
- `created_in_field` = true quando o criador tem papel de inspetor.
- `needs_review` = true sempre para criação em campo; supervisor/admin marca como revisado (false).

**Regras de negócio (RLS):**
- Admin e supervisor: ler, criar e editar tudo do próprio tenant.
- Inspetor: ler contratantes e obras ativas do tenant e as OS atribuídas a ele ou criadas por ele. Pode criar contratante, obra e OS somente se `allow_field_creation` estiver ligado (needs_review e created_in_field nascem verdadeiros). Pode editar apenas o que criou enquanto needs_review for verdadeiro. Não apaga nada.
- Nenhuma leitura ou escrita entre tenants.

**Telas (Cadastros):**
- Abas: Contratantes, Obras, Ordens de serviço.
- Lista, busca, criar e editar, validação.
- Filtro "Pendentes de revisão" com contador para supervisor e admin.
- Marca "Criada em campo" para itens criados pelo inspetor.

**Cabeçalho do laudo:**
- `DocumentHeader` exibe bloco de serviço: contratante, obra, local, número do contrato, número da OS (lidos da OS do laudo, somente leitura).
- `header_snapshot` inclui esses campos, preenchido pelo servidor na emissão e incluído no hash. Depois de emitido, alterar contratante/obra/OS não muda o laudo.

**Sincronização (documentado em docs/obras-os.md):**
- Ordem de envio: contratantes, obras, OS, laudos.
- UUID do cliente como identidade. Reenvio idempotente.
- Códigos de erro: CLIENT_NOT_FOUND, SITE_NOT_FOUND, WORK_ORDER_NOT_FOUND, DUPLICATE_NUMBER, FIELD_CREATION_DISABLED, DEPENDENCY_FAILED, FORBIDDEN, VALIDATION_ERROR, UNKNOWN.

**Vocabulário:** Contratante > Obra > OS > Laudos. Nunca usar "cliente" sem deixar claro qual dos dois (empresa emissora = tenant; contratante = cliente da inspeção).

---

## 13. Backend de Sincronização e Contrato (Tarefa F)

**Arquitetura:**
- Gravação síncrona na requisição `POST /api/sync/reports`, com JWT do usuário repassado ao Supabase (RLS e triggers enxergam o usuário real). Sem `service_role` para gravar laudos.
- Lote de até 20 itens por requisição, cada item em sua própria transação (um erro não bloqueia os outros).
- Itens processados nesta ordem: clients, sites, work_orders, reports.

**Contrato de sincronização (docs/sync-contract.md):**
- Tipos de item: clients, sites, work_orders, reports.
- Cada item tem `client_id` (UUID gerado pelo cliente) e `client_revision` (inteiro crescente para idempotência).
- Campos controlados pelo servidor (ignorados/sobrescritos se enviados pelo cliente): `tenant_id`, `inspector_id`, `created_by`, `created_in_field`, `needs_review`, `id`, `created_at`, `updated_at`, `report_number`, `data_hash`, `header_snapshot`, status além de `draft`/`submitted`.

**Regras de gravação:**
- Idempotente por `client_id`: se `client_revision` <= revisão gravada, responder `ok` sem alterar.
- Criar laudo: status `draft`; `tenant_id` e `inspector_id` do token; `work_order_id` validado pelo tenant; `template_id` resolvido pelo servidor (template ativo do tenant para o método); `TEMPLATE_NOT_FOUND` se não houver.
- Atualizar: só quando `draft` ou `returned` e pertence ao inspetor. Caso contrário → `LOCKED`.
- `submit=true`: transição `draft → submitted` pelo caminho normal (gatilhos do banco rodam).
- Veredito do inspetor (A, R, NEC, AC) NÃO é status de workflow. `approved` e `issued` só o servidor define.

**Códigos de erro de laudo:**
- `QUALIFICATION_EXPIRED`, `INSTRUMENT_EXPIRED`, `MISSING_REQUIRED`, `LOCKED`, `WORK_ORDER_NOT_FOUND`, `TEMPLATE_NOT_FOUND`, `FORBIDDEN`, `VALIDATION_ERROR`, `UNKNOWN`.
- Códigos de obras/OS: `CLIENT_NOT_FOUND`, `SITE_NOT_FOUND`, `DUPLICATE_NUMBER`, `FIELD_CREATION_DISABLED`, `DEPENDENCY_FAILED`.

**Schema SQL:**
- Tabela `reports` ganha coluna `report_number text` (número definitivo do laudo, atribuído pelo servidor).
- Tabela `report_number_counters` (tenant_id, method, year, seq) para sequência atômica.
- Função `public.next_report_number(p_tenant, p_method, p_year)` retorna `{PREFIXO}-{MÉTODO}-{ANO}-{SEQ(3 dígitos)}`.

**Commits da tarefa:**
- `891792b` (db: reports ganha coluna report_number e índice)
- `287dda9` (feat(sync): rota síncrona POST /api/sync/reports com transações por item)
- `5e1c62f` (docs: contrato de sincronização)

---

## 14. Dexie, Fila de Sincronização e Estados do Laudo (Tarefa E)

**Banco local (Dexie):**
- Tabela `reports`: id (UUID), tenantId, method, workOrderId, data, verdict, localStatus, serverStatus, clientRevision, serverRevision, reportNumber, updatedAt, lastSyncAt, lastError.
- Tabelas `clients`, `sites`, `workOrders`, `qualifications`, `instruments`, `tenantConfig` para cache offline.
- Anexos existentes ficam ligados ao laudo por `id`.
- Migração única dos laudos do `localStorage` para o Dexie.

**Gerenciador de sincronização (`services/sync.ts`):**
- Disparo: ao abrir o app logado, evento online, aba volta a ficar visível, botão "Sincronizar agora", a cada 60s com aba visível e conexão.
- `navigator.onLine` como dica, não como verdade: erro de rede conta como offline.
- Lote de até 20 itens por requisição para `POST /api/sync/reports`.
- Uma execução por vez (trava).
- Ordem: clients, sites, work_orders, reports.
- Erros retryable (rede, 5xx): backoff 15s, 30s, 1min, 2min, até 5min.
- Erros não retryable (qualificação vencido, dado obrigatório faltando, bloqueado, duplicidade): param até o inspetor editar.
- Nunca apagar dados locais por ter sincronizado.

**Estados do laudo:**
- `localStatus`: rascunho, pronto, enviando, sincronizado, erro.
- `serverStatus`: rascunho, enviado, aprovado, emitido, returned, superseded.
- Número exibido como "RASCUNHO" até o servidor devolver o definitivo.

**Interface:**
- Indicador global no cabeçalho: online/offline, número de pendentes e botão "Sincronizar agora".
- Chip de estado em cada laudo.
- Filtro "Pendentes".
- Faixa de erro com mensagem e ação para corrigir.
- "Finalizar laudo": valida campos obrigatórios e confere qualificação e instrumentos no cache.
- "Novo laudo": escolher OS do cache (Minhas OS). Se não houver, criar OS: escolher obra do cache ou criar obra rápida (nome e contratante), e contratante do cache ou novo só com o nome. Tudo gravado localmente com UUID e marcado como pendente. Quando `allow_field_creation` estiver desligado, esconder a criação e mostrar "Peça ao supervisor para cadastrar a obra e a OS".
- PDF oficial: botão habilitado só quando o servidor marcar emitido. Antes disso, "Disponível após sincronizar". Sem via de campo.

**Atualização de cache:**
- Atualizar cache (OS, obras, contratantes, qualificações, instrumentos, configuração da empresa) após o login e após cada sincronização bem-sucedida.

**PWA:**
- `vite.config.ts`: remover cache de rotas inexistentes (ordem_servico, template). Dexie guarda os dados, não cachear a API REST.
- Dados de exemplo só atrás da flag de desenvolvimento.

**Commits da tarefa:**
- `5a34ded` (feat(db): Dexie schema com stores reports, outbox, clients, sites, workOrders, tenantConfig + migração do localStorage)
- `cfe3327` (feat(sync): SyncManager com outbox, backoff exponencial e sincronização offline-first)
- `78b5ea5` (feat(frontend): Dexie substituindo localStorage para laudos)
- `940556d` (feat(frontend): SyncStatusIndicator, ReportStatusChip e status de laudo no Hub)
- `92fc597` (feat(pwa): remover cache de rotas inexistentes do Service Worker)

**Pendências:**
- Testes SQL para sites/RLS não executados (banco não aplicado em ambiente de teste).
- Telas de cadastro usam dados mockados — integração real com Supabase na Tarefa F.
- Substituir cabeçalho/rodapé nas demais páginas de método.

---

## 15. Módulo de Obras / Escopo / Avanço (planos de Equipe (ver valores.md))

**Objetivo:** A empresa informa a quantidade de serviço contratada por obra e acompanha, por gráficos, o andamento medido pelos laudos emitidos. Público: gerente. Exclusivo do plano Empresas.

**Modelo de dados:**
- `obra_escopo_linha`: id, tenant_id, site_id, method (um dos 16 métodos END), unidade (junta/ponto_medicao/peca/metro_linear/m2/filme/equipamento), quantidade_prevista, referencia_tag (opcional), ativo, created_by, created_at, updated_at. RLS por tenant.
- `obra_escopo_revisao`: id, tenant_id, linha_id, quantidade_anterior, quantidade_nova, motivo (obrigatório), created_by, created_at. Append-only: todo aditivo/supressão gera registro; nunca editar linha sem gravar histórico.
- `laudo_escopo_vinculo`: id, tenant_id, laudo_id, linha_id, quantidade_inspecionada, quantidade_aprovada, quantidade_reprovada (aprovada + reprovada = inspecionada), laudo_origem_id (reinspeção), created_by, created_at. Tabela separada: laudos já emitidos podem receber vínculo depois, sem alterar `reports`. RLS por tenant.

**Regras de cálculo (servidor):**
1. Só contam laudos emitidos (aprovado + sincronizado). Rascunho/en avaliação/provisório não entram.
2. Revisão: conta apenas a revisão mais recente. Nunca somar original e revisão.
3. Laudo reprovado conta como inspecionado, não como aprovado.
4. Reinspeção: reprovado virado aprovado conta como aprovado, sem contar de novo como inspecionado.
5. Avanço aprovado % = aprovado / previsto. Avanço inspecionado % = inspecionado / previsto.
6. Se aprovado ou inspecionado passar de 100% do previsto → excesso de escopo (sugerir aditivo, não bloquear).
7. Previsão de término: ritmo médio das últimas 4 semanas aplicado ao saldo restante. Menos de 4 semanas → "dados insuficientes".

**Campos no formulário do laudo:**
- Seletor de linha de escopo e campos quantidade inspecionada, aprovada e reprovada. Opcionais para quem não usa o módulo.

**Endpoint:**
- `GET /api/avanco/{obra_id}`: cálculo no servidor, retorna resumo, linhas, previsão.

**Permissões:**
- Gerente e administrador: veem e configuram o módulo, incluindo metas, preços e painel de todas as obras.
- Inspetor: vê o painel completo da obra, inclusive as colunas dos colegas, com ocultador nas configurações da empresa (ligado por padrão).
- Plano Individual: aba bloqueada com descrição curta e chamada para upgrade.

**Telas:**
- Escopo: cadastro de linhas e histórico de aditivos/supressões.
- Avanço: filtros por período/método/inspetor; Curva S; rosca (aprovado / reprovado / saldo); barras por método; produção por inspetor (colunas verticais, sem ranking); pendências; previsão de término. Exportar PDF do painel.

**Validação:** `grep -rniE "\bndt" frontend/src backend` → zero; busca por `abendi` → zero.

---

## 16. Fluxo Operacional — Três Páginas (04/11/2026)

**Encadeamento:** Login → Obras → Painel Operacional, uma página abrindo a outra.

1. **Login:** ao entrar, cai na página de Obras.
2. **Obras (`frontend/src/pages/ObrasPage.tsx`):** lista de obras do tenant gravadas no Dexie (`sites`, `clients`). Botão "Selecionar"/"Abrir Painel" na linha marca a obra como obra atual (ObraContext, `localStorage axos_obra_atual`) e abre o Painel Operacional. Botão secundário alterna o status da obra: "Concluir" → `situation = concluded` com confirmação; obra concluída mostra "Reativar" → volta para `active`.
3. **Painel Operacional (`frontend/src/pages/HubPage.tsx`):** catálogo com os 16 métodos. Com obra selecionada, clique em método abre o modal "Registro de Laudo END" com vínculo à obra (seção Vínculo com Escopo); sem obra, abre a página dedicada do método. Botão "Voltar às Obras" no topo retorna à página de Obras.

**Correção de bug (modal condicional):** o `InspectionModal` não verificava a prop `isOpen` no JSX e aparecia aberto sobre qualquer página logo após o login. Corrigido com retorno antecipado `if (!isOpen) return null` (após todos os hooks de estado).

**Uniformidade de cabeçalhos (padrão de hierarquia nas duas páginas):**
- Título principal `h1` 29px peso 600 (HUB: "Painel Operacional"; Obras: "Obras").
- Na linha do botão de volta, `h2` 24px (HUB: "Catálogo de modelos" + botão "Voltar às Obras"; Obras: "Obras e Escopo" + botão "Voltar ao Catálogo").
- Contêiner com padding 32px; espaçamento título → caixa de voltar de 32px em ambas.

**Botão Gerar PDF (`frontend/src/components/InspectionTable.tsx`):** ícone e texto na mesma linha (`inline-flex`, `align-items: center`) nas ocorrências de linha e cabeçalho; texto e ícone brancos sobre o fundo azul.

**Verificação:** `npx tsc -b` passa; fluxo testado com Enter no login; busca pela sigla inglesa proibida → ZERO ocorrências.

---

## 17. Painel de Avanço de Obra — Fonte de Dados e Ocultador (04/11/2026)

**Dados do painel (`ObraResumoAvanco` + endpoint `/api/avanco/{obra_id}`):**
- Avanço conta apenas laudos **emitidos** (`issued`), pela revisão de maior `revision` de cada documento (`document_id`); a busca cobre todas as revisões dos laudos vinculados à obra, mesmo as sem vínculo — nessas, vale o vínculo da revisão anterior.
- Colunas reais de `reports`: data = `inspection_date`; inspetor = `inspector_id` (nome em `profiles.full_name`); método via `template_id` → `report_templates.method`.
- Estados de laudo usados no painel seguem o enum do banco: `submitted` (enviado, gera pendência após 3 dias) e `returned` (devolvido, gera retrabalho).

**Ocultador de produção de colegas (`tenants.ocultar_producao_colegas`, migração 0003):**
- Ligado e usuário do papel inspetor: as listas **Produção por Inspetor** e **Pendências** mostram apenas o próprio trabalho.
- Gerente e administrador sempre veem a produção de todos.
- O painel da obra (resumo, Curva S, rosca, linhas de avanço) permanece **completo** para o inspetor — o ocultador esconde nome e produção dos colegas, não o progresso da obra.
- A coluna só pode ser alterada por administrador (política `tenants_update` da 0001 + `GRANT UPDATE` na migração 0003).

**Fila de sincronização (item do painel de cadastro):**
- Toda obra e contratante criados em "Nova Obra" entram no `db.outbox` (entidade `site`/`client`, operação `create`) e sobem ao servidor pelo fluxo padrão do `sync.ts`, na ordem: clientes → sites → ordens de serviço → laudos.
- URL da API backend centralizada em `frontend/src/config.ts` (`API_BASE_URL`).

---

## 18. Os 16 Métodos END e a Fundação de Dados (05/11/2026)

**Métodos (decisão do dono do produto):** VT, PT, MT, UT, RT, ET, LT, LT_VACUO, PAUT, TOFD, CRDR, ECA, EA, IRT, ACFM, TFM. São os mesmos códigos no app, no tipo `public.end_method` do banco, no contrato de sincronização e nos modelos globais (`0004_modelos_metodos.sql`). Os formulários de cada método serão refinados em etapa própria.

**Salvamento:** as 16 telas e o formulário rápido gravam pelo mesmo caminho (`handleSaveReport` em `App.tsx`). Veredito do inspetor fica em `verdict`, nunca no status de workflow.

**Obra e OS:** todo laudo no servidor pertence a uma OS. Com obra selecionada, `ensureObraWorkOrder` cria uma OS por inspetor e obra na primeira gravação. Sem obra, o laudo fica no aparelho e não sobe.

**Sincronização:** `services/sync.ts` envia a fila para `POST /api/sync/reports`, na ordem contratantes, obras, OS, escopo e laudos, e depois atualiza o cache local pelo Supabase. Erros de dependência e falhas temporárias tentam de novo com backoff; os demais esperam o usuário editar o item.

**Número do laudo:** gerado pelo gatilho do banco na transição `approved → issued`. Revisão mantém o número do documento. `reports.client_revision` é o contador do aparelho; `reports.revision` é a revisão do documento.

**Emissão:** `POST /api/sync/emitir/{id}` usa o JWT do revisor e gera o PDF oficial na hora (ver seção 11).

---

## 19. Landing Page Comercial (05/11/2026)

Site estático em `landing/`, separado do app, para buscadores lerem o conteúdo direto. Público: empresas de inspeção que atendem órgãos federais e estaduais; quem decide é o dono ou diretor e o responsável técnico. Estrutura de copy em SPIN Selling: situação, problema, implicação e necessidade de solução.

- Visual segue o sistema: tema escuro, Arial, raio 5px, tokens de `axos-relatorios`, largura 1140px, sem gradiente e sem emoji. A regra de marketing do `design/` (Cormorant e Montserrat) não se aplica por decisão do dono do produto.
- SEO: um H1, H2 por seção, H3 nos itens, dados estruturados (Organization, SoftwareApplication, FAQPage), `robots.txt` e `sitemap.xml`.
- Texto da página só promete o que está no PRD: sem depoimentos, clientes, números de mercado ou preços inventados.
- `assets/imagem-1.svg`, `imagem-2.svg` e `imagem-3.svg` são espaços reservados para as 3 imagens definitivas (1200 x 900).
- Vocabulário (09/12/2026): o texto fala com quem decide a compra (dono, diretor e responsável técnico da empresa de END), com palavras de rastreabilidade, histórico auditável e acervo pronto para auditoria, sem perder a língua técnica de END e sem declarar conformidade. Regras e troca de palavras em `docs/comercial/vocabulario-e-copy.md`.
- Páginas por método (19/11/2026): `/laudos/` e uma página para cada um dos 16 métodos, para quem procura "laudo de líquido penetrante", "laudo de ultrassom" etc. e para as IAs. São geradas a partir dos campos do próprio formulário do app (`npm run gerar:paginas-metodos`), então só mostram o que o laudo registra. Estão no `sitemap.xml` e no `llms.txt`.

## Contratação e Pagamento (revisto em 09/11/2026)

- Fluxo definido pelo dono do produto: card da página inicial, formulário da empresa, pagamento na Stripe, volta à página inicial, e-mail para criar a senha, botão Entrar, login, Obras, painel operacional.
- A conta só nasce depois do pagamento, criada pelo servidor (`routers/contratacao.py`), quando a Stripe avisa. O link do e-mail cria a senha e confirma o e-mail.
- Individual, Equipe 3, Equipe 5 e Equipe 10 abrem o link de pagamento da Stripe (`pages/ContratarPage.tsx`), na moeda BRL, com cobrança mensal. O número do pedido vai como `client_reference_id`, para ligar o pagamento ao pedido.
- Acima de 10 inspetores: sob consulta, sem link. A AXOS entra em contato.
- 30 dias grátis só na primeira contratação, com cartão: o servidor cria a página de pagamento da Stripe de cada pedido com o teste de 30 dias (cobrança no 31º dia) e cartão obrigatório. O teste vale uma vez por CPF ou CNPJ, e-mail e empresa; quem já usou paga desde o primeiro dia, com aviso antes. O cliente não recebe link fixo. Pendente (10/12/2026, pedido do dono do produto): o e-mail ainda é comparado letra por letra, então variações do mesmo endereço ("fulano+1@gmail.com", "f.ulano@gmail.com") passam como e-mails novos quando o CPF ou CNPJ também é outro. Corrigir comparando o e-mail limpo (minúsculo, sem o "+algo" e, no Gmail, sem os pontos). Convite da equipe nunca dá teste grátis.
- Teste grátis só com cartão (decisão de 19/11/2026): não existe teste sem cartão. "Criar conta" na tela de entrar é só para quem recebeu convite da equipe; a conta criada assim, sem convite, nasce sem dias grátis e precisa contratar um plano para registrar laudos (`0011_teste_so_com_cartao.sql`).
- O servidor só libera o plano com aviso assinado pela Stripe e valor igual ao do plano. Conta ou CNPJ já existentes e valor diferente ficam em análise da AXOS.
- Assinatura encerrada interrompe laudos novos e mantém os dados.
- Pedido sem pagamento é apagado depois de 7 dias, quando o pedido seguinte chega.
- Chave secreta e segredo de webhook da Stripe ficam só no servidor, nunca em variável `VITE_` nem no repositório.
- A conta Stripe é da **Axos Hub**, empresa dona dos produtos. A página de pagamento mostra "Axos Hub" (decisão de 19/11/2026); o nome de cada produto na Stripe deixa claro que é o Axos Relatórios.
- Depois do pagamento, a Stripe leva a pessoa para `https://axosrelatorios.com/?pagamento=ok`.

## Regra Permanente: Testar Sempre

Regra permanente, definida pelo dono do produto em 08/11/2026: **testar sempre**. Nenhuma alteração é dada como pronta sem teste.

- Toda mudança visível é testada no navegador, no computador e no celular, em todas as telas afetadas.
- Em campo as empresas usam notebook, tablet e iPad, mas o AXOS inteiro tem de funcionar também no celular: testar nos três tamanhos (computador, tablet e celular).
- Depois de cada publicação, o resultado é conferido também no site no ar.
- O resumo final diz o que foi testado, o resultado e o que ficou sem teste.

## Requisito: Preparação para ISO 27001, ISO 9001 e ABNT

Objetivo definido pelo dono do produto em 08/11/2026: preparar o AXOS para auditoria e futuras certificações **ISO/IEC 27001 e ISO 9001**, com possibilidade de certificação pela ABNT.

- Essas normas certificam o sistema de gestão da empresa, não o software. Nenhum código, sozinho, torna o AXOS conforme.
- Nenhuma tela, texto ou documento pode declarar conformidade, certificação ou exibir selo antes do certificado emitido.
- Toda mudança de backend, banco ou infraestrutura deve considerar segurança, rastreabilidade e evidência para auditoria.
- Situação e prioridades: `docs/conformidade/analise-de-lacunas.md`. Atualize esse arquivo quando uma lacuna for fechada.
