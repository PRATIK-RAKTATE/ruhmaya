import { GoogleAccountLink } from './GoogleAccountLink.js';
import { useEffect, useId, useState } from 'react';
import { api, ApiError } from './api.js';
import { Link, localURL, useNavigation } from './navigation.js';
import type { Service } from './public-pages.js';
import { paths } from './routes.js';
import type { PageProps } from './routes.js';
import { useSessions } from './session.js';
import { Action, ActionLink, Field, Notice, Page, Panel, RequestError, formatStatus, issue, useFormAction, useResource } from './ui.js';
import './payment-settings.css';

export const clientIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function SignInPage({ search }: PageProps) {
  const navigation = useNavigation();
  const { staff, signIn } = useSessions();
  const action = useFormAction();
  const requested = search.get('returnTo');
  const expired = staff.status === 'expired' || search.get('reason') === 'expired';

  useEffect(() => {
    if (staff.status !== 'ready') return;
    const destination = requested && localURL(requested);
    const target = destination && navigation.staffDestination(destination.pathname, staff.account.role) ? requested : paths.staff;
    navigation.navigate(target || paths.staff, true);
  }, [staff, requested, navigation]);

  const checking = staff.status === 'loading' || staff.status === 'ready';
  return <div className="rm-staff-signin">
    <Page title="Staff sign-in" intro={checking ? undefined : 'Use your RUHMAYA staff account to open the workspace.'} narrow>
      {checking ? <Notice>Checking staff session…</Notice> :
        <form className="rm-form" onSubmit={event => {
          const fields = new FormData(event.currentTarget);
          void action.perform(async signal => {
            await signIn(String(fields.get('username')), String(fields.get('password')), signal);
          }, { event });
        }}>
          {expired && <Notice>Your session expired. Sign in again to continue.</Notice>}
          {action.error instanceof ApiError && action.error.status === 401 ? <Notice tone="error">The username or password was incorrect.</Notice>
            : action.error instanceof ApiError && action.error.status === 429 ? <Notice tone="error">Too many attempts. Try signing in again later.</Notice>
              : <RequestError error={action.error}/>}
          <Field label="Username" error={issue(action.error, 'username')}>
            {props => <input {...props} name="username" autoComplete="username" autoCapitalize="none" required maxLength={254}/>}
          </Field>
          <Field label="Password" error={issue(action.error, 'password')}>
            {props => <input {...props} name="password" type="password" autoComplete="current-password" required maxLength={512}/>}
          </Field>
          <div className="rm-actions"><Action type="submit" disabled={action.pending}>{action.pending ? 'Signing in…' : 'Sign in'}</Action></div>
        </form>}
    </Page>
  </div>;
}

const ownerTools: { title: string; tools: { href: string; label: string; hint: string; optional?: boolean }[] }[] = [
  { title: 'Day to day', tools: [
    { href: paths.ownerBookings, label: 'Bookings', hint: 'See appointments and review payment receipts.', optional: true },
    { href: paths.ownerIntakes, label: 'Onboarding Forms', hint: 'Read what clients have told you before a session.' },
    { href: paths.ownerEnquiries, label: 'Enquiries', hint: 'Read messages from the website.' }
  ] },
  { title: 'Set up', tools: [
    { href: paths.ownerSchedule, label: 'Schedule', hint: 'Set your working hours and booking window.', optional: true },
    { href: paths.ownerServices, label: 'Services', hint: 'Edit session descriptions and prices.' },
    { href: paths.ownerPaymentSettings, label: 'Payment settings', hint: 'Update UPI details, QR code and address.' },
    { href: paths.brainer, label: 'Brainer console', hint: 'Manage the AI assistant.' }
  ] }
];

