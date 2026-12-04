import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../modules/ruhmaya/api.js';
import { ClientHistoryPage, StaffHistoryPage } from '../modules/ruhmaya/history.js';
import { HomePage } from '../modules/ruhmaya/HomePage.js';
import { IntakeReceiptProvider } from '../modules/ruhmaya/intake-receipts.js';
import { Link, NavigationContext, localURL, useNavigation } from '../modules/ruhmaya/navigation.js';
import { EnquiriesPage, EnquiryRecordPage, IntakeRecordPage, IntakesPage } from '../modules/ruhmaya/records.js';
import { EnquiryPage, IntakePage, ServicesPage } from '../modules/ruhmaya/public-pages.js';
import { matchPath, paths } from '../modules/ruhmaya/routes.js';
import type { AppRoute, Audience } from '../modules/ruhmaya/routes.js';
import { SessionProvider, clientSignIn, useSessions } from '../modules/ruhmaya/session.js';
import type { ClientAccess } from '../modules/ruhmaya/session.js';
import { OwnerServicesPage, SignInPage, StaffPage } from '../modules/ruhmaya/staff-pages.js';
import { Action, ActionLink, Notice, Page, RequestError, useFormAction, useResource } from '../modules/ruhmaya/ui.js';

const modules = import.meta.glob<{ routes: AppRoute[] }>('../modules/{booking,aladin}/routes.tsx', { eager: true });

const routes: AppRoute[] = [
  { path: paths.home, title: 'Come Back to Yourself', audience: 'public', Component: HomePage },
  { path: paths.services, title: 'Services', audience: 'public', Component: ServicesPage },
  { path: paths.enquiry, title: 'Enquiry', audience: 'public', Component: EnquiryPage },
  { path: '/contact', title: 'Enquiry', audience: 'public', Component: EnquiryPage },
  { path: '/intake/:serviceId', title: 'Client intake', audience: 'public', Component: IntakePage },
  { path: paths.signIn, title: 'Staff sign-in', audience: 'public', Component: SignInPage },
  { path: paths.staff, title: 'Staff workspace', audience: 'staff', Component: StaffPage },
  { path: paths.ownerServices, title: 'Edit services', audience: 'owner', Component: OwnerServicesPage },
  { path: paths.ownerIntakes, title: 'Intakes', audience: 'owner', Component: IntakesPage },
  { path: paths.ownerEnquiries, title: 'Enquiries', audience: 'owner', Component: EnquiriesPage },
  { path: '/owner/intakes/:id', title: 'Intake record', audience: 'owner', Component: IntakeRecordPage },
  { path: '/owner/enquiries/:id', title: 'Enquiry record', audience: 'owner', Component: EnquiryRecordPage },
  { path: '/owner/clients/:clientId/history', title: 'Client history', audience: 'staff', Component: StaffHistoryPage },
  { path: paths.clientHistory, title: 'Your history', audience: 'client', Component: ClientHistoryPage },
  { path: '/client/clients/:clientId/history', title: 'Your history', audience: 'client', Component: ClientHistoryPage },
  ...Object.values(modules).flatMap(module => module.routes)
];

function matchRoute(path: string) {
  for (const route of routes) {
    const params = matchPath(route.path, path);
    if (params) return { route, params };
  }
}

const readLocation = () => window.location.pathname + window.location.search;

function StaffGuard({ audience, children }: { audience: Audience; children: ReactNode }) {
  const navigation = useNavigation();
  const { staff, restoreStaff } = useSessions();
  const requested = navigation.pathname + (navigation.search.size ? '?' + navigation.search : '');

  useEffect(() => {
    if (staff.status !== 'signed-out' && staff.status !== 'expired') return;
    const query = new URLSearchParams({ returnTo: requested,
      ...(staff.status === 'expired' && { reason: 'expired' }) });
    navigation.navigate(paths.signIn + '?' + query, true);
  }, [staff.status, navigation, requested]);

  if (staff.status === 'error') return <Page title="Staff workspace" narrow><div className="rm-stack">
    <RequestError error={staff.error}/><div className="rm-actions"><Action tone="secondary" onClick={() => void restoreStaff()}>Try again</Action></div>
  </div></Page>;
  if (staff.status !== 'ready') return <Page title="Staff workspace" narrow><Notice>Checking staff session…</Notice></Page>;
  if (audience === 'owner' && staff.account.role !== 'owner') return <Page title="Access denied" narrow>
    <div className="rm-stack"><Notice tone="error">This page is available to owners.</Notice>
      <div className="rm-actions"><ActionLink href={paths.staff} tone="secondary">Staff workspace</ActionLink></div></div>
  </Page>;
  return <div key={staff.account.id + ':' + staff.account.role}>{children}</div>;
}

