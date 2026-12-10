# Vocabulário e copy do Axos Relatórios

Criado em 09/12/2026, a pedido do Marcos, a partir de um guia de espelhamento de linguagem. Vale para a página inicial (`landing/index.html`), as páginas dos métodos (`frontend/scripts/gerar-paginas-metodos.mjs`), o `llms.txt`, e-mails comerciais e apresentações.

## 1. Para quem escrevemos

Quem compra é a gerência, a administração e a supervisão da empresa de END, junto com o responsável técnico (engenheiro, Profissional Habilitado). Eles respondem pelo contrato, pela medição e pela auditoria do cliente. O inspetor usa o sistema, mas não decide a compra (decisão do Marcos em 09/12/2026).

O texto mostra que estamos no mesmo nível administrativo e técnico de quem lê: fala a língua de quem administra (governança, evidência objetiva, prazo, medição, faturamento, auditoria) e a língua técnica de END e da qualidade (instrumento, calibração, procedimento, revisão controlada, segregação de funções, análise de impacto, não conformidade, ISO 9712, acuidade visual, TAG, NR-13). Quem lê é técnico e desconfia de jargão vazio.

Tom empresarial, sem ameaça (decisão do Marcos em 10/12/2026): o texto apresenta um novo padrão de trabalho, com o laudo digital, armazenado, rastreável e pronto para auditoria. Falamos com quem decide a compra, como o empresário, o gerente, o supervisor e o engenheiro. O inspetor não é o público da página, mas é peça fundamental: aparece com sutileza e respeito, como quem começa tudo com o registro em campo, e nunca é menosprezado. Títulos e perguntas com tom de ameaça ficam de fora, como "para quem não pode correr risco contratual" e "quantos dias de faturamento parado sua empresa suporta?".

## 2. Troca de vocabulário

| Evitar como foco | Usar |
|---|---|
| gerar PDF | laudo emitido, verificável e que não muda |
| preencher formulário, anotar | registrar o ensaio com autor, data, instrumento e procedimento |
| organizar por obra | rastreabilidade de cada ensaio, do campo à emissão |
| histórico | histórico auditável, que não aceita edição |
| economizar tempo | previsibilidade de medição e faturamento |
| controlar validades | barrar certificado e calibração vencidos na data do ensaio |
| guardar arquivos | acervo pronto para auditoria, pacote de auditoria |
| ferramenta, sistema de relatórios | plataforma de laudos END com rastreabilidade |
| aparelho | instrumento |
| revisão por outra pessoa | segregação de funções |
| laudo não muda | laudo emitido imutável, revisão controlada |
| exame de vista | exame de acuidade visual |
| validades | certificação ISO 9712 e calibração vigentes na data do ensaio |
| avanço da obra | avanço físico do contrato, previsto versus realizado |
| problema de documentação | não conformidade documental, risco documental |

## 3. Proibido em qualquer texto

- Declarar conformidade, certificação ou selo de norma: "total conformidade", "garanta conformidade", "conforme Portaria 62", "certificado ISO" falando da empresa ou do sistema (regra 8 do `AGENTS.md`). O "certificado ISO 9712" do inspetor pode ser citado.
- Prometer resultado que depende do cliente ou que não se prova: "zero erro", "zero passivo documental", "segurança jurídica", "auditoria aprovada", "faturamento sem atraso".
- Apresentar a verificação por QR Code como assinatura digital. Não é ICP-Brasil, e o texto diz isso quando fala de autenticidade.
- Palavras genéricas que servem para qualquer software e tiram o foco de END: "inteligência gerencial", "dados de campo", "transformação digital".
- Começar dizendo o que não somos ("não é apenas um gerador de PDF").
- Anunciar recurso que não está no ar. Recurso em construção leva a marca "Em desenvolvimento" até ser entregue.
- A sigla inglesa de ensaios não destrutivos: sempre "END".

## 4. SEO

- O título da página inicial leva "Software de Laudos de Ensaios Não Destrutivos (END)" e o H1 mantém "laudos END". Pesquisa nas sugestões do Google em 10/12/2026: "ensaios não destrutivos" é o termo forte; "laudo de END", "sistema de laudos" e "software para laudo", sozinhos, puxam medicina (endoscopia, ultrassonografia).
- Palavras de apoio: laudo digital, rastreabilidade, auditoria, laudo verificável, QR Code, NR-13, Portaria Inmetro 62/2026 (sem prometer conformidade).
- Palavra-chave principal: "software de laudos de ensaios não destrutivos (END)". Fortes de apoio: "software de inspeção END" (pedido do Marcos, 10/12/2026), "ensaios não destrutivos", "inspeção de solda" (por ultrassom, líquido penetrante e partículas magnéticas), "empresas de inspeção industrial", "inspeção NR-13" (vasos de pressão, caldeiras e tubulações), "laudo com QR Code" e "auditoria". A lista completa fica em `keywords`, nos dados estruturados da página inicial (10/12/2026).
- Não usar como promessa "medição de espessura por ultrassom" nem "laudo de vaso de pressão": as telas dessas inspeções existem no código (`MEPage.tsx`, `NR13Page.tsx`), mas não estão ligadas ao sistema.
- Imagens no Google (10/12/2026): a foto do topo é a imagem preferida da página (`primaryImageOfPage`); o logo da organização é o emblema redondo (`favicon.png`), que aparece bem no fundo branco; o banner com texto fica só para a prévia de WhatsApp e LinkedIn (`og:image`). Ao trocar uma delas, rever as três juntas.
- Idiomas (10/12/2026): a página de vendas tem versões em inglês (`/en/`) e espanhol (`/es/`), geradas de `landing/index.html` por `npm run gerar:paginas-idiomas` (em `frontend/`). Ao mudar um texto em português, atualizar a tradução no script e rodar de novo; o script para e avisa qual texto mudou. No inglês, "ensaios não destrutivos" vai por extenso, sem sigla. Preços seguem em reais, e o app, a contratação e os PDFs seguem em português.
- Não usar a etiqueta `meta keywords`: o Google ignora e outros buscadores tratam como sinal fraco.
- As perguntas frequentes visíveis e as dos dados estruturados (FAQPage) têm o mesmo texto. Ao mudar uma, mudar a outra.
- Mudou a página, atualizar `lastmod` no `sitemap.xml` e, se for o caso, o `llms.txt`.

## 5. Frases de apoio aprovadas

- Laudos END digitais, rastreáveis e prontos para auditoria. (título da página desde 10/12/2026)
- Um novo padrão de trabalho para a sua empresa: emissão, armazenamento e rastreabilidade dos laudos em um só lugar.
- Em contratos de inspeção, a documentação também faz parte da entrega.
- Tudo começa com o inspetor, em campo: ele registra o ensaio no próprio local, sem papel e com ou sem internet.
- Governança e rastreabilidade técnica para empresas de inspeção END.
- Laudos END rastreáveis do campo à emissão, para quem responde pelo contrato.
- Cada laudo já nasce pronto para ser auditado.
- Sua empresa comprova o que fez quando o cliente ou o auditor perguntar.
- Eleve o padrão documental da sua operação de END.
- Axos Relatórios: rastreabilidade, histórico auditável e acervo pronto para auditoria em laudos de END.