export function StaffPage() {
  const { staff } = useSessions();
  const navigation = useNavigation();
  const [error, setError] = useState<string>();
  if (staff.status !== 'ready') return null;
  return <Page title="Staff workspace" intro="Choose what you want to work on.">
    <div className="rm-stack">
      {staff.account.role === 'instructor' && <GoogleAccountLink audience="owner"/>}
      {staff.account.role === 'owner' && ownerTools.map(group => <section key={group.title} className="rm-tool-group">
        <h2>{group.title}</h2>
        <ul className="rm-tools">
          {group.tools.filter(tool => !tool.optional || navigation.available(tool.href)).map(tool => <li key={tool.href}>
            <Link href={tool.href} className="rm-tool"><strong>{tool.label}</strong><span>{tool.hint}</span></Link>
          </li>)}
        </ul>
      </section>)}
      {staff.account.role === 'instructor' && navigation.available(paths.ownerBookings) && <Panel title="Appointments">
        <ActionLink href={paths.ownerBookings}>View bookings</ActionLink>
      </Panel>}
      <Panel title="Open client history">
        <p className="rm-lookup-intro">See a client’s past sessions and records. {navigation.available(paths.ownerBookings) && <>Don’t have the reference? Open one of their <Link href={paths.ownerBookings}>bookings</Link> and choose “Client history”.</>}</p>
        <form className="rm-form" onSubmit={event => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get('clientId')).trim();
          if (!clientIdPattern.test(value)) {
            setError('Enter the client reference from the authorised record.');
            event.currentTarget.querySelector('input')?.focus();
            return;
          }
          navigation.navigate(paths.staffHistory(value.toLowerCase()));
        }}>
          <Field label="Client reference" error={error}>
            {props => <div className="rm-lookup-row">
              <input {...props} name="clientId" required maxLength={36} autoComplete="off" spellCheck={false} placeholder="Paste the client reference"/>
              <Action type="submit">Open history</Action>
            </div>}
          </Field>
        </form>
      </Panel>
    </div>
  </Page>;
}

function parseRupees(value: string) {
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) return;
  const [whole, fraction = ''] = value.split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (paise > 0 && paise <= 999_999_999) return paise;
}

function OfferEditor({ initial, hidden }: { initial: Service; hidden: boolean }) {
  const [service, setService] = useState(initial);
  const [description, setDescription] = useState(initial.description ?? '');
  const [price, setPrice] = useState((initial.amountMinor / 100).toFixed(2));
  const [savedNotice, setSaved] = useState(false);
  const action = useFormAction();
  const amountMinor = parseRupees(price.trim());
  const wording = description.trim() || null;
  const changed = wording !== service.description || amountMinor !== service.amountMinor;
  const termLabels: Record<string, string> = { sessionDuration: 'session duration', sessionCount: 'session count', intakeRequirement: 'onboarding form requirement', priceBasis: 'price basis' };

  const facts = [
    service.durationMinutes && service.durationMinutes + ' min',
    service.sessionCount && service.sessionCount + (service.sessionCount === 1 ? ' session' : ' sessions')
  ].filter(Boolean);

  return <form className="rm-form" hidden={hidden} noValidate onSubmit={event => {
    if (!changed) { event.preventDefault(); return; }
    setSaved(false);
    void action.perform(async signal => {
      if (!amountMinor) throw new ApiError(400, 'VALIDATION', 'Check the price.', undefined, [
        { path: 'amountMinor', code: 'invalid_price', message: 'Enter a positive amount in rupees with up to two decimal places.' }
      ]);
      const saved = await api<Service>('/api/owner/services/' + encodeURIComponent(service.id), {
        method: 'PATCH', signal,
        body: { ...(wording !== service.description && { description: wording }), ...(amountMinor !== service.amountMinor && { amountMinor }) }
      });
      setService(saved);
      setDescription(saved.description ?? '');
      setPrice((saved.amountMinor / 100).toFixed(2));
      setSaved(true);
    }, { event });
  }}>
    {facts.length > 0 && <p className="rm-svc-edit-facts">{facts.join(' · ')}</p>}
    {savedNotice && <Notice tone="success">Service updated.</Notice>}
    <RequestError error={action.error}/>
    {service.pendingTerms.length > 0 && <p className="rm-muted">Pending terms · {service.pendingTerms.map(term => termLabels[term] ?? formatStatus(term)).join(', ')}</p>}
    <Field label="Description" error={issue(action.error, 'description')}>
      {props => <textarea {...props} rows={3} maxLength={4000} disabled={action.pending} value={description}
        onChange={event => { setDescription(event.target.value); setSaved(false); }}/>}
    </Field>
    <Field label="Price (INR)" error={issue(action.error, 'amountMinor')}>
      {props => <span className="rm-svc-edit-price"><span aria-hidden="true">₹</span><input {...props} inputMode="decimal" disabled={action.pending} value={price}
        onChange={event => { setPrice(event.target.value); setSaved(false); }}/></span>}
    </Field>
    <div className="rm-actions"><Action type="submit" disabled={action.pending || !changed}>{action.pending ? 'Saving…' : 'Save ' + formatLabels[service.format]}</Action>
      {changed && <span className="rm-svc-edit-unsaved">Unsaved changes</span>}</div>
  </form>;
}

