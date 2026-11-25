// Links de e-mail (mailto:) só funcionam com um programa de e-mail instalado.
// Em vez de abrir direto, mostra uma janela com o e-mail, botão de copiar e botão de abrir.
(() => {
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
    .contato-janela button, .contato-janela a.contato-abrir { flex: 1 1 140px; min-height: 44px; padding: 10px 14px;
      border-radius: 5px; font: inherit; font-size: 15px; cursor: pointer; text-align: center; text-decoration: none;
      border: 1px solid var(--border, #263042); background: transparent; color: var(--text, #E8ECF2); }
    .contato-janela .contato-copiar { background: var(--accent, #2FB8D6); border-color: var(--accent, #2FB8D6);
      color: #0B0F14; font-weight: bold; }
    .contato-janela .contato-fechar { flex-basis: 100%; }
    .contato-janela .contato-aviso { min-height: 20px; margin: 8px 0 0; color: var(--accent-text, #2FB8D6); font-size: 14px; }
  `;
  document.head.appendChild(estilo);

  const janela = document.createElement('dialog');
  janela.className = 'contato-janela';
  janela.setAttribute('aria-labelledby', 'contato-titulo');
  janela.innerHTML = `
    <div>
      <h2 id="contato-titulo">Fale com a Axos Relatórios</h2>
      <p>Envie um e-mail para:</p>
      <span class="contato-email"></span>
      <p class="contato-assunto"></p>
      <div class="contato-acoes">
        <button type="button" class="contato-copiar">Copiar e-mail</button>
        <a class="contato-abrir" href="#">Abrir no programa de e-mail</a>
        <button type="button" class="contato-fechar">Fechar</button>
      </div>
      <p class="contato-aviso" role="status" aria-live="polite"></p>
    </div>`;
  document.body.appendChild(janela);

  const campoEmail = janela.querySelector('.contato-email');
  const campoAssunto = janela.querySelector('.contato-assunto');
  const linkAbrir = janela.querySelector('.contato-abrir');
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
    aviso.textContent = 'E-mail copiado. Cole no seu e-mail para escrever para nós.';
  });

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="mailto:"]');
    if (!link || janela.contains(link)) return;
    e.preventDefault();
    const endereco = new URL(link.href);
    const assunto = endereco.searchParams.get('subject');
    campoEmail.textContent = decodeURIComponent(endereco.pathname);
    campoAssunto.textContent = assunto ? `Assunto sugerido: ${assunto}` : '';
    campoAssunto.hidden = !assunto;
    linkAbrir.href = link.href;
    aviso.textContent = '';
    janela.showModal();
  });
})();
