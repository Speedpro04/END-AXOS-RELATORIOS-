# Portaria Inmetro 62/2026: análise do sistema e planos das fases

Criado em 08/12/2026. Atende ao "Passo 0" do pedido em `C:\DIARIO-OFICIAL-DE-NORMAS-PARA-2027\pedido-para-o-executor-do-sistema.txt`.

**Situação em 08/12/2026:** Fase 1 no ar (commit 8ee312e, Deploy da API e do site feito em 08/12/2026); falta testar revisão e cancelamento com um laudo emitido de verdade. Fase 2 aprovada (seção e). Parte 2a (cadastros) programada e testada; a migração 0015 já está no banco do ar (sem o Deploy do site e da API). Parte 2b (ligação com o laudo) programada e testada; a migração 0016 já está no banco do ar. Parte 2c (vencimentos e aparelho não confiável) programada e testada no computador; a migração 0017 já está no banco do ar (09/12/2026). Falta o Deploy da API e do site das partes 2a, 2b e 2c.

Lembrete: a portaria vale para o cliente (SPIE), não para a empresa de END. Nenhum texto do sistema pode dizer "conforme Portaria 62" ou "certificado pela Portaria 62". O Axos guarda e comprova; quem responde pelo laudo é o emissor e o PLH.

---

## a) O que já existe hoje

| Pedido | Situação | Onde |
|---|---|---|
| Emissão oficial com número | Pronto | `0001_initial_schema.sql` (gatilho de `reports`, `next_report_number`), `POST /api/sync/emitir` |
| Laudo emitido não pode ser alterado | Pronto, travado no banco | gatilho `reports_before_update` (REPORT_IMMUTABLE) |
| PDF oficial não pode ser trocado | Pronto | `report_pdfs` só aceita inserção; download confere o SHA-256 |
| Correção só por nova revisão | Pronto, mas sem motivo | `create_report_revision`, botão "Nova revisão" |
| Aprovação antes da emissão | Pronto | estados enviado, devolvido (com motivo), aprovado e emitido |
| Trilha de auditoria que não se apaga | Pronto | `audit_log` só aceita inserção |
| QR Code e página pública de conferência | Pronto | `laudo_pdf.py`, `verificacao.py`, `VerificarPage.tsx` |
| Certificado do inspetor válido na data do ensaio | Pronto (chamado de SNQC) | gatilho bloqueia o envio; tela Equipe |
| Calibração do aparelho válida | Só no banco, sem tela | tabelas `instruments` e `report_instruments` |
| Procedimento com revisão | Só texto livre | campos `procedimento` e `revisaoProcedimento` |
| Motivo da revisão e valores anterior e novo | Não existe | |
| Cancelamento com motivo | Não existe | |
| Hora do aparelho em campo | Não vai ao servidor | contrato de sincronização não envia |
| Pacotes de auditoria, do fornecedor e exportação | Programado em 09/12/2026 (Fases 3 a 5) | `acervo.py`, migração 0019 |

Pendência que já existia: o fluxo completo (emitir, PDF oficial, QR) ainda não foi testado no ar com conta real.

## b) O que falta, por fase

- **Fase 1, emissão e revisão controlada:** motivo e tipo da revisão, registro do que mudou, cancelamento, hora do aparelho e histórico na tela. Detalhes abaixo.
- **Fase 2, inspetores, aparelhos e procedimentos:**
  - tela de cadastro de aparelhos (com patrimônio) e escolha do aparelho no laudo, no lugar do texto livre;
  - cadastro de procedimentos com revisão;
  - "ISO 9712" no cadastro de certificados;
  - alerta de vencimento por e-mail;
  - análise de impacto quando um aparelho for marcado como não confiável.
- **Fase 3, QR Code:** programada em 09/12/2026 (migração 0019). Corrente de selos: cada PDF oficial ganha um selo ligado ao anterior, e a página do QR mostra se o selo confere. Uma cópia da corrente sai do banco na exportação do acervo, com um programa que a confere sem internet. Falta o teste no ar com o PDF alterado de propósito. Cofre externo (cópia diária fora do Supabase) fica para quando houver decisão de custo.
- **Fase 4, pacotes:** programada em 09/12/2026: pacote de auditoria por laudo, pacote do fornecedor, exportação do acervo e validação do PLH registrada pela empresa de END com evidência (decisão do Marcos).
- **Fase 5:** parte sem custo programada em 09/12/2026: conferência diária automática dos códigos e da corrente, e conferência na hora com os arquivos dos PDFs. Carimbo de tempo e ICP-Brasil só com aprovação: levantamento na seção f.

