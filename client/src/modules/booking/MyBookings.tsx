import { useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../ruhmaya/api.js';
import { paths } from '../ruhmaya/routes.js';
import { Action, ActionLink } from '../ruhmaya/ui.js';
import type { NextAction, PurchaseResult } from './contracts.js';
import { bookingPaths, clientApi, errorMessage, money, useBookingRefresh, useRead } from './support.js';
import { BookingSurface, PageHeading, ReadFeedback, SessionAddress, Status, TimeRange } from './ui.js';

const stages: Record<NextAction, { label: string; detail: string; action: string }> = {
  checkout: { label: 'Payment needed', detail: 'Pay and upload your receipt to continue.', action: 'Pay now' },
  resume_checkout: { label: 'Payment needed', detail: 'Finish your payment to continue.', action: 'Pay now' },
  upload_receipt: { label: 'Receipt needed', detail: 'Upload your payment screenshot so we can check it.', action: 'Upload receipt' },
  retry_payment: { label: 'Payment not approved', detail: 'Open the booking to see why and try again.', action: 'Try again' },
  awaiting_verification: { label: 'Payment being checked', detail: 'We have your receipt. We will email you once it is approved.', action: 'View booking' },
  wait_for_payment: { label: 'Payment being checked', detail: 'Waiting for the payment to be verified.', action: 'View booking' },
  wait_for_confirmation: { label: 'Payment approved', detail: 'Your appointment is being confirmed.', action: 'View booking' },
  fill_onboarding_form: { label: 'Payment approved', detail: 'Please complete your Client Onboarding Form.', action: 'Complete form' },
  view_appointment: { label: 'Confirmed', detail: 'Your payment is approved and your appointment is booked.', action: 'View booking' },
  contact_staff: { label: 'Needs attention', detail: 'Contact RUHMAYA if you need help with this booking.', action: 'View booking' },
};

function stageOf({ nextAction, sessions }: PurchaseResult) {
  if (nextAction === 'contact_staff') {
    if (sessions.every(session => session.status === 'expired')) return { label: 'Expired', detail: 'This booking was not paid in time.', action: 'View booking' };
    if (sessions.every(session => session.status === 'cancelled')) return { label: 'Cancelled', detail: 'This booking was cancelled.', action: 'View booking' };
  }
  return stages[nextAction];
}

export function MyBookings() {
  const read = useRead(useCallback((signal: AbortSignal) => api<{ items: PurchaseResult[] }>(`${clientApi}/purchases`, { signal }), []));
  useBookingRefresh(read.refresh);
  const items = read.data?.items;
  return <BookingSurface className="booking-appointment">
    <PageHeading title="My bookings" action={<Action tone="secondary" onClick={read.refresh} disabled={read.loading}>
      <RefreshCw size={16} aria-hidden="true"/> Refresh
    </Action>}>Check your payment and session status.</PageHeading>
    <ReadFeedback loading={!items && read.loading} error={read.error ? errorMessage(read.error) : undefined} retry={read.refresh} label="your bookings"/>
    {items && <div className="booking-stack">
      {!items.length && <section className="booking-panel booking-stack">
        <p>You have no bookings yet.</p>
        <div className="booking-actions"><ActionLink href={paths.services}>View services</ActionLink></div>
      </section>}
      {items.map(item => {
        const stage = stageOf(item);
        return <article className="booking-panel booking-stack" key={item.purchaseId}>
          <header className="booking-row"><div><h2>{item.service.name}</h2><small>{item.bookingNumber}</small></div><strong>{money(item.payment.amountMinor, item.payment.currency)}</strong></header>
          <div role="status"><strong className="booking-stage">{stage.label}</strong><p>{stage.detail}</p></div>
          <ol className="booking-my-sessions">{item.sessions.map(session => <li key={session.sessionId}>
            <TimeRange {...session}/> <Status value={session.status}/>
          </li>)}</ol>
          <SessionAddress address={item.inPersonAddress}/>
          <div className="booking-actions"><ActionLink href={bookingPaths.result(item.bookingNumber)}>{stage.action}</ActionLink></div>
        </article>;
      })}
    </div>}
  </BookingSurface>;
}