function ClientGuard({ title, children }: { title: string; children: ReactNode }) {
  const navigation = useNavigation();
  const { client, restoreClient } = useSessions();
  const [revision, refresh] = useState(0);
  const access = useResource(signal => api<ClientAccess | null>('/api/public/client-access', { signal }), 'client-access', revision);
  if (client.status === 'ready' && access.data?.signInPath) return <div key={client.account.id}>{children}</div>;
  const error = access.error ?? (client.status === 'error' ? client.error : undefined);
  const requested = navigation.pathname + (navigation.search.size ? '?' + navigation.search : '');
  const href = access.data && clientSignIn(access.data, requested);
  return <Page title={title} narrow><div className="rm-panel rm-stack">
    {access.loading || (access.data && client.status === 'loading') ? <Notice>Checking client access…</Notice>
      : error ? <><RequestError error={error}/><div className="rm-actions"><Action tone="secondary" onClick={() => {
        refresh(value => value + 1);
        void restoreClient();
      }}>Try again</Action></div></>
        : href ? <>
          <p>{client.status === 'expired' ? 'Your session expired. Sign in again to continue.' : 'Sign in with your client account to continue.'}</p>
          <div className="rm-actions"><ActionLink href={href}>Client sign-in</ActionLink></div>
        </> : <><Notice>Online client access is currently unavailable.</Notice><div className="rm-actions">
          <ActionLink href={paths.enquiry} tone="secondary">Send an enquiry</ActionLink>
        </div></>}
  </div></Page>;
}

function Header({ access }: { access: Audience }) {
  const navigation = useNavigation();
  const { staff, client, signOut } = useSessions();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const exit = useFormAction();
  const workspace = (access === 'staff' || access === 'owner') && staff.status === 'ready';
  const current = (href: string) => navigation.pathname === href || (href !== '/' && navigation.pathname.startsWith(href + '/'));
  const BrandLink = current(paths.home) ? 'a' : Link;
  const options = workspace
    ? [{ href: paths.staff, label: 'Workspace' }, { href: paths.ownerBookings, label: 'Bookings' }, ...(staff.account.role === 'owner' ? [
      { href: paths.ownerServices, label: 'Services' }, { href: paths.ownerIntakes, label: 'Intakes' },
      { href: paths.ownerEnquiries, label: 'Enquiries' },
      { href: paths.ownerSchedule, label: 'Schedule' }
    ] : [])]
    : access === 'client' || client.status === 'ready' ? [
      { href: paths.services, label: 'Services' }, { href: paths.clientHistory, label: 'Your history' },
      { href: paths.clientAssistant, label: 'Client assistant' }, { href: paths.enquiry, label: 'Enquiry' }
    ] : [{ href: paths.services, label: 'Services' }, { href: paths.enquiry, label: 'Enquiry' },
      { href: paths.reflect, label: 'Reflection Room' }, { href: paths.visitorAssistant, label: 'Visitor assistant' }];

  useEffect(() => setOpen(false), [navigation.pathname]);

  return <>
    <header className="rm-header" onKeyDown={event => {
      if (event.key === 'Escape' && open) { setOpen(false); menu.current?.focus(); }
    }}>
      <div className="rm-header-inner">
        <BrandLink className="rm-brand" href={paths.home} aria-label="RUHMAYA home" aria-current={current(paths.home) ? 'page' : undefined}>RUHMAYA<span aria-hidden="true"/></BrandLink>
        <Action ref={menu} tone="secondary" className="rm-menu" aria-controls="rm-nav" aria-expanded={open}
          onClick={() => setOpen(value => !value)}>{open ? 'Close' : 'Menu'}</Action>
        <nav className="rm-nav" id="rm-nav" data-open={open} aria-label={workspace ? 'Staff navigation' : 'Main navigation'}>
          <div className="rm-nav-links">{options.filter(item => navigation.available(item.href)).map(({ href, label }) =>
            <Link key={href} href={href} aria-current={current(href) ? 'page' : undefined}>{label}</Link>)}</div>
          <div className="rm-header-actions">
            {staff.status === 'ready' ? <>
              {!workspace && <ActionLink href={paths.staff} tone="secondary">Staff workspace</ActionLink>}
              <Action tone="secondary" disabled={exit.pending} onClick={() => void exit.perform(async signal => {
                await signOut(signal);
                navigation.navigate(paths.signIn, true);
              })}>{exit.pending ? 'Signing out…' : 'Sign out'}</Action>
            </> : exit.pending ? <span role="status">Signing out…</span>
              : <ActionLink href={paths.signIn} tone="secondary">Staff sign-in</ActionLink>}
          </div>
        </nav>
      </div>
    </header>
    {exit.error ? <div className="rm-header-error"><RequestError error={exit.error}/></div> : null}
  </>;
}

