// Integrasi pembayaran Midtrans Snap (QRIS, VA bank, e-wallet, kartu).
// Aktif jika MIDTRANS_SERVER_KEY diisi. MIDTRANS_IS_PRODUCTION=1 untuk transaksi asli.
import crypto from 'node:crypto';

const serverKey = () => String(process.env.MIDTRANS_SERVER_KEY || '').trim();
const isProduction = () => process.env.MIDTRANS_IS_PRODUCTION === '1';

export function midtransEnabled() {
  return Boolean(serverKey());
}

function snapBase() {
  return isProduction() ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com';
}

/**
 * Buat transaksi Snap. Mengembalikan { token, redirect_url }.
 */
export async function createSnapTransaction({ orderId, grossAmount, itemName, customer, finishUrl }) {
  const auth = Buffer.from(`${serverKey()}:`).toString('base64');
  const body = {
    transaction_details: { order_id: orderId, gross_amount: grossAmount },
    item_details: [{ id: orderId, price: grossAmount, quantity: 1, name: String(itemName).slice(0, 50) }],
    customer_details: { first_name: String(customer.name || '').slice(0, 50), email: customer.email },
    credit_card: { secure: true },
    ...(finishUrl ? { callbacks: { finish: finishUrl } } : {}),
  };
  const res = await fetch(`${snapBase()}/snap/v1/transactions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Basic ${auth}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.redirect_url) {
    const msg = Array.isArray(data?.error_messages) ? data.error_messages.join('; ') : `HTTP ${res.status}`;
    throw new Error(`Midtrans menolak transaksi: ${msg}`);
  }
  return { token: data.token, redirect_url: data.redirect_url };
}

/**
 * Verifikasi signature notifikasi HTTP Midtrans:
 * SHA512(order_id + status_code + gross_amount + ServerKey)
 */
export function verifyMidtransSignature(n) {
  if (!n || !midtransEnabled()) return false;
  const expected = crypto
    .createHash('sha512')
    .update(`${n.order_id}${n.status_code}${n.gross_amount}${serverKey()}`)
    .digest('hex');
  const got = String(n.signature_key || '');
  if (got.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

/** Map status transaksi Midtrans -> status invoice kita */
export function mapMidtransStatus(n) {
  const ts = n.transaction_status;
  if (ts === 'settlement' || (ts === 'capture' && n.fraud_status !== 'challenge')) return 'paid';
  if (ts === 'pending' || (ts === 'capture' && n.fraud_status === 'challenge')) return 'pending';
  if (ts === 'expire') return 'expired';
  if (ts === 'cancel' || ts === 'deny') return 'failed';
  if (ts === 'refund' || ts === 'partial_refund') return 'refunded';
  return 'pending';
}
