# E-mail do AXOS: caixa da Hostinger no Supabase e modelos em português

O AXOS envia três e-mails pelo Supabase:

| Quando | Modelo no Supabase | Link leva para |
|---|---|---|
| Cliente pagou na Stripe e precisa criar a senha | **Invite user** | `/redefinir-senha` |
| "Esqueci minha senha" na tela de entrar | **Reset password** | `/redefinir-senha` |
| Pessoa da equipe criou conta pelo convite | **Confirm signup** | `/app` |

Sem e-mail próprio, o Supabase só entrega para quem é da equipe do projeto, e com limite baixo. Por isso o cliente que paga não recebe o e-mail de criar a senha.

## Parte 1: caixa na Hostinger

1. No painel da Hostinger, abra **E-mails** e confira se a caixa `suporte@axosrelatorios.com` existe. Se não existir, crie a caixa.
2. Ainda em **E-mails**, abra a parte de DNS ou de autenticação do domínio e confira se **SPF**, **DKIM** e **DMARC** aparecem como ativos. Sem eles, os e-mails tendem a cair no spam.
3. Envie um e-mail de teste da caixa (pelo Webmail) para um Gmail seu e veja se chega na caixa de entrada.

## Parte 2: ligar a caixa no Supabase

No Supabase, projeto **END-AXOS-RELATORIOS**: **Authentication → Emails → SMTP Settings** → ligar **Enable Custom SMTP**.

| Campo | Valor |
|---|---|
| Sender email | `suporte@axosrelatorios.com` |
| Sender name | `Axos Relatórios` |
| Host | `smtp.hostinger.com` |
| Port number | `465` |
| Username | `suporte@axosrelatorios.com` |
| Password | a senha da caixa (você digita; não envie a ninguém) |

Salvar. Depois, em **Authentication → Rate Limits**, conferir o limite de e-mails por hora (30 é suficiente no começo).

Também conferir em **Authentication → URL Configuration → Redirect URLs** se estão lá:
- `https://axosrelatorios.com/app`
- `https://axosrelatorios.com/redefinir-senha`

## Parte 3: modelos em português

Em **Authentication → Emails → Templates**, abra cada modelo, troque o **Subject** e cole o **Body** (aba de código). Não mude o trecho `{{ .ConfirmationURL }}`: é o link.

### Invite user

**Subject:** `Crie sua senha do Axos Relatórios`

```html
<div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
  <h2 style="color: #0f172a;">Bem-vindo ao Axos Relatórios</h2>
  <p>Sua contratação foi confirmada. Para começar, crie a senha da sua conta:</p>
  <p style="margin: 28px 0;">
    <a href="{{ .ConfirmationURL }}" style="background: #0f172a; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold;">Criar minha senha</a>
  </p>
  <p>Depois, entre pelo botão <strong>Entrar</strong> em axosrelatorios.com com este e-mail e a senha criada.</p>
  <p style="font-size: 13px; color: #6b7280;">Se o botão não abrir, copie e cole este endereço no navegador:<br>{{ .ConfirmationURL }}</p>
  <p style="font-size: 13px; color: #6b7280;">Se você não contratou o Axos Relatórios, ignore este e-mail.</p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;">
  <p style="font-size: 12px; color: #9ca3af;">Axos Relatórios · suporte@axosrelatorios.com</p>
</div>
```

### Reset password

**Subject:** `Redefinir sua senha do Axos Relatórios`

```html
<div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
  <h2 style="color: #0f172a;">Redefinir senha</h2>
  <p>Recebemos um pedido para redefinir a senha da sua conta no Axos Relatórios.</p>
  <p style="margin: 28px 0;">
    <a href="{{ .ConfirmationURL }}" style="background: #0f172a; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold;">Criar nova senha</a>
  </p>
  <p style="font-size: 13px; color: #6b7280;">Se o botão não abrir, copie e cole este endereço no navegador:<br>{{ .ConfirmationURL }}</p>
  <p style="font-size: 13px; color: #6b7280;">Se você não pediu, ignore este e-mail. Sua senha continua a mesma.</p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;">
  <p style="font-size: 12px; color: #9ca3af;">Axos Relatórios · suporte@axosrelatorios.com</p>
</div>
```

### Confirm signup

**Subject:** `Confirme seu e-mail no Axos Relatórios`

```html
<div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
  <h2 style="color: #0f172a;">Confirme seu e-mail</h2>
  <p>Você foi convidado para a equipe de uma empresa no Axos Relatórios. Confirme seu e-mail para ativar a conta:</p>
  <p style="margin: 28px 0;">
    <a href="{{ .ConfirmationURL }}" style="background: #0f172a; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: bold;">Confirmar e-mail</a>
  </p>
  <p style="font-size: 13px; color: #6b7280;">Se o botão não abrir, copie e cole este endereço no navegador:<br>{{ .ConfirmationURL }}</p>
  <p style="font-size: 13px; color: #6b7280;">Se você não criou esta conta, ignore este e-mail.</p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;">
  <p style="font-size: 12px; color: #9ca3af;">Axos Relatórios · suporte@axosrelatorios.com</p>
</div>
```

## Parte 4: teste

1. Na tela de entrar do site no ar, use "Esqueci minha senha" com o e-mail do dono (`axosrelatorios@gmail.com`).
2. Conferir: o e-mail chega na caixa de entrada (não no spam), vem de "Axos Relatórios", está em português e o botão abre `/redefinir-senha`.
3. Testar no computador e no celular.
4. O e-mail de criar a senha (Invite user) só será testado na contratação completa, no modo de teste da Stripe, sem pagamento real.