function Shell({ route, params }: { route?: AppRoute; params: Record<string, string> }) {
  const navigation = useNavigation();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const routeKey = navigation.pathname + navigation.search.toString();
  useEffect(() => {
    document.title = route ? route.title + ' · RUHMAYA' : 'Page not found · RUHMAYA';
    if (first.current) { first.current = false; return; }
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [route, routeKey]);
  const Component = route?.Component;
  const content = Component ? <Component key={routeKey} params={params} search={navigation.search}/>
    : <Page title="Page not found" narrow><ActionLink href={paths.services}>View services</ActionLink></Page>;
  return <div className="ruhmaya">
    <a className="rm-skip" href="#main-content">Skip to content</a>
    <Header access={route?.audience ?? 'public'}/>
    <main id="main-content" ref={main} tabIndex={-1}>
      {route?.audience === 'client' ? <ClientGuard title={route.title}>{content}</ClientGuard>
        : route?.audience === 'staff' || route?.audience === 'owner' ? <StaffGuard audience={route.audience}>{content}</StaffGuard> : content}
    </main>
  </div>;
}

function ActiveSessions({ children, staffActive, clientActive }: { children: ReactNode; staffActive: boolean; clientActive: boolean }) {
  const [staffStarted, startStaff] = useState(staffActive);
  const [clientStarted, startClient] = useState(clientActive);
  useEffect(() => { if (staffActive) startStaff(true); }, [staffActive]);
  useEffect(() => { if (clientActive) startClient(true); }, [clientActive]);
  return <SessionProvider staffActive={staffStarted || staffActive} clientActive={clientStarted || clientActive}>{children}</SessionProvider>;
}

export function App() {
  const [location, setLocation] = useState(readLocation);
  useEffect(() => {
    const read = () => setLocation(readLocation());
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  const navigation = useMemo(() => {
    const url = new URL(location, window.location.origin);
    return {
      pathname: url.pathname, search: url.searchParams,
      available(href: string) {
        const destination = localURL(href);
        return !!destination && !!matchRoute(destination.pathname);
      },
      staffDestination(pathname: string, role: 'owner' | 'instructor') {
        const audience = matchRoute(pathname)?.route.audience;
        return audience === 'staff' || (audience === 'owner' && role === 'owner') ||
          (role === 'owner' && (pathname === '/brainer' || pathname === paths.brainer));
      },
      navigate(href: string, replace = false) {
        const destination = localURL(href);
        if (!destination) return;
        if (!matchRoute(destination.pathname)) {
          window.location.assign(destination.href);
          return;
        }
        if (destination.pathname + destination.search === location) return;
        window.history[replace ? 'replaceState' : 'pushState'](null, '', destination.pathname + destination.search);
        setLocation(readLocation());
      }
    };
  }, [location]);
  const matched = matchRoute(navigation.pathname);
  return <NavigationContext.Provider value={navigation}>
    <IntakeReceiptProvider>
      <ActiveSessions staffActive={matched?.route.audience === 'staff' || matched?.route.audience === 'owner' || matched?.route.path === paths.signIn}
        clientActive={matched?.route.audience === 'client' || matched?.route.path === '/intake/:serviceId' || matched?.route.path === '/book' || matched?.route.path === '/book/:serviceId'}>
        <Shell route={matched?.route} params={matched?.params ?? {}}/>
      </ActiveSessions>
    </IntakeReceiptProvider>
  </NavigationContext.Provider>;
}