const formatLabels = { online: 'Online', in_person: 'In-Person' };

/** One card per service. Both forms stay mounted, so switching format keeps unsaved edits. */
function ServiceEditor({ offers }: { offers: Service[] }) {
  const [selected, select] = useState(offers[0].id);
  const name = useId();
  return <Panel title={offers[0].name}>
    <div className="rm-stack">
      <fieldset className="rm-fieldset">
        <legend>Session format</legend>
        <div className="rm-choice-list rm-format-choice">{offers.map(({ id, format }) => <label key={id} className="rm-choice-option">
          <input type="radio" name={name} checked={id === selected} onChange={() => select(id)}/>{formatLabels[format]}
        </label>)}</div>
      </fieldset>
      {offers.map(offer => <OfferEditor key={offer.id} initial={offer} hidden={offer.id !== selected}/>)}
    </div>
  </Panel>;
}

export function OwnerServicesPage() {
  const [revision, refresh] = useState(0);
  const result = useResource(signal => api<Service[]>('/api/owner/services', { signal }), 'owner-services', revision);
  return <Page title="Edit services" intro="Manage the descriptions and prices used in the public catalogue and new quotes.">
    <div className="rm-stack">
      {result.loading ? <Notice>Loading services…</Notice>
        : result.error ? <><RequestError error={result.error}/><Action tone="secondary" onClick={() => refresh(value => value + 1)}>Try again</Action></>
          : result.data?.length ? <div className="rm-svc-edit-grid">{[...new Set(result.data.map(service => service.programme))].map(programme =>
            <ServiceEditor key={programme} offers={result.data!.filter(service => service.programme === programme)}/>)}</div>
            : <Notice>There are no services to edit.</Notice>}
    </div>
  </Page>;
}

type PaymentSettings = { revision: number; upiId?: string; payeeName?: string; inPersonAddress?: string; qrUrl?: string; qrFileId?: string };
const paymentSettingsApi = '/api/ruhmaya/staff/payment-settings';

