import { ClientAccount } from '../modules/ruhmaya/ClientAccount.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../modules/ruhmaya/api.js';
import { ClientHistoryPage, StaffHistoryPage } from '../modules/ruhmaya/history.js';
import { AboutPage, ContactPage, FaqPage, HowWeWorkPage, OurStoryPage, PrivacyPage, TermsPage, WhyRuhmayaPage, journeyHref } from '../modules/ruhmaya/brand.js';
import { HomePage } from '../modules/ruhmaya/HomePage.js';
import logo from '../modules/ruhmaya/assets/ruhmaya-logo.png';
import logoLight from '../modules/ruhmaya/assets/ruhmaya-logo-light.png';
import { IntakeReceiptProvider } from '../modules/ruhmaya/intake-receipts.js';
import { Link, NavigationContext, localURL, useNavigation } from '../modules/ruhmaya/navigation.js';
import { NotificationBanner, NotificationBell, useNotifications } from '../modules/ruhmaya/notifications.js';
import { EnquiriesPage, EnquiryRecordPage, IntakeRecordPage, IntakesPage } from '../modules/ruhmaya/records.js';
import { EnquiryPage, ServicesPage } from '../modules/ruhmaya/public-pages.js';
import { matchPath, paths } from '../modules/ruhmaya/routes.js';
import type { AppRoute, Audience } from '../modules/ruhmaya/routes.js';
import { SessionProvider, clientSignIn, useSessions } from '../modules/ruhmaya/session.js';
import type { ClientAccess } from '../modules/ruhmaya/session.js';
import { OwnerPaymentSettingsPage, OwnerServicesPage, SignInPage, StaffPage } from '../modules/ruhmaya/staff-pages.js';
import { Action, ActionLink, Notice, Page, RequestError, useFormAction, useResource } from '../modules/ruhmaya/ui.js';

const modules = import.meta.glob<{ routes: AppRoute[] }>('../modules/{booking,aladin}/routes.tsx', { eager: true });

const allRoutes: AppRoute[] = [
  { path: paths.home, title: 'Come Back to Yourself', audience: 'public', Component: HomePage },
  { path: paths.services, title: 'Services', audience: 'public', Component: ServicesPage },
  { path: paths.enquiry, title: 'Enquiry', audience: 'public', Component: EnquiryPage },
  { path: '/about', title: 'About Me', audience: 'public', Component: AboutPage },
  { path: '/our-story', title: 'Our Story', audience: 'public', Component: OurStoryPage },
  { path: '/why-ruhmaya', title: 'Why Ruhmaya', audience: 'public', Component: WhyRuhmayaPage },
  { path: '/how-we-work', title: 'How We Work', audience: 'public', Component: HowWeWorkPage },
  { path: '/faq', title: 'FAQs', audience: 'public', Component: FaqPage },
  { path: '/contact', title: 'Contact', audience: 'public', Component: ContactPage },
  { path: paths.privacy, title: 'Privacy Policy', audience: 'public', Component: PrivacyPage },
  { path: paths.terms, title: 'Terms of Service', audience: 'public', Component: TermsPage },
  { path: '/client/sign-in', title: 'Client sign-in', audience: 'public', Component: ClientAccount },
  { path: paths.signIn, title: 'Staff sign-in', audience: 'public', Component: SignInPage },
  { path: paths.staff, title: 'Staff workspace', audience: 'staff', Component: StaffPage },
  { path: paths.ownerServices, title: 'Edit services', audience: 'owner', Component: OwnerServicesPage },
  { path: paths.ownerPaymentSettings, title: 'Payment settings', audience: 'owner', Component: OwnerPaymentSettingsPage },
  { path: paths.ownerIntakes, title: 'Onboarding Forms', audience: 'owner', Component: IntakesPage },
  { path: paths.ownerEnquiries, title: 'Enquiries', audience: 'owner', Component: EnquiriesPage },
  { path: '/owner/intakes/:id', title: 'Onboarding form', audience: 'owner', Component: IntakeRecordPage },
  { path: '/owner/enquiries/:id', title: 'Enquiry record', audience: 'owner', Component: EnquiryRecordPage },
  { path: '/owner/clients/:clientId/history', title: 'Client history', audience: 'staff', Component: StaffHistoryPage },
  { path: paths.clientHistory, title: 'Your history', audience: 'client', Component: ClientHistoryPage },
  { path: '/client/clients/:clientId/history', title: 'Your history', audience: 'client', Component: ClientHistoryPage },
  ...Object.values(modules).flatMap(module => module.routes)
];

// Website-only build (`npm run build:site`, static hosting): keep the pages that need no server. Booking, enquiries,
// sign-in, the onboarding form and staff pages drop out, and every link to them hides through navigation.available().
const sitePages = new Set([paths.home, '/about', '/our-story', '/why-ruhmaya', '/how-we-work', '/faq', '/contact', paths.privacy, paths.terms, paths.reflect]);
const websiteOnly = import.meta.env.MODE === 'site';
const routes = websiteOnly ? allRoutes.filter(route => sitePages.has(route.path)) : allRoutes;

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

