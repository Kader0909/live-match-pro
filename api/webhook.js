import Stripe from 'stripe';
import admin from 'firebase-admin';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2024-06-20',
});

function initFirebaseAdmin() {
  if (admin.apps.length) return admin.firestore();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON');
  const serviceAccount = JSON.parse(raw);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
  return admin.firestore();
}

export const config = {
  api: {
    bodyParser: false,
  },
};

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !webhookSecret) {
    return res.status(400).json({ error: 'Missing Stripe webhook signature or secret' });
  }

  let event;
  try {
    const rawBody = await readRawBody(req);
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    const db = initFirebaseAdmin();

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      const uid = session.metadata?.uid;
      if (uid) {
        const expiresAt = Date.now() + 30 * 86400000;
        await db.collection('users').doc(uid).set(
          {
            plan: '1_MOIS',
            planName: '1 MOIS',
            planStatus: 'active',
            planExpiresAt: expiresAt,
            stripeCustomerId: session.customer || null,
            stripeSubscriptionId: session.subscription || null,
            updatedAt: Date.now(),
          },
          { merge: true }
        );
      }
    }

    if (event.type === 'invoice.paid') {
      const invoice = event.data.object;
      const subId = invoice.subscription;
      if (subId) {
        const snap = await db
          .collection('users')
          .where('stripeSubscriptionId', '==', subId)
          .limit(1)
          .get();
        if (!snap.empty) {
          const periodEndMs = invoice.lines?.data?.[0]?.period?.end
            ? invoice.lines.data[0].period.end * 1000
            : Date.now() + 30 * 86400000;
          await snap.docs[0].ref.set(
            {
              plan: '1_MOIS',
              planName: '1 MOIS',
              planStatus: 'active',
              planExpiresAt: periodEndMs,
              updatedAt: Date.now(),
            },
            { merge: true }
          );
        }
      }
    }

    if (event.type === 'invoice.payment_failed' || event.type === 'customer.subscription.deleted') {
      const obj = event.data.object;
      const subId = event.type === 'invoice.payment_failed' ? obj.subscription : obj.id;
      if (subId) {
        const snap = await db
          .collection('users')
          .where('stripeSubscriptionId', '==', subId)
          .limit(1)
          .get();
        if (!snap.empty) {
          await snap.docs[0].ref.set(
            {
              planStatus: event.type === 'customer.subscription.deleted' ? 'canceled' : 'past_due',
              updatedAt: Date.now(),
            },
            { merge: true }
          );
        }
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('Webhook handler error:', err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
}