## c) Plano da Fase 1

### O que o usuário vai ver

1. **Nova revisão pede tipo e motivo.** Ao clicar em "Nova revisão", abre um quadro com:
   - Tipo:
     - erro formal (nome, número, digitação);
     - erro técnico (leitura, extensão, resultado ou conclusão);
     - devolvido pelo cliente;
     - aparelho não confiável;
     - substituição total.
   - Motivo: texto obrigatório.

   A revisão segue o mesmo caminho de hoje (rascunho, enviar, aprovar, emitir), com a mesma regra de aprovação.
2. **O que mudou fica registrado sozinho.** Quando a revisão é emitida, o servidor compara com a revisão anterior e guarda cada campo alterado com o valor anterior e o novo. Ninguém digita isso, então não há como esquecer ou mentir.
3. **O PDF da revisão mostra o tipo e o motivo** logo abaixo de "Revisão N · substitui a revisão N-1".
4. **Cancelar laudo.** Botão "Cancelar laudo" no laudo emitido, para quem emitiu por engano. Motivo obrigatório.
   - O laudo vira "Cancelado" e o PDF original continua guardado.
   - A página do QR Code passa a mostrar "Cancelado em dd/mm/aaaa".
   - Nada é apagado.
5. **Histórico de revisões no laudo:** uma lista com cada revisão, o tipo, o motivo, quem pediu, quando, quem aprovou, quem emitiu e os campos alterados.
6. **Hora em campo:**
   - o aparelho passa a enviar a hora em que o laudo foi salvo e a hora do próprio relógio no momento de sincronizar;
   - o servidor compara essa hora com a dele: se o relógio do aparelho estiver adiantado ou atrasado mais que o limite, o laudo fica marcado e o revisor vê um aviso;
   - a coleta sem internet não muda em nada.

### O que muda no banco (migração 0013, testada antes no PGlite)

- Nova situação `cancelled` no laudo. Só é possível passar de emitido para cancelado, por administrador ou supervisor, através de uma função que exige o motivo.
- Novos campos no laudo, preenchidos pelo servidor e que não mudam depois:
  - `revision_type`, `revision_reason`, `revision_requested_by` e `revision_requested_at` (revisão 1 em diante);
  - `revision_changes`: os campos alterados, com valor anterior e novo, calculados na emissão;
  - `cancelled_at`, `cancelled_by` e `cancel_reason`;
  - `device_saved_at` e `device_clock_offset_s` (diferença do relógio do aparelho, em segundos).
- `create_report_revision` passa a exigir o tipo e o motivo.
- O hash do laudo passa a incluir o tipo e o motivo da revisão.
- A trilha de auditoria registra o cancelamento e o pedido de revisão com o motivo.
- Testes automáticos do banco (`supabase/tests`) ganham os casos novos:
  - revisão sem motivo é recusada;
  - cancelado não pode ser alterado;
  - não se cancela sem motivo;
  - inspetor não pode cancelar.

### O que muda na API e nas telas

- **Sincronização:** o laudo aceita `device_saved_at` e `device_clock` como campos opcionais. Aparelhos com a versão antiga do app continuam funcionando.
- **PDF oficial:** mostra o tipo e o motivo da revisão.
- **Página de conferência:** ganha a situação "cancelado".
- **Tela do laudo** (`FluxoLaudo.tsx` e `fluxoLaudo.ts`):
  - quadro de nova revisão;
  - botão de cancelar;
  - histórico de revisões;
  - aviso de relógio fora de hora.
- **Listas de laudos:** passam a reconhecer "Cancelado".

### Permissões

| Ação | Quem pode |
|---|---|
| Pedir nova revisão | Administrador, supervisor e o inspetor que fez o laudo (a decidir, ver abaixo) |
| Aprovar e emitir a revisão | Igual a hoje |
| Cancelar laudo | Administrador e supervisor |
| Ver histórico | Quem já vê o laudo hoje |

### O que pode quebrar (e como evitar)

