import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { ApiError, api as defaultRequest } from '../ruhmaya/api.js';
import { Link } from '../ruhmaya/navigation.js';
import { Action } from '../ruhmaya/ui.js';
import type { AcceptedIntake, ApiRequest, BookingIntegration, PurchaseResult, Service } from './contracts.js';
import { bookingReturnParam, saveBookingHandoff, takeBookingHandoff } from './sign-in-handoff.js';
import { recheckSlots, serviceAvailabilityPath, SlotPicker } from './SlotPicker.js';
import type { SelectedSlot } from './SlotPicker.js';
import { bookingPaths, clientApi, errorMessage, localTime, money, stateLabel, useCommand, useRead } from './support.js';
import { Banner, BookingSurface, PageHeading, ReadFeedback, TimeRange } from './ui.js';

export function BookPage({ serviceId, signInReturn, integration = {} }: {
  serviceId?: string; signInReturn?: string; integration?: BookingIntegration;
}) {
  const request = integration.request ?? defaultRequest;
  const load = useCallback((signal: AbortSignal) => request<Service[]>('/api/public/services', { signal }), [request]);
  const read = useRead(load);
  const selected = read.data?.find(item => item.id === serviceId);
  const bookable = selected && canBook(selected);
  const identity = integration.client?.state === 'authenticated' ? integration.client.id : integration.client?.state ?? 'server';
  useEffect(() => {
    if (!signInReturn || (read.data && !bookable)) takeBookingHandoff(signInReturn, serviceId);
  }, [signInReturn, serviceId, read.data, bookable]);
  return <BookingSurface>
    <PageHeading title="Book an appointment">Choose a service and find a time that works for you.</PageHeading>
    <ReadFeedback loading={read.loading} error={read.error ? errorMessage(read.error) : undefined} retry={read.refresh} label="services"/>
    {read.data && <div className="booking-two-column">
      <section className="booking-panel booking-stack booking-service-panel">
        <h2>Choose a service</h2>
        {serviceId && !selected && <Banner error="This service could not be found. Choose an available service below."/>}
        {read.data.length === 0 && <p>There are no services available.</p>}
        {read.data.map(service => <div className="booking-service" key={service.id} data-selected={service.id === selected?.id}>
          <div className="booking-stack booking-compact">
            <h3>{service.name}</h3>
            {service.description && <p>{service.description}</p>}
            <p className="booking-metadata">
              {service.durationMinutes && <span>{service.durationMinutes} min per session</span>}
              {service.sessionCount && <span>{service.sessionCount} {service.sessionCount === 1 ? 'session' : 'sessions'}</span>}
              {service.programmeWeeks && <span>{service.programmeWeeks} weeks</span>}
            </p>
            {!!service.pendingTerms.length && <p><small>Terms pending · {service.pendingTerms.map(stateLabel).join(', ')}</small></p>}
          </div>
          <div className="booking-service-action">
            <strong>{money(service.amountMinor, service.currency)} {service.priceBasis && <small> / {service.priceBasis}</small>}</strong>
            {canBook(service) ? service.id === selected?.id ? <span className="booking-selected">Selected</span> :
              <Link className="rm-action rm-action--secondary" href={bookingPaths.service(service.id)} aria-label={'Choose ' + service.name}>Choose</Link>
              : <small>Online booking unavailable</small>}
          </div>
        </div>)}
      </section>
      {bookable && <PurchasePicker key={identity + ':' + selected.id} service={selected} signInReturn={signInReturn}
        integration={integration} request={request}/>}
      {!bookable && <aside className="booking-panel booking-summary">
        <CalendarDays size={22} aria-hidden="true"/>
        <h2>Your booking</h2><p>{selected ? 'Booking will open when the remaining service terms are approved.' : 'Choose an available service to view times.'}</p>
        {integration.enquiryPath && <a href={integration.enquiryPath} className="booking-link">Contact RUHMAYA</a>}
      </aside>}
    </div>}
  </BookingSurface>;
}

function canBook(service: Service) {
  return service.schedulingEligible && service.pendingTerms.length === 0 && !!service.durationMinutes &&
    service.intakeRequired !== null && [1, 4].includes(service.sessionCount ?? 0);
}

