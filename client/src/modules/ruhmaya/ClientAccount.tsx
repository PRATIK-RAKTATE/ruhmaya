import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api, ApiError } from './api.js';
import { localURL } from './navigation.js';
import type { PageProps } from './routes.js';
import { Action, Field, Notice, Page, useFormAction } from './ui.js';

function accountError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'The email or password was incorrect.';
    if (error.code === 'INVALID_CODE') return 'That code is incorrect or has expired. Check it, or start again to get a new one.';
    if (error.status === 503) return 'We could not send the verification email. Please try again later.';
    if (error.status === 429) return 'Too many attempts. Please try again later.';
    if (error.status === 400) return 'Check the details you entered and try again.';
  }
  return 'Could not reach the account service. Please try again.';
}

type Mode = 'signIn' | 'register' | 'reset';
const copy: Record<Mode, { title: string; intro: string; submit: string }> = {
  signIn: { title: 'Sign in', intro: 'Welcome back to Ruhmaya.', submit: 'Sign in' },
  register: { title: 'Create account', intro: 'Create your Ruhmaya client account.', submit: 'Create account' },
  reset: { title: 'Reset password', intro: 'Choose a new password. We will email you a code to confirm it.', submit: 'Send code' },
};

export function ClientAccount({ search }: PageProps) {
  const [mode, setMode] = useState<Mode>('signIn');
  const [registration, setRegistration] = useState<{ registrationId: string; email: string }>();
  const [visible, setVisible] = useState(false);
  const action = useFormAction();
  const destination = localURL(search.get('returnTo') ?? '/services');
  const returnTo = destination && /^\/(book|intake|onboarding|booking|client|services)(\/|$)/.test(destination.pathname)
    && destination.pathname !== '/client/sign-in' ? destination.href : '/services';
  const { title, intro, submit } = copy[mode];
  const choosing = mode !== 'signIn';
  function change(next: Mode) {
    action.setError(undefined);
    setVisible(false);
    setRegistration(undefined);
    setMode(next);
  }
  const error = action.error ? <Notice tone="error">{accountError(action.error)}</Notice> : null;
  if (registration) return <div className="rm-staff-signin rm-client-account">
    <Page title="Check your email" narrow intro={`We sent a 6-digit code to ${registration.email}. It works for 15 minutes.`}>
      <form key="code" className="rm-form" onSubmit={event => {
        const code = new FormData(event.currentTarget).get('code');
        void action.perform(async signal => {
          await api('/api/public/accounts/verify', {
            method: 'POST', signal, body: { registrationId: registration.registrationId, code }
          });
          window.location.replace(returnTo);
        }, { event });
      }}>
        {error}
        <Field label="Verification code" hint="If you can't find the email, check your spam folder.">
          {props => <input {...props} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}"
            title="Enter the 6-digit code" required maxLength={6} autoFocus/>}
        </Field>
        <Action type="submit" disabled={action.pending}>{action.pending ? 'Please wait…' : 'Confirm'}</Action>
      </form>
      <p className="rm-account-switch">
        <button type="button" disabled={action.pending} onClick={() => change(mode)}>Start again</button>
      </p>
    </Page>
  </div>;
  return <div className="rm-staff-signin rm-client-account">
    <Page title={title} narrow intro={intro}>
      <form className="rm-form" onSubmit={event => {
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        void action.perform(async signal => {
          if (!choosing) {
            await api('/api/public/accounts/login', { method: 'POST', signal, body: fields });
            window.location.replace(returnTo);
            return;
          }
          const { registrationId } = await api<{ registrationId: string }>('/api/public/accounts/register', {
            method: 'POST', signal, body: fields
          });
          setRegistration({ registrationId, email: String(fields.email) });
        }, { event });
      }}>
        {error}
        <Field label="Email address">
          {props => <input {...props} name="email" type="email" autoComplete="username" required maxLength={254}/>}
        </Field>
        <Field label={mode === 'reset' ? 'New password' : 'Password'} hint={choosing ? 'Use at least 12 characters.' : undefined}>
          {props => <div className="rm-password">
            <input {...props} key={mode} name="password" type={visible ? 'text' : 'password'}
              autoComplete={choosing ? 'new-password' : 'current-password'} required minLength={choosing ? 12 : 1} maxLength={512}/>
            <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff size={19}/> : <Eye size={19}/>}
            </button>
          </div>}
        </Field>
        <Action type="submit" disabled={action.pending}>{action.pending ? 'Please wait…' : submit}</Action>
      </form>
      <p className="rm-account-switch">
        {choosing ? 'Already have an account?' : 'New to Ruhmaya?'}{' '}
        <button type="button" disabled={action.pending} onClick={() => change(choosing ? 'signIn' : 'register')}>
          {choosing ? 'Sign in' : 'Create account'}</button>
      </p>
      {!choosing && <p className="rm-account-switch">
        <button type="button" disabled={action.pending} onClick={() => change('reset')}>Forgot your password?</button>
      </p>}
    </Page>
  </div>;
}
