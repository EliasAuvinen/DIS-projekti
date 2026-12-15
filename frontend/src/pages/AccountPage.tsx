import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiRequestError } from '../api/client';
import { errorMessage } from '../format';
import { useAsync } from '../hooks/useAsync';
import { COUNTRY_NAMES } from '../languages';
import { useSession } from '../state/session';

const euros = (cents: number) => '€' + (cents / 100).toFixed(2);
const date = (value: string) => new Date(value).toLocaleDateString('en-GB');
const cards = [
  { brand: 'Visa', last4: '4242' },
  { brand: 'Mastercard', last4: '5454' },
];

/** Account settings and billing history. */
export function AccountPage() {
  const { me, profile, refresh } = useSession();
  const { data, error, loading, reload } = useAsync(api.subscription, []);
  const [selectedPlan, setSelectedPlan] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [showCards, setShowCards] = useState(false);

  if (error) {
    return (
      <div className="page">
        <p role="alert">{errorMessage(error)}</p>
        <button className="button" onClick={reload}>Try again</button>
      </div>
    );
  }
  if (!me || !profile || !data) return <p className="page">Loading account…</p>;

  const { subscription: sub, plans, paymentMethod: card, invoices } = data;
  const active = sub !== null && (sub.status === 'active' || sub.status === 'past_due')
    && Date.parse(sub.currentPeriodEnd) > Date.now();
  const renewalOff = active && sub.cancelAtPeriodEnd;
  const planId = selectedPlan || sub?.planId || '';
  const disabled = loading || saving;
  const samePlan = active && sub.status === 'active' && sub.planId === planId;
  const cardAction = card ? 'Change' : 'Add card';

  let summary = 'No active subscription. Choose a plan to start watching.';
  if (active) {
    const status = sub.status === 'past_due' ? 'Payment overdue' : 'Active';
    const nextDate = renewalOff ? 'Access ends' : 'Next payment';
    summary = `${sub.planName} · ${status} · ${nextDate} ${date(sub.currentPeriodEnd)}`;
  }

  async function save(request: Promise<void>, success: string) {
    setSaving(true);
    setMessage('');
    try {
      await request;
      setMessage(success);
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 409) {
        setMessage('Your plan changed on another device. We reloaded your subscription.');
      } else {
        setMessage(errorMessage(e));
        return;
      }
    } finally {
      setSaving(false);
    }
    setSelectedPlan('');
    setShowCards(false);
    reload();
    void refresh();
  }

  function savePlan() {
    void save(api.changePlan(planId, sub?.version ?? 0), 'Plan saved. See billing history for the invoice.');
  }

  function toggleRenewal() {
    if (!active) return;
    if (renewalOff) {
      void save(api.cancelPlan(sub.version, false), 'Renewal is back on.');
    } else if (window.confirm(`Cancel your subscription? You can watch until ${date(sub.currentPeriodEnd)}.`)) {
      void save(api.cancelPlan(sub.version, true), 'Your subscription will end after this paid period.');
    }
  }

  return (
    <div className="page account">
      <h1>Account</h1>
      <div className="account-layout">
        <nav aria-label="Account settings">
          <a href="#profile">Profile</a>
          <a href="#subscription">Subscription</a>
          <a href="#payment">Payment method</a>
          <a href="#billing">Billing history</a>
          <Link to="/history">Viewing history</Link>
        </nav>
        <div>
          <section id="profile">
            <h2>{me.account.fullName}</h2>
            <p className="muted">{me.account.email} · {COUNTRY_NAMES[me.account.homeCountry]} · Watching as {profile.name}</p>
          </section>
          <section id="subscription">
            <h2>Subscription</h2>
            <p>{summary}</p>
            <div className="plans">
              {plans.map((plan) => (
                <button key={plan.id} className="plan" aria-pressed={planId === plan.id}
                  disabled={disabled} onClick={() => { setSelectedPlan(plan.id); setMessage(''); }}>
                  <strong>{plan.name}{active && sub.planId === plan.id ? ' (current)' : ''}</strong>
                  <span>{euros(plan.priceCents)} / month</span>
                  <span className="muted">{plan.quality} · {plan.maxStreams} stream{plan.maxStreams !== 1 && 's'}</span>
                </button>
              ))}
            </div>
            <div className="panel-actions start">
              <button className="button primary" disabled={disabled || !card || !planId || samePlan} onClick={savePlan}>
                Save changes
              </button>
              {active && <button className="button" disabled={disabled} onClick={toggleRenewal}>
                {renewalOff ? 'Keep subscription' : 'Cancel subscription'}
              </button>}
            </div>
            <p className="hint">Changing plans starts a new billing month. You won’t be charged.</p>
          </section>
          {message && <p className="notice" role="status">{message}</p>}
          <section id="payment">
            <h2>Payment method</h2>
            {card ? `${card.brand} •••• ${card.last4} ` : 'Add a test card to choose a plan. '}
            <button className="button small" onClick={() => setShowCards(!showCards)}>
              {showCards ? 'Close' : cardAction}
            </button>
            {showCards && (
              <div className="panel-actions start test-cards">
                {cards.map((test) => (
                  <button key={test.last4} className="button" disabled={disabled}
                    onClick={() => save(api.changeCard(test), 'Payment method updated.')}>
                    Test {test.brand} •••• {test.last4}
                  </button>
                ))}
              </div>
            )}
          </section>
          <section id="billing">
            <h2>Billing history</h2>
            {invoices.length === 0 ? <p>No invoices yet.</p> : (
              <table className="table">
                <thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>Status</th></tr></thead>
                <tbody>
                  {invoices.map((bill) => (
                    <tr key={bill.id}>
                      <td>{date(bill.issuedAt)}</td>
                      <td>{bill.plan}</td>
                      <td>{euros(bill.amountCents)}</td>
                      <td>{bill.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
