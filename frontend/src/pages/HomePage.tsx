/**
 * Home page placeholder until browse/search (Fig 3) lands in milestone M3.
 * Shows what GET /api/me returned, which is useful in the video: home country, shard region,
 * catalogue country (demo switcher) and subscription, all read from PostgreSQL.
 */
import { COUNTRY_NAMES } from '../languages';
import { useSession } from '../state/session';

/** Renders the welcome text and the account summary. */
export function HomePage() {
  const { me, profile } = useSession();
  if (!me || !profile) return null;
  const { account, subscription } = me;

  return (
    <section className="page">
      <h1>Hi {profile.name}</h1>
      <p className="muted">Browse and search arrive in milestone M3. Until then, this is what the API knows about you.</p>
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

/** Placeholder for sections that come in later milestones. */
export function ComingSoon({ title, milestone }: { title: string; milestone: string }) {
  return (
    <section className="page">
      <h1>{title}</h1>
      <p className="muted">Coming in milestone {milestone}.</p>
    </section>
  );
}
