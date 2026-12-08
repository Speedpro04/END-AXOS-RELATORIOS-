# Portaria Inmetro 62/2026: análise do sistema e plano da Fase 1

Criado em 08/12/2026. Atende ao "Passo 0" do pedido em `C:\DIARIO-OFICIAL-DE-NORMAS-PARA-2027\pedido-para-o-executor-do-sistema.txt`.

**Situação em 08/12/2026:** Fase 1 programada e testada no computador (banco de teste, testes do servidor e telas com servidor simulado). As 4 decisões foram aprovadas pelo dono do produto como propostas. As migrações 0013 e 0014 foram aplicadas no banco do ar pelo dono do produto em 08/12/2026 e conferidas. Falta o Deploy da API e do site e o teste no ar com conta real.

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
| Pacotes de auditoria, do fornecedor e exportação | Não existe | |

Pendência que já existia: o fluxo completo (emitir, PDF oficial, QR) ainda não foi testado no ar com conta real.

## b) O que falta, por fase

- **Fase 1, emissão e revisão controlada:** motivo e tipo da revisão, registro do que mudou, cancelamento, hora do aparelho e histórico na tela. Detalhes abaixo.
- **Fase 2, inspetores, aparelhos e procedimentos:**
  - tela de cadastro de aparelhos (com patrimônio) e escolha do aparelho no laudo, no lugar do texto livre;
  - cadastro de procedimentos com revisão;
  - "ISO 9712" no cadastro de certificados;
  - alerta de vencimento por e-mail;
  - análise de impacto quando um aparelho for marcado como não confiável.
- **Fase 3, QR Code:** quase tudo já existe. Falta mostrar "cancelado" na página de conferência (feito na Fase 1) e testar no ar com o PDF alterado de propósito. O guia pede o hash guardado também fora do banco editável: hoje ele fica no banco e no PDF. Avaliar uma cópia em local só de leitura.
- **Fase 4, pacotes:** tudo novo (pacote de auditoria por laudo, pacote do fornecedor e exportação do acervo).
- **Fase 5:** carimbo de tempo e ICP-Brasil, só com aprovação, porque tem custo.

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
