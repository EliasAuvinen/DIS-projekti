/**
 * Account overview (placeholder until subscription & billing, Fig 5, lands in milestone M4).
 * Shows what GET /api/me returned, which is useful in the video: home country, shard region,
 * catalogue country (demo switcher) and subscription, all read from PostgreSQL.
 */
import { COUNTRY_NAMES } from '../languages';
import { useSession } from '../state/session';

/** Renders the welcome text and the account summary. */
export function AccountPage() {
  const { me, profile } = useSession();
  if (!me || !profile) return null;
  const { account, subscription } = me;

  return (
    <section className="page">
      <h1>Account</h1>
      <p className="muted">Changing the plan and payment method arrives in milestone M4. Watching as {profile.name}.</p>
      <dl className="facts">
        <dt>Account</dt><dd>{account.fullName} · {account.email}</dd>
        <dt>Home country</dt><dd>{COUNTRY_NAMES[account.homeCountry]}</dd>
        <dt>Data stored on</dt><dd>PostgreSQL shard <code>pg-{account.region}</code></dd>
        <dt>Catalogue country</dt><dd>{COUNTRY_NAMES[me.catalogueCountry]}{me.catalogueCountry !== account.homeCountry ? ' (demo switcher)' : ''}</dd>
        <dt>Subscription</dt>
        <dd>
          {subscription
            ? `${subscription.planName} · ${subscription.status}${subscription.cancelAtPeriodEnd ? ' (ends at period end)' : ''} · next period ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}`
            : 'No subscription yet'}
        </dd>
        <dt>Profiles</dt><dd>{me.profiles.map((p) => p.name).join(', ')}</dd>
      </dl>
    </section>
  );
}