- **Situação nova no banco:** toda tela que lê a situação do laudo precisa conhecer "cancelado". Vou procurar e ajustar cada uma (`sync.ts`, `types/sync.ts`, listas, verificação).
- **Laudos de teste já emitidos:** continuam válidos. Revisões antigas ficam sem motivo, e o histórico mostra "não informado".
- **Aparelhos com o app antigo em cache:** não mandam a hora do aparelho. O campo fica vazio e nada é recusado.
- **Banco no ar:** a migração precisa ser aplicada no Supabase do projeto (wyotpprmtehttiluktxp) antes de publicar o site e a API. Se o site sair antes, o botão de revisão vai falhar.

### Decisões que preciso de você antes de programar

1. **Quem fica como inspetor da revisão?** Hoje vira inspetor quem clicou em "Nova revisão". Proposta: a revisão continua no nome do inspetor original, que corrige e reenvia. O supervisor só pede a revisão.
2. **A página pública do QR mostra o motivo do cancelamento?** Proposta: não. Mostra só "Cancelado em dd/mm/aaaa". O motivo fica interno.
3. **Limite do relógio do aparelho.** Proposta: avisar quando o relógio estiver mais de 5 minutos fora da hora certa.
4. **Avisar o cliente quando o laudo for revisado ou cancelado** (passo 7 do guia). Proposta: deixar para depois da Fase 1.

### Pronto quando

1. Consigo emitir um laudo, e o sistema bloqueia qualquer alteração.
2. Abro uma revisão com tipo e motivo, corrijo, aprovo e emito.
3. Vejo as duas revisões no histórico, com o motivo e os campos alterados.
4. O PDF da revisão mostra o motivo, e o QR da revisão antiga mostra "substituído".
5. Cancelo um laudo com motivo: ele não pode mais ser alterado e o QR mostra "cancelado".
6. Um laudo feito com o celular fora da hora mostra o aviso para o revisor.

Teste no computador, no tablet e no celular, depois no ar.

## d) Estimativa de esforço

| Fase | Tamanho | Observação |
|---|---|---|
| 1. Emissão e revisão controlada | Médio: 2 a 3 sessões de trabalho | a base já existe |
| 2. Inspetores, aparelhos e procedimentos | Grande: 3 a 5 sessões | telas novas e escolha do aparelho no laudo |
| 3. QR Code | Pequeno: 1 sessão | quase tudo pronto; falta o teste no ar |
| 4. Pacotes e exportação | Grande: 3 a 4 sessões | depende da decisão sobre o PLH |
| 5. Carimbo de tempo e ICP-Brasil | Depende do fornecedor | tem custo; só com aprovação |

---

## e) Plano da Fase 2: inspetores, aparelhos e procedimentos

Escrito em 08/12/2026, depois da Fase 1 no ar. O dono do produto decidiu fazer todas as fases antes dos testes com as 3 empresas.

### O que já existe

- **Certificados dos inspetores:** tabela `qualifications` (método, nível, número, organismo, validade) e tela Equipe. O banco já recusa enviar o laudo para revisão com certificado de outro método ou vencido na data do ensaio. Problemas: a tela chama tudo de "SNQC"; renovar é apagar e cadastrar de novo, e assim o histórico se perde.
- **Aparelhos:** tabela `instruments` (nome, tipo, número de série, certificado e validade da calibração) e ligação `report_instruments`, mas sem tela, sem cópia no aparelho para uso sem internet, e a sincronização não envia o aparelho. Hoje o inspetor digita fabricante, modelo e número de série em texto livre em cada laudo.
- **Procedimento:** só texto livre (`procedimento` e `revisaoProcedimento`).
- **Aviso de vencimento:** a tela Equipe mostra "Vencida". A API não envia e-mail (o envio de e-mail dela ainda é um esboço); hoje só o Supabase envia convite e senha.
- O banco do ar não tem nenhum laudo, então nenhum dado antigo precisa ser convertido.

### O que o usuário vai ver

