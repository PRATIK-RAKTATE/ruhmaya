"use client";

/* eslint-disable @next/next/no-img-element -- Match the original asset sizes and responsive sources. */

import { type FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { booking, experiences, navigation, privacy } from "./content";

export function Icon({ kind, children }: { kind: "dance" | "awesome" | "social"; children: string }) {
  return <span className={`icon icon-${kind}`} aria-hidden="true">{children}</span>;
}

export function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [submenu, setSubmenu] = useState<string | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) {
        setMenuOpen(false);
        setSubmenu(null);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [menuOpen]);

  return (
    <header ref={header} className="site-header" onKeyDown={(event) => {
      if (event.key === "Escape" && menuOpen) {
        setMenuOpen(false);
        setSubmenu(null);
        menuButton.current?.focus();
      }
    }}>
      <a className="skip-link" href="#content">Skip to content</a>
      <div className="contact-bar">
        <div className="header-inner">
          <div className="contact-items">
            <span><Icon kind="dance">{"\ue904"}</Icon>Open : Sessions Daily</span>
            <a href="tel:+61452382241"><Icon kind="dance">{"\ue902"}</Icon>0452 382 241</a>
            <span><Icon kind="dance">{"\ue900"}</Icon>Level 1, 241 King Street, Newtown NSW</span>
          </div>
          <div className="social-links">
            <a href="https://www.facebook.com/profile.php?id=61562997238365" aria-label="Facebook"><Icon kind="social">{"\ue604"}</Icon></a>
            <a href="https://instagram.com/frequency_lab_sydney" aria-label="Instagram"><Icon kind="social">{"\uea92"}</Icon></a>
          </div>
        </div>
      </div>
      <div className="navigation-bar">
        <div className="header-inner">
          <Link href="/" className="wordmark"><img src="/media/wordmark.png" alt="The Frequency Lab" width={400} height={57} /></Link>
          <button ref={menuButton} className="menu-toggle" aria-label="Toggle Navigation" aria-controls="main-menu" aria-expanded={menuOpen} onClick={() => {
            setMenuOpen(!menuOpen);
            setSubmenu(null);
          }}>
            <Icon kind="awesome">{menuOpen ? "\uf00d" : "\uf0c9"}</Icon>
          </button>
          <nav className="main-menu" id="main-menu" aria-label="Main Menu" data-open={menuOpen}>
            <ul className="menu-items">
              {navigation.map(({ label, href, children }, index) => (
                <li key={label} className="menu-item" data-submenu-open={submenu === label}>
                  <a href={href} className="main-link" aria-current={href === "/" ? "page" : undefined}>
                    {label}{children && <span className="desktop-chevron"><Icon kind="awesome">{"\uf107"}</Icon></span>}
                  </a>
                  {children && <>
                    <button type="button" className="submenu-toggle" aria-controls={`submenu-${index}`} aria-expanded={submenu === label} aria-label={`${submenu === label ? "Close" : "Open"} submenu of ${label}`} onClick={() => setSubmenu(submenu === label ? null : label)}>
                      <Icon kind="awesome">{submenu === label ? "\uf106" : "\uf107"}</Icon>
                    </button>
                    <ul className="submenu" id={`submenu-${index}`}>
                      {children.map((item) => <li key={item.label}><a href={item.href}>{item.label}</a></li>)}
                    </ul>
                  </>}
                </li>
              ))}
            </ul>
          </nav>
          <a className="outline-button header-booking" href={booking}>BOOK NOW<Icon kind="dance">{"\ue901"}</Icon></a>
        </div>
      </div>
    </header>
  );
}

export function BackgroundVideo({ name }: { name: "frequency-lab" | "instruments" }) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      if (reduced.matches) element.pause();
      else void element.play().catch(() => {});
    };
    update();
    reduced.addEventListener("change", update);
    return () => reduced.removeEventListener("change", update);
  }, []);

  return <video ref={video} src={`/media/${name}.mp4`} poster={`/media/${name}-poster.jpg`} loop muted playsInline preload="auto" aria-hidden="true" tabIndex={-1} />;
}

