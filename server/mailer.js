import nodemailer from 'nodemailer';

let cachedEtherealTransport = null;

export function getEmailConfigStatus() {
  if (process.env.RESEND_API_KEY) {
    return { configured: true, provider: 'resend' };
  }
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    return { configured: true, provider: 'smtp' };
  }
  return { configured: false, provider: 'ethereal' };
}

function buildOtpHtml({ code, purpose, name, expiresMinutes }) {
  const spacedCode = `${code.slice(0, 3)} ${code.slice(3)}`;
  const isReset = purpose === 'reset_password';
  const isLogin = purpose === 'login';
  const heading = isReset
    ? 'Reset kata sandi CobaKlip'
    : isLogin
      ? 'Kode masuk akun CobaKlip'
      : 'Verifikasi email kamu di CobaKlip';
  const intro = isReset
    ? `Halo${name ? ` ${name}` : ''}, kami menerima permintaan untuk mengatur ulang kata sandi akun CobaKlip kamu. Masukkan kode verifikasi berikut:`
    : isLogin
      ? `Halo${name ? ` ${name}` : ''}, masukkan 6 digit kode verifikasi berikut untuk masuk ke akun CobaKlip kamu:`
      : `Halo${name ? ` ${name}` : ''}, terima kasih sudah mendaftar di CobaKlip. Masukkan 6 digit kode verifikasi berikut untuk mengaktifkan akunmu:`;

  return `<!doctype html>
<html lang="id">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#09090b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;color:#f4f4f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:36px 16px;background:#09090b;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:460px;background:#0d0d10;border:1px solid #27272a;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;border-bottom:1px solid #27272a;">
              <span style="font-size:15px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">CobaKlip</span>
              <span style="margin-left:8px;font-size:11px;color:#71717a;">Studio</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 10px;font-size:18px;font-weight:600;color:#ffffff;">${heading}</h1>
              <p style="margin:0 0 22px;font-size:13px;line-height:1.6;color:#a1a1aa;">${intro}</p>
              <div style="background:#09090b;border:1px solid #3f3f46;border-radius:10px;padding:18px;text-align:center;">
                <span style="font-family:'JetBrains Mono',Consolas,monospace;font-size:30px;font-weight:700;letter-spacing:0.22em;color:#ffffff;">${spacedCode}</span>
              </div>
              <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#71717a;">
                Kode ini berlaku selama <strong style="color:#d4d4d8;">${expiresMinutes} menit</strong> dan hanya dapat digunakan satu kali.
              </p>
              <p style="margin:10px 0 0;font-size:12px;line-height:1.5;color:#52525b;">
                Jika kamu tidak merasa melakukan permintaan ini, abaikan saja email ini.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;border-top:1px solid #27272a;font-size:11px;color:#52525b;">
              © ${new Date().getFullYear()} CobaKlip — Video Clipper Studio
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function getSmtpTransport() {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const host = process.env.SMTP_HOST || (user?.endsWith('@gmail.com') ? 'smtp.gmail.com' : '');
  const port = Number(process.env.SMTP_PORT || (host === 'smtp.gmail.com' ? 465 : 587));
  const secure = process.env.SMTP_SECURE !== undefined ? process.env.SMTP_SECURE === 'true' : port === 465;

  if (!host) {
    throw new Error('SMTP_HOST belum diisi di file .env (atau gunakan email @gmail.com dengan App Password).');
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
}

async function getEtherealTransport() {
  if (cachedEtherealTransport) return cachedEtherealTransport;
  const testAccount = await nodemailer.createTestAccount();
  cachedEtherealTransport = nodemailer.createTransport({
    host: testAccount.smtp.host,
    port: testAccount.smtp.port,
    secure: testAccount.smtp.secure,
    auth: {
      user: testAccount.user,
      pass: testAccount.pass,
    },
  });
  return cachedEtherealTransport;
}

export async function sendOtpEmail({ to, code, purpose = 'register', name = '', expiresMinutes = 10 }) {
  const isReset = purpose === 'reset_password';
  const isLogin = purpose === 'login';
  const subject = isReset
    ? `${code} — Kode Reset Kata Sandi CobaKlip`
    : isLogin
      ? `${code} — Kode Masuk CobaKlip`
      : `${code} — Kode Verifikasi Pendaftaran CobaKlip`;
  const text = isReset
    ? `Kode reset kata sandi CobaKlip kamu adalah: ${code} (berlaku ${expiresMinutes} menit).`
    : isLogin
      ? `Kode masuk akun CobaKlip kamu adalah: ${code} (berlaku ${expiresMinutes} menit).`
      : `Kode verifikasi pendaftaran CobaKlip kamu adalah: ${code} (berlaku ${expiresMinutes} menit).`;
  const html = buildOtpHtml({ code, purpose, name, expiresMinutes });
  const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || 'CobaKlip <no-reply@cobaklip.id>';

  // Mode 1: Resend API (HTTP — paling stabil di cloud & localhost)
  if (process.env.RESEND_API_KEY) {
    const resendFrom = process.env.RESEND_FROM || process.env.SMTP_FROM || 'CobaKlip <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFrom,
        to: [to],
        subject,
        html,
        text,
      }),
    });
    if (!res.ok) {
      let msg = `Resend error (${res.status})`;
      try {
        const errJson = await res.json();
        msg = errJson?.message || msg;
      } catch {
        // ignore
      }
      if (msg.includes('only send testing emails to your own email address')) {
        throw new Error(
          'Mode gratis Resend (onboarding@resend.dev) hanya bisa mengirim ke alamat email akun Resend kamu. Verifikasi domain di resend.com/domains untuk kirim ke semua email.'
        );
      }
      throw new Error(msg);
    }
    return { deliveryMode: 'resend', previewUrl: null };
  }

  // Mode 2: Real SMTP (Gmail App Password / Brevo / Mailgun / SMTP kantor)
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const transport = await getSmtpTransport();
    await transport.sendMail({
      from: fromAddress,
      to,
      subject,
      text,
      html,
    });
    return { deliveryMode: 'smtp', previewUrl: null };
  }

  // Mode 3: Ethereal test inbox — HANYA untuk development.
  // Di production link preview akan membocorkan kode OTP ke siapa pun yang meminta,
  // sehingga orang bisa masuk ke akun milik email lain. Wajib pakai Resend / SMTP.
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_ETHEREAL_OTP !== '1') {
    throw new Error('Pengiriman email belum dikonfigurasi di server (isi RESEND_API_KEY atau SMTP_USER/SMTP_PASS)');
  }
  const ethereal = await getEtherealTransport();
  const info = await ethereal.sendMail({
    from: 'CobaKlip <no-reply@cobaklip.id>',
    to,
    subject,
    text,
    html,
  });
  const previewUrl = nodemailer.getTestMessageUrl(info) || null;
  console.log(`[CobaKlip Mailer] OTP dikirim via Ethereal ke ${to} | Preview: ${previewUrl}`);
  return { deliveryMode: 'ethereal', previewUrl };
}