1. **Aparelhos** (nova tela, administrador e supervisor): patrimônio, fabricante, modelo, número de série, métodos, situação (em uso, em calibração, não confiável, fora de uso) e as calibrações (laboratório, número do certificado, data da calibração, validade e o PDF do certificado, opcional). Cada calibração nova entra no histórico; nenhuma é apagada.
2. **Procedimentos** (nova tela): código, título, método, revisão e o PDF (opcional). Uma revisão nova do procedimento não apaga a anterior; os laudos antigos continuam ligados à revisão que usaram.
3. **Certificados ISO 9712** (tela Equipe): "SNQC" vira o nome do organismo (SNQC/Abendi, outro). Renovar cria um registro novo e guarda o anterior.
4. **No laudo:** o inspetor escolhe o aparelho e o procedimento de uma lista (que funciona sem internet). Fabricante, modelo, série e revisão do procedimento são preenchidos sozinhos e aparecem no PDF como hoje.
5. **Ao enviar para revisão e ao emitir:** certificado ou calibração vencida na data do ensaio impede o envio, com a explicação na tela (ver decisão 1).
6. **Aparelho não confiável:** ao marcar, o sistema lista os laudos feitos com ele no período (da última calibração até hoje, ajustável) e abre uma análise de impacto. Para cada laudo, o supervisor registra "sem impacto" (com justificativa) ou "revisar", que abre uma revisão do tipo "Aparelho não confiável", criada na Fase 1.
7. **Na ficha do aparelho:** todos os laudos feitos com ele.
8. **Aviso de vencimento:** painel com certificados e calibrações que vencem em 60 e 30 dias (ver decisão 3).

### O que muda no banco (migração nova, testada antes no PGlite)

- `instruments`: patrimônio, fabricante, modelo, métodos e situação. Nova tabela `instrument_calibrations` (só aceita inserção). A validade atual do aparelho passa a vir da calibração mais recente.
- Nova tabela `procedures` (código, título, método, revisão, PDF), revisões sem apagar.
- `qualifications`: certificado usado em laudo não pode ser alterado nem apagado; renovação é um registro novo ligado ao anterior.
- `reports`: ligação com o procedimento (`procedure_id`). Os aparelhos continuam em `report_instruments`.
- Envio e emissão: as regras de certificado e calibração continuam no banco, e entram as regras de aparelho e procedimento obrigatórios (ver decisão 2).
- Nova tabela de análise de impacto (aparelho, período, decisão por laudo, quem decidiu e quando). Só aceita inserção.
- Tudo entra na trilha de auditoria, como hoje.

### O que muda na API e nas telas

- Sincronização: o laudo passa a levar os aparelhos e o procedimento escolhidos; o servidor confere que são da mesma empresa e grava a ligação.
- Cópia sem internet: aparelhos e procedimentos ficam guardados no aparelho, como já acontece com os certificados.
- PDF: aparelho com patrimônio, série e calibração vigente na data do ensaio; procedimento com código e revisão. Tudo congelado na emissão (`client_snapshot`).
- Telas novas: Aparelhos, Procedimentos, Análise de impacto e o painel de vencimentos.

### Permissões

- Cadastrar e alterar aparelhos, calibrações, procedimentos e certificados: administrador e supervisor.
- Inspetor: vê aparelhos e procedimentos da empresa e os próprios certificados; escolhe no laudo.
- Análise de impacto: administrador e supervisor.
- Certificados continuam dado pessoal (LGPD): o inspetor vê só os seus.

### O que pode quebrar (e como evitar)

- **Campo sem internet:** se a lista de aparelhos não estiver guardada no aparelho, o inspetor fica sem escolher. A lista é baixada ao entrar, como os certificados, e o teste sem internet entra no "pronto quando".
- **Empresa sem aparelho cadastrado:** o laudo não sai. Por isso a tela de aparelhos vem antes, e a mensagem diz o que cadastrar.
- **Telas dos 16 métodos:** a escolha do aparelho e do procedimento é feita em um componente só, usado por todas.

### Decisões que preciso de você antes de programar

1. **Vencido na data do ensaio:** bloquear sempre (como hoje faz com o certificado) ou cada empresa escolhe entre bloquear e só avisar? Recomendo bloquear sempre: laudo com certificado ou calibração vencida não se sustenta na auditoria do cliente, e a escolha abriria uma brecha.
2. **Aparelho obrigatório:** proposta: obrigatório em todos os métodos, menos Visual, Líquido Penetrante e Estanqueidade (bolha e caixa de vácuo), que usam kit e consumível registrados como hoje. Procedimento obrigatório em todos.
3. **Aviso de vencimento:** só na tela agora, ou na tela e por e-mail ao administrador? O e-mail exige ligar o envio de e-mail na API, com a senha da caixa de suporte cadastrada no EasyPanel por você.
4. **Análise de impacto:** período padrão da última calibração até o dia em que o aparelho foi marcado, com o supervisor podendo ajustar. Decisão por laudo: "sem impacto" (com justificativa) ou "revisar".

