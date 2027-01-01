import Stripe from 'stripe';
import admin from 'firebase-admin';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

function getFirestoreAdmin() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) return null;

    const serviceAccount = JSON.parse(raw);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
  }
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

async function resolveUidFromEvent(event) {
  const obj = event.data.object;

  let uid =
    obj.client_reference_id ||
    obj.metadata?.uid ||
    obj.subscription_details?.metadata?.uid ||
    null;

  if (!uid && obj.subscription && typeof obj.subscription === 'string') {
    const sub = await stripe.subscriptions.retrieve(obj.subscription);
    uid = sub.metadata?.uid || null;
  }

  if (!uid && obj.customer && typeof obj.customer === 'string') {
    const db = getFirestoreAdmin();
    if (db) {
      const snap = await db
        .collection('users')
        .where('stripeCustomerId', '==', obj.customer)
        .limit(1)
        .get();
      if (!snap.empty) {
        uid = snap.docs[0].id;
      }
    }
  }

  return uid;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).send('Method not allowed');
  }

  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    return res.status(500).send('Missing STRIPE_WEBHOOK_SECRET');
  }

  let event;
  try {
    const rawBody = await readRawBody(req);
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    console.error('Webhook signature error:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    const db = getFirestoreAdmin();
    if (!db) {
      console.warn('FIREBASE_SERVICE_ACCOUNT_JSON not configured');
      return res.status(200).json({ received: true, dbUpdated: false });
    }

    const obj = event.data.object;
    const uid = await resolveUidFromEvent(event);

    if (event.type === 'checkout.session.completed') {
      if (uid) {
        const subId =
          typeof obj.subscription === 'string' ? obj.subscription : null;
        let expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

        if (subId) {
          const sub = await stripe.subscriptions.retrieve(subId);
          if (sub.current_period_end) {
            expiresAt = sub.current_period_end * 1000;
          }
        }

        await db.collection('users').doc(uid).set(
          {
            plan: '1_MOIS',
            planStatus: 'active',
            planExpiresAt: expiresAt,
            stripeCustomerId: obj.customer || null,
            stripeSubscriptionId: subId,
            lastStripeEventId: event.id,
            updatedAt: Date.now(),
          },
          { merge: true }
        );
      }
    }

    if (event.type === 'invoice.paid') {
      if (uid) {
        const subId =
          typeof obj.subscription === 'string' ? obj.subscription : null;
        let expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;

        const linePeriodEnd = obj.lines?.data?.[0]?.period?.end;
        if (linePeriodEnd) {
          expiresAt = linePeriodEnd * 1000;
        } else if (subId) {
          const sub = await stripe.subscriptions.retrieve(subId);
          if (sub.current_period_end) {
            expiresAt = sub.current_period_end * 1000;
          }
        }

        await db.collection('users').doc(uid).set(
          {
            plan: '1_MOIS',
            planStatus: 'active',
            planExpiresAt: expiresAt,
            stripeCustomerId: obj.customer || null,
            stripeSubscriptionId: subId,
            lastInvoicePaidAt: Date.now(),
            lastStripeEventId: event.id,
            updatedAt: Date.now(),
          },
          { merge: true }
        );
      }
    }

    if (event.type === 'invoice.payment_failed') {
      if (uid) {
        await db.collection('users').doc(uid).set(
          {
            planStatus: 'past_due',
            lastStripeEventId: event.id,
            updatedAt: Date.now(),
          },
          { merge: true }
        );
      }
    }

    if (event.type === 'customer.subscription.deleted') {
      if (uid) {
        await db.collection('users').doc(uid).set(
          {
            planStatus: 'canceled',
            stripeSubscriptionId: null,
            lastStripeEventId: event.id,
            updatedAt: Date.now(),
          },
          { merge: true }
        );
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('Webhook processing error:', err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
}