function PurchasePicker({ service, signInReturn, integration, request }: {
  service: Service; signInReturn?: string; integration: BookingIntegration; request: ApiRequest;
}) {
  const count = service.sessionCount!;
  const [selected, setSelected] = useState<SelectedSlot[]>([]);
  const [intake, setIntake] = useState<AcceptedIntake>();
  const [rejectedIntake, setRejectedIntake] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState<string>();
  const [returnSlots, setReturnSlots] = useState<SelectedSlot[] | null>();
  const [unavailableSlots, setUnavailableSlots] = useState<SelectedSlot[]>([]);
  const intentKey = useRef<string | undefined>(undefined);
  const command = useCommand();
  const imported = integration.acceptedIntake?.serviceId === service.id ? integration.acceptedIntake : undefined;
  const receipt = intake ?? (imported?.intakeId !== rejectedIntake ? imported : undefined);
  const canCreate = selected.length === count && (!service.intakeRequired || !!receipt);
  const identity = integration.client;
  const clientState = identity?.state;
  const requiresSignIn = clientState === 'anonymous' ||
    (error instanceof ApiError && (error.status === 401 || error.code === 'booking_identity_required'));
  const servicePath = bookingPaths.service(service.id);
  const signIn = integration.clientSignIn?.(servicePath);
  const Intake = integration.Intake;

  useEffect(() => {
    if (!signInReturn || clientState === 'loading' || clientState === 'error') return;
    const slots = takeBookingHandoff(signInReturn, service.id);
    if (clientState === 'authenticated') setReturnSlots(previous => previous ?? (slots?.length ? slots : null));
  }, [signInReturn, clientState, service.id]);

  const checkReturn = useCallback(async (signal: AbortSignal) => {
    if (!returnSlots) return;
    const available = await recheckSlots(request, service.id, returnSlots, signal, { allowUnchecked: false });
    return { available: available.slice(0, count), unavailable: returnSlots.filter(slot =>
      !available.some(current => current.start === slot.start)) };
  }, [request, service.id, count, returnSlots]);
  const returned = useRead(checkReturn);
  useEffect(() => {
    if (!returned.data) return;
    setSelected(returned.data.available);
    setUnavailableSlots(returned.data.unavailable);
    if (returned.data.unavailable.length) setRefresh(value => value + 1);
    setReturnSlots(null);
  }, [returned.data]);

  const checkingReturn = !!signInReturn && (clientState === 'loading' ||
    (clientState === 'authenticated' && (returnSlots === undefined || (!!returnSlots && !returned.error))));

  function continueToSignIn(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const href = saveBookingHandoff(service.id, clientState === 'anonymous' ? selected : [], token =>
      integration.clientSignIn?.(servicePath + '?' + new URLSearchParams({ [bookingReturnParam]: token })));
    if (!href) return;
    event.preventDefault();
    window.location.assign(href);
  }

  function changeSlots(slots: SelectedSlot[]) {
    intentKey.current = undefined;
    setError(undefined);
    setNotice(undefined);
    setSelected(slots);
    setReturnSlots(null);
    if (slots.length === count) setUnavailableSlots([]);
  }

  function accept(received: AcceptedIntake) {
    if (received.serviceId !== service.id) return;
    intentKey.current = undefined;
    setIntake(received);
    setError(undefined);
  }

  const inputs = JSON.stringify([selected.map(slot => slot.start), receipt?.intakeId, receipt?.receiptToken]);
  const lastInputs = useRef(inputs);
  function submit() {
    if (!canCreate || identity?.state !== 'authenticated') return;
    setError(undefined);
    setNotice(undefined);
    void command.run(async signal => {
      if (!intentKey.current || lastInputs.current !== inputs) intentKey.current = crypto.randomUUID();
      lastInputs.current = inputs;
      const result = await request<PurchaseResult>(`${clientApi}/purchases`, { method: 'POST', signal, body: {
        requestKey: intentKey.current, serviceId: service.id, starts: selected.map(slot => slot.start),
        intakeId: receipt?.intakeId, intakeReceiptToken: receipt?.receiptToken,
      } });
      if (signal.aborted) return;
      integration.clearIntake?.(service.id);
      const target = bookingPaths.result(result.purchaseId);
      if (integration.navigate) integration.navigate(target);
      else window.location.assign(target);
    }, async (failure, signal) => {
      setError(failure);
      if (!(failure instanceof ApiError)) return;
      if (failure.code === 'accepted_intake_required') {
        setRejectedIntake(receipt?.intakeId);
        integration.clearIntake?.(service.id);
        setIntake(undefined);
        intentKey.current = undefined;
      }
      if (failure.code === 'slot_unavailable' || failure.code === 'schedule_changed') {
        const valid = await recheckSlots(request, service.id, selected, signal);
        if (signal.aborted) return;
        if (valid.length !== selected.length) {
          intentKey.current = undefined;
          setNotice(valid.length ? 'Your other selected times are still selected.' : undefined);
        }
        setSelected(valid);
        setRefresh(value => value + 1);
      }
    });
  }

  const busy = command.busy || checkingReturn;
  return <div className="booking-picker-layout">
    <section className="booking-panel booking-stack booking-dates-panel">
      <h2>Choose {count === 1 ? 'a date and time' : 'four appointment times'}</h2>
      {count > 1 && <p>Choose a time for each session. You can select appointments across different dates.</p>}
      <SlotPicker request={request} availabilityPath={serviceAvailabilityPath(service.id)} selected={selected}
        select={changeSlots} count={count} refresh={refresh} disabled={busy}/>
    </section>
    {service.intakeRequired && <section className="booking-panel booking-stack booking-intake-panel">
      <h2>Intake</h2>
      {receipt ? <p role="status">Intake accepted.</p> :
        identity?.state === 'loading' ? <p role="status">Checking your sign-in…</p> :
          identity?.state === 'authenticated' && Intake ? <Intake serviceId={service.id} onAccepted={accept}/> :
            <p>Sign in before completing your intake.</p>}
    </section>}
    <aside className="booking-panel booking-summary booking-stack">
      <CalendarDays size={22} aria-hidden="true"/><h2>Your booking</h2>
      <p><strong>{service.name}</strong> · {count} {count === 1 ? 'session' : 'sessions'}</p>
      {selected.length > 0 && <ol className="booking-selection">
        {selected.map(slot => <li key={slot.start}>
          <TimeRange {...slot}/>
          <Action tone="secondary" type="button" disabled={busy} onClick={() => changeSlots(selected.filter(item => item.start !== slot.start))}
            aria-label={'Remove appointment on ' + localTime(slot.start, slot.zone) + ' (' + slot.zone + ')'}>Remove</Action>
        </li>)}
      </ol>}
      <p role="status" className="booking-muted">{checkingReturn ? 'Checking your previous appointment times…' : `${selected.length} of ${count} selected`}</p>
      {returned.error !== undefined && <ReadFeedback loading={false} label="previous times" retry={returned.refresh}
        error="We couldn’t check your previous appointment times. Try again or choose new times."/>}
      {unavailableSlots.length > 0 && <div role="status" className="booking-stack booking-compact">
        <p>{unavailableSlots.length === 1 ? 'This appointment is no longer available. Choose a replacement.' :
          'These appointments are no longer available. Choose replacements.'}</p>
        <ul className="booking-selection">{unavailableSlots.map(slot => <li key={slot.start}><TimeRange {...slot}/></li>)}</ul>
      </div>}
      <div className="booking-total"><span>Total</span><strong>{money(service.amountMinor, service.currency)}</strong></div>
      <p className="booking-muted">Appointments are confirmed after payment and a final availability check.</p>
      <Banner error={error ? errorMessage(error) : undefined} notice={error ? undefined : notice}/>
      {!!error && notice && <p role="status">{notice}</p>}
      {requiresSignIn && signIn ? <a href={signIn} onClick={continueToSignIn} className="rm-action rm-action--primary">Sign in to continue <ArrowRight size={17}/></a> :
        <Action disabled={!canCreate || busy || identity?.state !== 'authenticated'} onClick={submit}>
          {command.busy ? 'Checking your booking…' : 'Review and pay'} <ArrowRight size={17} aria-hidden="true"/>
        </Action>}
      {requiresSignIn && signIn && receipt && <small>You may need to submit your intake again after signing in.</small>}
      {requiresSignIn && !signIn && <p className="booking-muted">Client sign-in is currently unavailable.</p>}
      {identity?.state === 'unconfigured' && <p>Online client access is currently unavailable.</p>}
      {identity?.state === 'error' && <div><Banner error="Client access could not be checked."/>
        <Action tone="secondary" type="button" onClick={integration.retryIdentity}>Try again</Action></div>}
    </aside>
  </div>;
}