// Client's menu (plan §1.2).
const publicMenu = [
  { href: paths.home, label: 'Home' }, { href: '/about', label: 'About Me' }, { href: '/our-story', label: 'Our Story' },
  { href: '/why-ruhmaya', label: 'Why Ruhmaya' }, { href: '/how-we-work', label: 'How We Work' }, { href: paths.reflect, label: 'Reflection Room' },
  { href: '/faq', label: 'FAQs' }, { href: '/contact', label: 'Contact' }
];

function Footer() {
  const explore = [['/about', 'About Me'], ['/our-story', 'Our Story'], ['/how-we-work', 'How We Work'], [paths.reflect, 'Reflection Room']];
  const connect = [['/faq', 'FAQs'], ['/contact', 'Contact']];
  const navigation = useNavigation();
  const links = (items: string[][]) => <ul role="list">{items.filter(([href]) => navigation.available(href))
    .map(([href, label]) => <li key={href}><Link href={href}>{label}</Link></li>)}</ul>;
  return <footer className="rm-footer">
    <div className="rm-footer-inner">
      <div className="rm-footer-brand">
        <img src={logoLight} width={640} height={211} alt="RUHMAYA – Come Back to Yourself." loading="lazy"/>
        <p>A journey back to yourself through self-awareness, emotional clarity and intentional living.</p>
      </div>
      <nav aria-label="Explore"><h2>Explore</h2>{links(explore)}</nav>
      <nav aria-label="Connect"><h2>Connect</h2>{links(connect)}
        <ul role="list" className="rm-footer-contact">
          <li><a href="https://wa.me/919185140062" target="_blank" rel="noopener">WhatsApp: 9185140062</a></li>
          <li><a href="https://instagram.com/ruhmaya.life" target="_blank" rel="noopener">Instagram: Ruhmaya.life</a></li>
          <li><a href="mailto:ruhmaya.life@gmail.com">ruhmaya.life@gmail.com</a></li>
        </ul>
      </nav>
      <p className="rm-footer-tagline">Come Back to Yourself.</p>
    </div>
    <div className="rm-footer-legal">
      <p>RUHMAYA offers emotional wellness and personal growth support. These sessions are not a substitute for professional medical or mental health diagnosis or treatment.</p>
      <p>© 2026 RUHMAYA. All rights reserved. <span>Self-awareness · Healing · Becoming</span>
        {' · '}<Link href={paths.privacy}>Privacy Policy</Link>{' · '}<Link href={paths.terms}>Terms of Service</Link>
        {navigation.available(paths.visitorAssistant) && <>{' · '}<Link href={paths.visitorAssistant}>Visitor assistant</Link></>}
        {navigation.available(paths.signIn) && <>{' · '}<Link href={paths.signIn}>Staff sign-in</Link></>}</p>
    </div>
  </footer>;
}

const icon = (path: string) => <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
  <path d={path}/></svg>;

/** Reference-style contact bar: the client's top-bar line (D17) with her contact details (Appendix A.11) and hours (§6.9). */
function ContactBar() {
  const navigation = useNavigation();
  return <div className="rm-contact-bar">
    <div className="rm-contact-bar-inner">
      <ul className="rm-contact-items" role="list">
        <li><a href="https://wa.me/919185140062" target="_blank" rel="noopener" aria-label="WhatsApp: 9185140062">{icon('M7 3h10v18H7zM11 18h2')}9185140062</a></li>
        <li><a href="mailto:ruhmaya.life@gmail.com">{icon('M3 6h18v12H3zM3 6l9 7 9-7')}ruhmaya.life@gmail.com</a></li>
      </ul>
      <p className="rm-topbar">✦ A JOURNEY BACK TO YOURSELF ✦</p>
      <ul className="rm-contact-items" role="list">
        {navigation.available(paths.clientBookings) && <li><Link href={paths.clientBookings}>My bookings</Link></li>}
        <li>{icon('M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z')}Monday to Friday, 12 pm to 5 pm</li>
        <li><a href="https://instagram.com/ruhmaya.life" target="_blank" rel="noopener" aria-label="Instagram: Ruhmaya.life">
          {icon('M4 4h16v16H4zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM17.5 6.5h.01')}</a></li>
      </ul>
    </div>
  </div>;
}