function PaymentSettingsEditor({ initial }: { initial: PaymentSettings }) {
  const [settings, setSettings] = useState(initial);
  const [upiId, setUpiId] = useState(initial.upiId ?? '');
  const [payeeName, setPayeeName] = useState(initial.payeeName ?? '');
  const [address, setAddress] = useState(initial.inPersonAddress ?? '');
  const [saved, setSaved] = useState<string>();
  const details = useFormAction();
  const qr = useFormAction();
  const changes = {
    ...(upiId.trim() && upiId.trim() !== settings.upiId && { upiId: upiId.trim() }),
    ...(payeeName.trim() && payeeName.trim() !== settings.payeeName && { payeeName: payeeName.trim() }),
    ...(address.trim() && address.trim() !== settings.inPersonAddress && { inPersonAddress: address.trim() }),
  };
  const changed = Object.keys(changes).length > 0;
  const accept = (next: PaymentSettings, notice: string) => {
    setSettings(next);
    setUpiId(next.upiId ?? '');
    setPayeeName(next.payeeName ?? '');
    setAddress(next.inPersonAddress ?? '');
    setSaved(notice);
  };
  const ready = settings.upiId && settings.payeeName && settings.qrFileId;
  const checklist = [
    { label: 'UPI ID', done: Boolean(settings.upiId) },
    { label: 'Payee name', done: Boolean(settings.payeeName) },
    { label: 'QR image', done: Boolean(settings.qrFileId) },
    { label: 'In-person address', done: Boolean(settings.inPersonAddress) },
  ];
  return <div className="rm-stack">
    {saved && <Notice tone="success">{saved}</Notice>}
    <section className="rm-pay-setup" aria-label="Setup checklist">
      <p className="rm-pay-setup-title">Setup checklist: {checklist.filter(item => item.done).length} of {checklist.length} saved</p>
      <ul className="rm-pay-list">{checklist.map(item => <li key={item.label} className={'rm-pay-item' + (item.done ? ' rm-pay-item--saved' : '')}>
        <span className="rm-pay-mark" aria-hidden="true">{item.done ? '✓' : '!'}</span>
        <span className="rm-pay-item-text">{item.label} <span className="rm-pay-state">{item.done ? 'Saved' : 'Missing'}</span></span>
      </li>)}</ul>
    </section>
    {!ready && <Notice>Clients cannot pay until the UPI ID, payee name and QR image are all saved.</Notice>}
    {!settings.inPersonAddress && <Notice>In-person sessions stay unavailable until an address is saved.</Notice>}
    <div className="rm-pay-columns">
    <Panel title="UPI details and address">
      <form className="rm-form" noValidate onSubmit={event => {
        if (!changed) { event.preventDefault(); return; }
        setSaved(undefined);
        void details.perform(async signal => {
          accept(await api<PaymentSettings>(paymentSettingsApi, {
            method: 'PUT', signal, audience: 'staff', body: { revision: settings.revision, ...changes }
          }), 'Payment settings saved.');
        }, { event });
      }}>
        <RequestError error={details.error}/>
        <Field label="UPI ID" hint="For example ruhmaya@okaxis." error={issue(details.error, 'upiId')}>
          {props => <input {...props} autoComplete="off" spellCheck={false} maxLength={100} disabled={details.pending} value={upiId}
            onChange={event => { setUpiId(event.target.value); setSaved(undefined); }}/>}
        </Field>
        <Field label="Payee name" hint="The name clients see in their UPI app." error={issue(details.error, 'payeeName')}>
          {props => <input {...props} maxLength={100} disabled={details.pending} value={payeeName}
            onChange={event => { setPayeeName(event.target.value); setSaved(undefined); }}/>}
        </Field>
        <Field label="In-person session address" hint="Sent to clients in their confirmation and reminder emails." error={issue(details.error, 'inPersonAddress')}>
          {props => <textarea {...props} rows={3} maxLength={500} disabled={details.pending} value={address}
            onChange={event => { setAddress(event.target.value); setSaved(undefined); }}/>}
        </Field>
        <div className="rm-actions"><Action type="submit" disabled={details.pending || !changed}>{details.pending ? 'Saving…' : 'Save details'}</Action></div>
      </form>
    </Panel>
    <Panel title="UPI QR code">
      <form className="rm-form" noValidate onSubmit={event => {
        const file = new FormData(event.currentTarget).get('qr');
        setSaved(undefined);
        void qr.perform(async signal => {
          if (!(file instanceof File) || !file.size) throw new ApiError(400, 'VALIDATION', 'Choose a QR image.', undefined, [
            { path: 'qr', code: 'required', message: 'Choose a PNG or JPEG image.' }
          ]);
          accept(await api<PaymentSettings>(paymentSettingsApi + '/qr', { method: 'PUT', signal, audience: 'staff', body: file }), 'QR code saved.');
          (event.target as HTMLFormElement).reset();
        }, { event });
      }}>
        {settings.qrUrl ? <figure className="rm-pay-qr">
          <img className="rm-payment-qr" src={settings.qrUrl + '?v=' + encodeURIComponent(settings.qrFileId ?? '')} alt="Current UPI QR code" width={200} height={200}/>
          <figcaption>Scan it with a UPI app to check it opens the right account.</figcaption>
        </figure> : <div className="rm-pay-qr rm-pay-qr--empty">
          <p className="rm-pay-qr-title">No QR code saved yet</p>
          <p>Save the QR image from your UPI app, then upload it below.</p>
        </div>}
        <RequestError error={qr.error}/>
        <Field label={settings.qrUrl ? 'Replace QR image' : 'QR image'} hint="PNG or JPEG, up to 2 MB." error={issue(qr.error, 'qr')}>
          {props => <input {...props} name="qr" type="file" accept="image/png,image/jpeg" disabled={qr.pending}/>}
        </Field>
        <div className="rm-actions"><Action type="submit" disabled={qr.pending}>{qr.pending ? 'Uploading…' : 'Upload QR code'}</Action></div>
      </form>
    </Panel>
    </div>
  </div>;
}

export function OwnerPaymentSettingsPage() {
  const [revision, refresh] = useState(0);
  const result = useResource(signal => api<PaymentSettings>(paymentSettingsApi, { signal, audience: 'staff' }), 'owner-payment-settings', revision);
  return <Page title="Payment settings" intro="The UPI details and QR code clients pay to, and the address for in-person sessions.">
    {result.loading ? <Notice>Loading payment settings…</Notice>
      : result.error ? <div className="rm-stack"><RequestError error={result.error}/><Action tone="secondary" onClick={() => refresh(value => value + 1)}>Try again</Action></div>
        : result.data && <PaymentSettingsEditor key={result.data.revision} initial={result.data}/>}
  </Page>;
}