### Decisões do dono do produto (08/12/2026)

1. Vencido na data do ensaio: bloquear sempre.
2. Aparelho obrigatório em todos os métodos, menos Visual, Líquido Penetrante e Estanqueidade; procedimento obrigatório em todos.
3. Aviso de vencimento só na tela por agora; e-mail fica para depois.
4. Análise de impacto: período padrão da última calibração até a marcação, ajustável; decisão por laudo "sem impacto" (com justificativa) ou "revisar".
5. Incluir o exame de vista anual do inspetor (exigência da ISO 9712), com o mesmo bloqueio quando vencido. Por ser dado de saúde (LGPD), guarda só a data, a validade e quem atestou, sem resultado nem arquivo.

### Entrega em 3 partes

- **2a, cadastros:** Aparelhos com calibrações, Procedimentos, certificados ISO 9712 com renovação.
- **2b, ligação com o laudo:** escolha no laudo (com e sem internet), regras de envio e emissão, PDF.
  - Feito (migração 0016): no envio para revisão o banco exige procedimento do mesmo método, aparelho (menos VT, PT, LT e LT vácuo) de outro método não, não confiável não, com calibração válida na data do ensaio, e exame de vista válido nessa data. Na emissão, o retrato do laudo guarda patrimônio, fabricante, modelo, laboratório e certificado da calibração usada, e o procedimento com a revisão; o exame de vista não vai para o laudo. A nova revisão leva procedimento e aparelhos.
- **2c, vencimento e não confiável:** painel de vencimentos (e e-mail, se aprovado) e análise de impacto.
  - Feito (migração 0017): "Marcar como não confiável" abre a análise (motivo e período, padrão da última calibração até hoje); para cada laudo emitido com o aparelho no período, decisão "sem impacto" ou "revisar" com justificativa, e "revisar" abre a revisão do tipo "Aparelho não confiável"; o aparelho só sai de "não confiável" com todos os laudos decididos; laudo não emitido com esse aparelho não é emitido. Tela Vencimentos com certificados, calibrações e exames de vista vencidos ou que vencem em 30 e 60 dias. E-mail fica para depois.

### Pronto quando

- Escolho um aparelho e vejo todos os laudos feitos com ele.
- Tento enviar um laudo com certificado ou calibração vencida e o sistema impede, explicando.
- Marco um aparelho como não confiável e vejo a lista de laudos para analisar.
- Faço um laudo sem internet escolhendo aparelho e procedimento, e ele sincroniza sem duplicar.
- Testes do banco, da API e do site passando; telas testadas no computador, no tablet e no celular, depois no ar.

## f) Fase 5 com custo: levantamento de fornecedores (09/12/2026)

Nada contratado. Preços de fontes públicas, sem tabela oficial: pedir proposta antes de decidir.

- **Carimbo de tempo** (prova oficial da data e hora da emissão): vendido por Autoridades de Carimbo do Tempo credenciadas pelo ITI, como Prodesp, Serpro, Certisign e Valid, com uso por API. Levantamentos antigos citam de R$ 0,02 a R$ 4,00 por carimbo, conforme o pacote; a Prodesp anuncia R$ 0,06 (confirmar se é por carimbo). Um carimbo por laudo emitido. Quem contrata: a Axos Hub, uma conta só para todos os clientes; o custo entra no preço do plano.
- **Assinatura ICP-Brasil** (PAdES): exige certificado digital de cada pessoa que assina (e-CPF). O e-CPF A1 de 1 ano custa em geral de R$ 120 a R$ 180. Quem compra: a empresa de END ou o próprio inspetor. Para o Axos, é trabalho de programação (assinar o PDF no servidor ou no aparelho), sem custo mensal próprio.
- **Cofre externo da corrente** (Fase 3, opcional): cópia diária do último selo num armazenamento que não deixa apagar nem trocar (por exemplo Amazon S3 com Object Lock ou Backblaze B2). Custa centavos por mês; precisa de conta aberta pelo Marcos.

Fontes: prodesp (solucoes.prodesp.sp.gov.br/carimbo-do-tempo), cryptoid.com.br (carimbo do tempo), rolmyjuncontabilidade.com.br e omie.com.br (preço de certificado digital 2026).