function Header({ access }: { access: Audience }) {
  const navigation = useNavigation();
  const { staff, client, signOut } = useSessions();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const exit = useFormAction();
  const clientAccess = useResource(async signal => client.status === 'ready'
    ? api<ClientAccess | null>('/api/public/client-access', { signal }) : null, client.status);
  const workspace = (access === 'staff' || access === 'owner') && staff.status === 'ready';
  const notifications = useNotifications(workspace && staff.account.role === 'owner' && navigation.available(paths.ownerBookings));
  const current = (href: string) => navigation.pathname === href || (href !== '/' && navigation.pathname.startsWith(href + '/'));
  const BrandLink = current(paths.home) ? 'a' : Link;
  const options = workspace
    ? [{ href: paths.staff, label: 'Workspace' }, { href: paths.ownerBookings, label: 'Bookings' }, ...(staff.account.role === 'owner' ? [
      { href: paths.ownerServices, label: 'Services' }, { href: paths.ownerIntakes, label: 'Onboarding Forms' },
      { href: paths.ownerEnquiries, label: 'Enquiries' },
      { href: paths.ownerSchedule, label: 'Schedule' }, { href: paths.ownerPaymentSettings, label: 'Payments' }
    ] : [])]
    : access === 'client' || client.status === 'ready' ? [
      { href: paths.services, label: 'Services' }, { href: paths.clientBookings, label: 'My bookings' }
    ] : publicMenu;

  useEffect(() => setOpen(false), [navigation.pathname]);

  return <>
    {!workspace && <ContactBar/>}
    <header className={'rm-header' + (workspace ? '' : ' rm-header--public')} onKeyDown={event => {
      if (event.key === 'Escape' && open) { setOpen(false); menu.current?.focus(); }
    }}>
      <div className="rm-header-inner">
        <BrandLink className="rm-brand" href={paths.home} aria-label="RUHMAYA home" aria-current={current(paths.home) ? 'page' : undefined}>
          {workspace ? <>RUHMAYA<span aria-hidden="true"/></> : <img src={logo} width={640} height={211} alt=""/>}</BrandLink>
        {notifications.enabled && <NotificationBell notifications={notifications}/>}
        <Action ref={menu} tone="secondary" className="rm-menu" aria-controls="rm-nav" aria-expanded={open}
          onClick={() => setOpen(value => !value)}>{icon(open ? 'M5 5l14 14M19 5 5 19' : 'M3 6h18M3 12h18M3 18h18')}{open ? 'Close' : 'Menu'}</Action>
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
            </> : client.status === 'ready' && clientAccess.data?.signInPath === '/client/sign-in' ?
              <Action tone="secondary" disabled={exit.pending} onClick={() => void exit.perform(async signal => {
                await api('/api/public/accounts/logout', { method: 'POST', signal });
                window.location.replace('/client/sign-in');
              })}>Sign out</Action> : exit.pending ? <span role="status">Signing out…</span>
              : <>
                {navigation.available(paths.clientBookings) && <Link className="rm-header-bookings" href={paths.clientBookings}>My bookings</Link>}
                <Link className="rm-btn rm-btn--solid rm-header-cta" href={journeyHref(navigation)}>Begin your journey</Link>
              </>}
          </div>
        </nav>
      </div>
    </header>
    <NotificationBanner notifications={notifications}/>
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
    if (first.current) first.current = false;
    else {
      window.scrollTo(0, 0);
      main.current?.focus({ preventScroll: true });
    }
    // The browser looked for the #section before React rendered it, so repeat its own jump now.
    if (window.location.hash) window.location.replace(window.location.hash);
  }, [route, routeKey]);
  const Component = route?.Component;
  const content = Component ? <Component key={routeKey} params={params} search={navigation.search}/>
    : <Page title="Page not found" narrow>{navigation.available(paths.services)
      ? <ActionLink href={paths.services}>View services</ActionLink> : <ActionLink href={paths.home}>Go to the home page</ActionLink>}</Page>;
  return <div className="ruhmaya">
    <a className="rm-skip" href="#main-content">Skip to content</a>
    <Header access={route?.audience ?? 'public'}/>
    <main id="main-content" ref={main} tabIndex={-1}>
      {route?.audience === 'client' ? <ClientGuard title={route.title}>{content}</ClientGuard>
        : route?.audience === 'staff' || route?.audience === 'owner' ? <StaffGuard audience={route.audience}>{content}</StaffGuard> : content}
    </main>
    {(route?.audience ?? 'public') === 'public' && <Footer/>}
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
        window.history[replace ? 'replaceState' : 'pushState'](null, '', destination.pathname + destination.search + destination.hash);
        setLocation(readLocation());
      }
    };
  }, [location]);
  // A tapped notification reuses an open owner page. Listening here also covers the sign-in page.
  useEffect(() => {
    const open = (event: MessageEvent) => {
      const { type, path } = event.data ?? {};
      if (type === 'ruhmaya:open' && typeof path === 'string') navigation.navigate(path);
    };
    navigator.serviceWorker?.addEventListener('message', open);
    return () => navigator.serviceWorker?.removeEventListener('message', open);
  }, [navigation]);
  const matched = matchRoute(navigation.pathname);
  return <NavigationContext.Provider value={navigation}>
    <IntakeReceiptProvider>
      <ActiveSessions staffActive={matched?.route.audience === 'staff' || matched?.route.audience === 'owner' || matched?.route.path === paths.signIn}
        clientActive={!websiteOnly && (matched?.route.audience === 'public' || matched?.route.audience === 'client' || matched?.route.path === '/intake/:serviceId' || matched?.route.path === '/book' || matched?.route.path === '/book/:serviceId')}>
        <Shell route={matched?.route} params={matched?.params ?? {}}/>
      </ActiveSessions>
    </IntakeReceiptProvider>
  </NavigationContext.Provider>;
}
