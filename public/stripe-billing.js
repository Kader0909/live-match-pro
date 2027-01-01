export async function launchTradePulseMonthlyCheckout(user) {
  const response = await fetch('/api/create-subscription-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      uid: user?.uid || '',
      email: user?.email || '',
    }),
  });

  const data = await response.json();
  if (!response.ok || !data?.url) {
    throw new Error(data?.error || 'تعذر إنشاء جلسة الاشتراك في Stripe');
  }

  window.location.href = data.url;
}

export function consumeStripeReturnParams() {
  const params = new URLSearchParams(window.location.search);
  const status = params.get('stripe');
  if (!status) return null;

  params.delete('stripe');
  params.delete('session_id');
  const nextQuery = params.toString();
  const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
  window.history.replaceState({}, document.title, cleanUrl);

  return status;
}

export function isUserSubscriptionActive(userDoc) {
  if (!userDoc) return false;
  if (userDoc.plan !== '1_MOIS') return false;
  if (userDoc.planStatus !== 'active') return false;
  if (!userDoc.planExpiresAt) return false;
  return Date.now() < Number(userDoc.planExpiresAt);
}