export function PageMotion() {
  useEffect(() => {
    const root = document.documentElement;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    if (reducedMotion.matches) return;

    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        target.setAttribute("data-entered", "");
        observer.unobserve(target);
      }
    });
    document.querySelectorAll("[data-motion]").forEach((element) => observer.observe(element));
    root.classList.add("motion-ready");
    return () => {
      observer.disconnect();
      root.classList.remove("motion-ready");
    };
  }, []);

  return null;
}

export function ScienceCard({ experience }: { experience: (typeof experiences)[number] }) {
  const [open, setOpen] = useState(false);
  const id = `science-${experience.title.toLowerCase()}`;

  return (
    <article className="science-card" data-motion="rise">
      <div className="science-body">
        <h3><Link href="/">{experience.title}</Link></h3>
        <p className="science-description"><strong>{experience.subtitle}</strong><br />{experience.description}{"\u00a0"}</p>
        <div className="disclosure">
          <h4>
            <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
              <span className="disclosure-icon"><Icon kind="awesome">{"\uf061"}</Icon></span>
              The Science
            </button>
          </h4>
          <div className="disclosure-content" id={id} hidden={!open}>{experience.science}</div>
        </div>
      </div>
    </article>
  );
}

export function NewsletterForm() {
  const [submitted, setSubmitted] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.currentTarget.reset();
    setSubmitted(true);
  };

  return (
    <form className="newsletter-form" onSubmit={submit} onChange={() => setSubmitted(false)}>
      <input name="first_name" autoComplete="given-name" placeholder="Your first name *" aria-label="Your first name" required />
      <input name="surname" autoComplete="family-name" placeholder="Your surname *" aria-label="Your surname" required />
      <input name="email_address" type="email" autoComplete="email" placeholder="Your email adress *" aria-label="Your email address" required />
      {submitted && <p role="status" className="newsletter-status">Newsletter form validated in this preview.</p>}
      <button className="outline-button subscribe" type="submit">SUBSCRIBE TO OUR NEWSLETTER<Icon kind="dance">{"\ue901"}</Icon></button>
    </form>
  );
}

export function CookieNotice() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const accepted = document.cookie.split("; ").includes("frequencylab_consent=yes");
    if (accepted) requestAnimationFrame(() => setVisible(false));
  }, []);

  if (!visible) return null;

  return (
    <aside className="cookie-notice" aria-label="Cookie notice">
      <div className="cookie-inner">
        <div className="cookie-copy">
          <span>This website uses cookies and third-party services. By clicking &quot;YES&quot; you agree to the Terms of Service as stated on our website.</span>
          <a href={privacy}>Terms of Service</a>
        </div>
        <button type="button" onClick={() => {
          document.cookie = "frequencylab_consent=yes; path=/; max-age=31536000; samesite=lax";
          setVisible(false);
        }}>YES</button>
      </div>
    </aside>
  );
}

export function BackToTop() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 300);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return <a href="#top" className="back-to-top" aria-label="Go to Top" hidden={!scrolled}><Icon kind="awesome">{"\uf106"}</Icon></a>;
}

export function Reviews() {
  const widget = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const container = widget.current;
    if (!container) return;
    const script = document.createElement("script");
    script.src = "https://widget.trustmary.com/1HGBbOl-l";
    script.async = true;
    script.onerror = () => setUnavailable(true);
    container.append(script);
    return () => container.replaceChildren();
  }, []);

  return (
    <section className="reviews section-pad" aria-label="Customer reviews">
      <div className="content-width reviews-widget" ref={widget} />
      {unavailable && <div className="review-fallback">
        <h2>Here is what our customers say</h2>
        <a href="https://form.trustmary.com/c/QaJUIGFFMT?source=widget">Write a review</a>
      </div>}
    </section>
  );
}
