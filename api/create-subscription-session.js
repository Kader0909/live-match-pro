import Stripe from 'stripe';

const MONTH_PRICE_ID =
  process.env.STRIPE_PRICE_MONTH_50EUR || 'price_1UtEQ9JfiOgl67mbuu8G6fDl';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!process.env.STRIPE_SECRET_KEY) {
    return res.status(500).json({ error: 'STRIPE_SECRET_KEY missing on Vercel env' });
  }

  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2024-06-20',
    });

    const { uid, email, priceId } = req.body || {};
    if (!uid || !email) {
      return res.status(400).json({ error: 'Missing uid or email' });
    }

    const selectedPriceId = priceId || MONTH_PRICE_ID;
    if (selectedPriceId !== MONTH_PRICE_ID) {
      return res.status(400).json({ error: 'Unsupported subscription plan' });
    }

    const origin =
      req.headers.origin ||
      (req.headers.host ? `https://${req.headers.host}` : 'https://live-match-pro.vercel.app');

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      customer_email: String(email).toLowerCase(),
      line_items: [
        {
          price: selectedPriceId,
          quantity: 1,
        },
      ],
      metadata: {
        uid: String(uid),
        email: String(email).toLowerCase(),
        plan: '1_MOIS',
        product_id: 'prod_Vv4ZUBjq2S4Tt6',
      },
      subscription_data: {
        metadata: {
          uid: String(uid),
          email: String(email).toLowerCase(),
          plan: '1_MOIS',
        },
      },
      success_url: `${origin}/?stripe=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?stripe=cancel`,
    });

    return res.status(200).json({ id: session.id, url: session.url });
  } catch (err) {
    console.error('create-subscription-session error:', err);
    return res.status(500).json({ error: err.message || 'Stripe session failed' });
  }
}
