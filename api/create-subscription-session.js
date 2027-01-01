import Stripe from 'stripe';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const ALLOWED_ORIGINS = new Set([
  'https://live-match-pro.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
]);

export default async function handler(req, res) {
  const requestOrigin = req.headers.origin;
  if (requestOrigin && ALLOWED_ORIGINS.has(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { uid, email } = req.body || {};
    const priceId =
      process.env.STRIPE_PRICE_MONTH_50EUR || 'price_1UtEQ9JfiOgl67mbuu8G6fDl';

    if (!process.env.STRIPE_SECRET_KEY) {
      return res.status(500).json({ error: 'Missing STRIPE_SECRET_KEY' });
    }

    const origin =
      requestOrigin && ALLOWED_ORIGINS.has(requestOrigin)
        ? requestOrigin
        : 'https://live-match-pro.vercel.app';

    const sessionParams = {
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [{ price: priceId, quantity: 1 }],
      metadata: {
        uid: uid || '',
        plan: '1_MOIS',
        productId: 'prod_Vv4ZUBjq2S4Tt6',
      },
      subscription_data: {
        metadata: {
          uid: uid || '',
          plan: '1_MOIS',
          productId: 'prod_Vv4ZUBjq2S4Tt6',
        },
      },
      success_url: `${origin}/?stripe=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?stripe=cancel`,
    };

    if (email) {
      sessionParams.customer_email = email;
    }

    if (uid) {
      sessionParams.client_reference_id = uid;
    }

    const session = await stripe.checkout.sessions.create(sessionParams);

    return res.status(200).json({
      url: session.url,
      sessionId: session.id,
    });
  } catch (err) {
    console.error('create-subscription-session error:', err);
    return res.status(500).json({ error: err.message || 'Stripe session failed' });
  }
}
