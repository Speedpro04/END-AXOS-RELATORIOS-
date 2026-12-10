// Links de e-mail (mailto:) só funcionam com um programa de e-mail instalado.
// Em vez de abrir direto, mostra uma janela com o e-mail, botão do Gmail, botão de copiar e o link mailto.
(() => {
  // Textos no idioma da página (português, inglês ou espanhol)
  const TEXTOS = {
    pt: { titulo: 'Fale com a Axos Relatórios', envie: 'Envie um e-mail para:', gmail: 'Escrever pelo Gmail', copiar: 'Copiar e-mail', fechar: 'Fechar', outro: 'Usar o programa de e-mail do computador (Outlook e outros)', copiado: 'E-mail copiado. Cole no seu e-mail para escrever para nós.', assunto: 'Assunto sugerido:' },
    en: { titulo: 'Contact Axos Relatórios', envie: 'Send an email to:', gmail: 'Write with Gmail', copiar: 'Copy email', fechar: 'Close', outro: 'Use the email program on your computer (Outlook and others)', copiado: 'Email copied. Paste it into your email to write to us.', assunto: 'Suggested subject:' },
    es: { titulo: 'Hable con Axos Relatórios', envie: 'Envíe un correo a:', gmail: 'Escribir con Gmail', copiar: 'Copiar correo', fechar: 'Cerrar', outro: 'Usar el programa de correo de la computadora (Outlook y otros)', copiado: 'Correo copiado. Péguelo en su correo para escribirnos.', assunto: 'Asunto sugerido:' },
  };
  const t = TEXTOS[document.documentElement.lang.slice(0, 2)] || TEXTOS.pt;

  const estilo = document.createElement('style');
  estilo.textContent = `
    .contato-janela { border: 1px solid var(--border, #263042); border-radius: 8px; padding: 0;
      background: var(--surface, #121821); color: var(--text, #E8ECF2); width: min(420px, calc(100vw - 32px));
      font-family: Arial, Helvetica, sans-serif; }
    .contato-janela::backdrop { background: rgba(0, 0, 0, .6); }
    .contato-janela > div { padding: 24px; }
    .contato-janela h2 { margin: 0 0 8px; font-size: 20px; }
    .contato-janela p { margin: 0 0 12px; color: var(--text-muted, #9AA6B8); font-size: 15px; line-height: 1.5; }
    .contato-janela .contato-email { display: block; margin: 0 0 6px; padding: 12px; border-radius: 5px;
      background: var(--surface-muted, #1A2230); color: var(--text, #E8ECF2); font-size: 17px; font-weight: bold;
      word-break: break-all; user-select: all; }
    .contato-janela .contato-assunto { font-size: 13px; }
    .contato-janela .contato-acoes { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .contato-janela button, .contato-janela a.contato-gmail { flex: 1 1 140px; min-height: 44px; padding: 10px 14px;
      border-radius: 5px; font: inherit; font-size: 15px; cursor: pointer; text-align: center; text-decoration: none;
      border: 1px solid var(--border, #263042); background: transparent; color: var(--text, #E8ECF2); }
    .contato-janela a.contato-gmail { background: var(--accent, #2FB8D6); border-color: var(--accent, #2FB8D6);
      color: #0B0F14; font-weight: bold; }
    .contato-janela .contato-fechar { flex-basis: 100%; }
    .contato-janela .contato-outro { display: inline-block; margin-top: 12px; font-size: 13px; color: var(--text-muted, #9AA6B8); }
    .contato-janela .contato-aviso { min-height: 20px; margin: 8px 0 0; color: var(--accent-text, #2FB8D6); font-size: 14px; }
  `;
  document.head.appendChild(estilo);

  const janela = document.createElement('dialog');
  janela.className = 'contato-janela';
  janela.setAttribute('aria-labelledby', 'contato-titulo');
  janela.innerHTML = `
    <div>
      <h2 id="contato-titulo">${t.titulo}</h2>
      <p>${t.envie}</p>
      <span class="contato-email"></span>
      <p class="contato-assunto"></p>
      <div class="contato-acoes">
        <a class="contato-gmail" href="#" target="_blank" rel="noopener">${t.gmail}</a>
        <button type="button" class="contato-copiar">${t.copiar}</button>
        <button type="button" class="contato-fechar">${t.fechar}</button>
      </div>
      <p class="contato-aviso" role="status" aria-live="polite"></p>
      <a class="contato-outro" href="#">${t.outro}</a>
    </div>`;
  document.body.appendChild(janela);

  const campoEmail = janela.querySelector('.contato-email');
  const campoAssunto = janela.querySelector('.contato-assunto');
  const linkGmail = janela.querySelector('.contato-gmail');
  const linkOutro = janela.querySelector('.contato-outro');
  const aviso = janela.querySelector('.contato-aviso');

  janela.querySelector('.contato-fechar').addEventListener('click', () => janela.close());
  janela.addEventListener('click', (e) => { if (e.target === janela) janela.close(); });

  janela.querySelector('.contato-copiar').addEventListener('click', async () => {
    const email = campoEmail.textContent;
    try {
      await navigator.clipboard.writeText(email);
    } catch {
      getSelection().selectAllChildren(campoEmail);
      document.execCommand('copy');
    }
    aviso.textContent = t.copiado;
  });

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="mailto:"]');
    if (!link || janela.contains(link)) return;
    e.preventDefault();
    const endereco = new URL(link.href);
    const assunto = endereco.searchParams.get('subject');
    campoEmail.textContent = decodeURIComponent(endereco.pathname);
    campoAssunto.textContent = assunto ? `${t.assunto} ${assunto}` : '';
    campoAssunto.hidden = !assunto;
    const gmail = new URLSearchParams({ view: 'cm', fs: '1', to: campoEmail.textContent });
    if (assunto) gmail.set('su', assunto);
    linkGmail.href = `https://mail.google.com/mail/?${gmail}`;
    linkOutro.href = link.href;
    aviso.textContent = '';
    janela.showModal();
  });
})();
