import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError } from '../ruhmaya/api.js';
import { Action } from '../ruhmaya/ui.js';
import type { Amount, ApiRequest, Appointment } from './contracts.js';
import { SlotPicker } from './SlotPicker.js';
import type { SelectedSlot } from './SlotPicker.js';
import { addDays, dateKey, encoded, errorMessage, money, useCommand, useIntentKey } from './support.js';
import { Banner, TimeRange } from './ui.js';

function CancelDialog({ close, busy, children }: { close: () => void; busy: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="booking-dialog" aria-labelledby="cancel-title"
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>{children}</dialog>;
}

export function SessionChange({ session, sessionCount, paid, api, request, onChanged, disabled }: {
  session: Pick<Appointment, 'sessionId' | 'status' | 'start' | 'end' | 'zone' | 'changes'>;
  sessionCount: number; paid?: Amount; api: `/api/${string}`; request: ApiRequest;
  onChanged: () => void; disabled?: boolean;
}) {
  const [action, setAction] = useState<'cancel' | 'reschedule'>();
  const [selected, setSelected] = useState<SelectedSlot[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState<unknown>();
  const command = useCommand();
  const operationKey = useIntentKey();
  const active = session.status === 'confirmed';
  const { changes } = session;
  if (session.status === 'cancelled' || session.status === 'expired' || (!changes.cancel && !changes.reschedule)) return null;
  const sessionPath = `${api}/sessions/${encoded(session.sessionId)}` as const;
  const currentDay = dateKey(session.start, session.zone);
  const today = dateKey(Date.now(), session.zone);
  const initialDay = currentDay >= today && currentDay <= addDays(today, 180) ? currentDay : undefined;

  function submit() {
    if (!action || (action === 'reschedule' && selected.length !== 1)) return;
    const start = action === 'reschedule' ? selected[0].start : undefined;
    setError(undefined);
    void command.run(async signal => {
      await request(`${sessionPath}/${action}`, {
        method: 'POST', signal, body: { start, operationId: operationKey(JSON.stringify([action, start])) },
      });
      if (signal.aborted) return;
      setAction(undefined);
      setSelected([]);
      onChanged();
    }, failure => {
      setError(failure);
      if (!(failure instanceof ApiError)) return;
      if (['slot_unavailable', 'schedule_changed'].includes(failure.code)) {
        setRefresh(value => value + 1);
        setSelected([]);
      }
      if (failure.status === 401 || failure.status === 403 || failure.code === 'appointment_changed') onChanged();
    });
  }

  function close() {
    setAction(undefined);
    setSelected([]);
  }

  return <>
    <div className="booking-actions">
      {active && changes.reschedule && <Action tone="secondary" disabled={disabled || command.busy} aria-expanded={action === 'reschedule'} onClick={() => { setError(undefined); setAction('reschedule'); }}>Reschedule</Action>}
      {changes.cancel && <Action tone="secondary" disabled={disabled || command.busy} aria-haspopup="dialog" onClick={() => { setError(undefined); setAction('cancel'); }}>Cancel appointment</Action>}
    </div>
    {action === 'cancel' && <CancelDialog close={close} busy={command.busy}>
      <form className="booking-stack" onSubmit={event => { event.preventDefault(); submit(); }}>
        <h3 id="cancel-title">{paid ? 'This client has already paid' : 'Cancel this appointment?'}</h3>
        {paid && <p>The client has paid <strong>{money(paid.amountMinor, paid.currency)}</strong> for this booking. Do you still want to cancel?</p>}
        <p><TimeRange {...session}/></p>
        <p>{!active && sessionCount > 1 ? 'This closes the booking and cancels the remaining sessions.' : 'This cancels the selected appointment.'} It cannot be undone{paid ? ', and the payment is not refunded automatically' : ''}.</p>
        <Banner error={error ? errorMessage(error) : undefined}/>
        <div className="booking-actions">
          <Action tone="secondary" disabled={command.busy} onClick={close}>Keep appointment</Action>
          <Action tone="danger" type="submit" disabled={disabled || command.busy}>{command.busy ? 'Cancelling…' : 'Yes, cancel'}</Action>
        </div>
      </form>
    </CancelDialog>}
    {action === 'reschedule' && <form className="booking-confirm booking-stack" onSubmit={event => { event.preventDefault(); submit(); }}>
      <h3>Confirm reschedule</h3>
      <p>Current appointment · <TimeRange {...session}/></p>
      <p>This moves the selected appointment. Check its updated meeting and reminder details after saving.</p>
      <SlotPicker request={request} availabilityPath={`${sessionPath}/reschedule/availability`} initialDay={initialDay}
        count={1} selected={selected} select={setSelected}
        refresh={refresh} disabled={disabled || command.busy}/>
      {selected[0] && <p>New appointment · <TimeRange {...selected[0]}/></p>}
      <Banner error={error ? errorMessage(error) : undefined}/>
      <div className="booking-actions">
        <Action type="submit" disabled={disabled || command.busy || !selected.length || selected[0].start === session.start}>
          {command.busy ? 'Saving…' : 'Confirm new time'}
        </Action>
        <Action tone="secondary" disabled={command.busy} onClick={close}>Keep appointment</Action>
      </div>
    </form>}
  </>;
}
