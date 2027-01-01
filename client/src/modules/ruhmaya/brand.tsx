import { sessionFlow } from '../../../../server/src/booking/session-flow.js';
import type { ReactNode } from 'react';
import { Link, useNavigation } from './navigation.js';
import { EnquiryForm } from './public-pages.js';
import { Chevron, Lotus, Ring } from './icons.js';
import { about, contact, faq, home, howWeWork, ourStory, philosophy, privacy, terms, whyRuhmaya } from './content/index.js';
import type { LegalDocument } from './content/legal.js';
import { paths } from './routes.js';
import founderPhoto from './assets/founder-snnehaa-johri.webp';
import './brand.css';

// Shared blocks for the brand pages (plan §2). Every visible string comes from ./content, word for word.

// Decided with the client (plan §3.7, §6.9); not part of Appendix A, so it is not in content/contact.ts.
const workingHours = 'Monday to Friday, 12 pm to 5 pm';

type Tone = 'light' | 'tint' | 'navy';

/** The founder's portrait, shared by About Me, Our Story and the home page. */
export function FounderPortrait({ className }: { className?: string }) {
  return <figure className={'rm-portrait' + (className ? ' ' + className : '')}>
    <img src={founderPhoto} width={896} height={1200} loading="lazy" decoding="async" alt="Snnehaa Johri, founder of RUHMAYA"/>
  </figure>;
}

/** A full-width page section: white, pale blue-grey, or navy for the one moment that should stand out. */
export function Section({ id, tone = 'light', labelledBy, label, className, children }: {
  id?: string; tone?: Tone; labelledBy?: string; label?: string; className?: string; children: ReactNode;
}) {
  return <section id={id} className={'rm-section rm-section--' + tone + (className ? ' ' + className : '')}
    aria-labelledby={labelledBy} aria-label={label}>
    <div className="rm-wrap">{children}</div>
  </section>;
}

function PageHero({ id, eyebrow, title, rule, children }: { id: string; eyebrow?: string; title: ReactNode; rule?: boolean; children?: ReactNode }) {
  return <section className="rm-page-hero" aria-labelledby={id}>
    <Ring/>
    <div className="rm-wrap">
      <Heading id={id} level={1} eyebrow={eyebrow} title={title} rule={rule}>{children}</Heading>
    </div>
  </section>;
}

export function Heading({ id, eyebrow, title, level = 2, rule = false, children }: {
  id: string; eyebrow?: string; title: ReactNode; level?: 1 | 2; rule?: boolean; children?: ReactNode;
}) {
  const Tag = level === 1 ? 'h1' : 'h2';
  return <header className="rm-heading">
    {eyebrow && <p className="rm-eyebrow">{eyebrow}</p>}
    <Tag id={id} className="rm-display" tabIndex={-1}>{title}</Tag>
    {rule && <span className="rm-rule" aria-hidden="true"/>}
    {children}
  </header>;
}

export function Prose({ paragraphs }: { paragraphs: readonly string[] }) {
  return <div className="rm-prose">{paragraphs.map(text => <p key={text}>{text}</p>)}</div>;
}

/** Short titled points side by side; `numbered` is for real sequences and adds the client's gold numbers. */
export function CardGrid({ items, numbered = false }: {
  items: readonly { readonly title: string; readonly description: string; readonly number?: string }[]; numbered?: boolean;
}) {
  const List = numbered ? 'ol' : 'ul';
  return <List className={'rm-points' + (items.length > 3 ? ' rm-points--five' : '')} role="list">
    {items.map(item => <li key={item.title}>
      {item.number && <span className="rm-point-number" aria-hidden="true">{item.number}</span>}
      <h3>{item.title}</h3>
      <p>{item.description}</p>
    </li>)}
  </List>;
}

export function FaqList({ items }: { items: readonly { readonly question: string; readonly answer: string }[] }) {
  return <div className="rm-faq-list">
    {items.map(({ question, answer }) => <details key={question}>
      <summary><span>{question}</span><span className="rm-faq-icon" aria-hidden="true"/></summary>
      <p>{answer}</p>
    </details>)}
  </div>;
}

/** Where "start your journey" leads: the session offerings, or Contact on the website-only build. */
export const journeyHref = (navigation: { available: (href: string) => boolean }) =>
  navigation.available(paths.services) ? paths.services : '/contact';

/** A whole band that is one link: the client's button text set large, so it never floats alone in empty space. */
export function LinkBand({ href, label, tone, onClick }: { href: string; label: string; tone: 'tint' | 'navy'; onClick?: () => void }) {
  const content = <><span className="rm-band-label">{label}</span><span className="rm-band-mark"><Chevron/></span></>;
  return <section className={'rm-band rm-section--' + tone} aria-label={label}>
    <div className="rm-wrap">
      {href.startsWith('#') ? <a href={href} onClick={onClick}>{content}</a> : <Link href={href} onClick={onClick}>{content}</Link>}
    </div>
  </section>;
}

/** Closing call to action on every brand page: the client's own button text, to the session offerings. */
export function CtaBand({ href, onClick }: { href?: string; onClick?: () => void }) {
  const navigation = useNavigation();
  return <LinkBand tone="tint" href={href ?? journeyHref(navigation)} onClick={onClick} label={home.hero.buttons.startJourney}/>;
}

/** Puts one exact substring of client text in a tag (bold/italic as in the client's designs) without altering the text. */
function mark(text: string, part: string, wrap: (part: string) => ReactNode) {
  const at = text.indexOf(part);
  if (at < 0) return text;
  return <>{text.slice(0, at)}{wrap(part)}{text.slice(at + part.length)}</>;
}

const lines = (text: string) => text.split('\n').map((line, index) => <span key={index} className="rm-line">{line}</span>);

export function AboutPage() {
  const [first, ...rest] = about.paragraphs;
  const [greeting, ...firstRest] = first.split('\n');
  const last = rest.pop()!;
  return <div className="rm-brand-page rm-story-page">
    <PageHero id="about-title" eyebrow={about.eyebrow} title={about.title} rule/>
    <Section label={about.title}>
      <div className="rm-about">
        <FounderPortrait className="rm-portrait--about"/>
        <div className="rm-prose rm-prose--story">
          <p className="rm-lead"><span className="rm-line">{mark(greeting, 'Snnehaa Johri', part => <strong>{part}</strong>)}</span>
            {lines(firstRest.join('\n'))}</p>
          {rest.map(text => <p key={text}>{text}</p>)}
          <p>{mark(last, 'Ruhmaya', part => <strong>{part}</strong>)}</p>
        </div>
      </div>
      <div className="rm-about-close">
        <Lotus/>
        <p className="rm-spaced">{lines(about.closing)}</p>
        <a className="rm-spaced rm-domain" href="https://ruhmaya.life">{about.domain}</a>
      </div>
    </Section>
    <CtaBand/>
  </div>;
}

export function OurStoryPage() {
  const { meaning, values } = philosophy;
  return <div className="rm-brand-page rm-story-page">
    <PageHero id="story-title" eyebrow={ourStory.title} title={ourStory.subtitle}/>
    <Section label={ourStory.title}>
      <div className="rm-about rm-about--story">
        <FounderPortrait/>
        <div>
          <Prose paragraphs={ourStory.paragraphs}/>
          <p className="rm-signoff">{lines(ourStory.signOff)}</p>
        </div>
      </div>
    </Section>
    <Section id="philosophy" tone="navy" labelledBy="philosophy-title">
      <div className="rm-narrow">
        <Heading id="philosophy-title" eyebrow={home.philosophyBanner.button} title={philosophy.title}>
          <p className="rm-intro">{philosophy.intro}</p>
        </Heading>
      </div>
    </Section>
    <Section tone="tint" labelledBy="meaning-title">
      <div className="rm-split">
        <Heading id="meaning-title" eyebrow={meaning.eyebrow} title={meaning.title}/>
        <Prose paragraphs={meaning.paragraphs}/>
      </div>
    </Section>
    <Section labelledBy="values-title">
      <Heading id="values-title" eyebrow={values.eyebrow} title={values.title}/>
      <CardGrid items={values.items}/>
    </Section>
    <CtaBand/>
  </div>;
}

export function WhyRuhmayaPage() {
  const { intro, approach, reminder } = whyRuhmaya;
  return <div className="rm-brand-page">
    <PageHero id="why-title" eyebrow={intro.title} title={intro.subtitle}/>
    <Section label={intro.title}>
      <div className="rm-narrow">
        <Prose paragraphs={intro.paragraphs}/>
        <Link className="rm-btn" href="/our-story">{intro.link}</Link>
      </div>
    </Section>
    <Section tone="tint" labelledBy="approach-title">
      <Heading id="approach-title" eyebrow={approach.eyebrow} title={lines(approach.title)}>
        <p className="rm-intro">{approach.description}</p>
      </Heading>
      <CardGrid items={approach.steps} numbered/>
    </Section>
    <Section tone="navy" labelledBy="reminder-title">
      <div className="rm-narrow">
        <Heading id="reminder-title" eyebrow={reminder.eyebrow} title={reminder.title}>
          <p className="rm-intro">{reminder.description}</p>
        </Heading>
        <Link className="rm-btn" href="/contact">{reminder.link}</Link>
      </div>
    </Section>
    <CtaBand/>
  </div>;
}

const [flowTitle, ...flowBlocks] = sessionFlow.split('\n\n');

export function HowWeWorkPage() {
  const { journey, audience, note } = howWeWork;
  return <div className="rm-brand-page">
    <PageHero id="how-title" eyebrow={howWeWork.eyebrow} title={mark(howWeWork.title, 'everyday action.', part => <em>{part}</em>)}>
      <p className="rm-intro">{howWeWork.intro}</p>
    </PageHero>
    <Section labelledBy="journey-title">
      <Heading id="journey-title" eyebrow={journey.eyebrow} title={journey.title}/>
      <CardGrid items={journey.steps} numbered/>
      <details className="rm-flow">
        <summary>{flowTitle}</summary>
        {flowBlocks.map(block => {
          const [heading, ...lines] = block.split('\n');
          return <div key={heading}>
            <h3>{heading}</h3>
            {lines.map(line => <p key={line}>{line}</p>)}
          </div>;
        })}
      </details>
    </Section>
    <Section tone="tint" labelledBy="audience-title">
      <div className="rm-split">
        <Heading id="audience-title" eyebrow={audience.eyebrow} title={audience.title}/>
        <Prose paragraphs={[audience.description]}/>
      </div>
    </Section>
    <Section labelledBy="note-title">
      <div className="rm-split">
        <Heading id="note-title" eyebrow={note.eyebrow} title={note.title}/>
        <Prose paragraphs={[note.description]}/>
      </div>
    </Section>
    <CtaBand/>
  </div>;
}

const faqSchema = JSON.stringify({
  '@context': 'https://schema.org', '@type': 'FAQPage',
  mainEntity: faq.items.map(({ question, answer }) => ({ '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } }))
});

export function FaqPage() {
  return <div className="rm-brand-page">
    <PageHero id="faq-title" title={faq.title}>
      <p className="rm-intro">{faq.intro}</p>
    </PageHero>
    <Section label={faq.title}>
      <div className="rm-narrow">
        <FaqList items={faq.items}/>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: faqSchema }}/>
    </Section>
    <CtaBand/>
  </div>;
}

function LegalPage({ document }: { document: LegalDocument }) {
  const { email } = contact.details;
  return <div className="rm-brand-page">
    <PageHero id="legal-title" title={document.title}>
      <p className="rm-intro">{document.intro}</p>
    </PageHero>
    <Section label={document.title}>
      <div className="rm-narrow rm-legal">
        <p>{document.updated}</p>
        {document.sections.map(({ title, paragraphs, items }) => <section key={title}>
          <h2>{title}</h2>
          {paragraphs && <Prose paragraphs={paragraphs}/>}
          {items && <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>}
        </section>)}
        <section>
          <h2>Contact</h2>
          <p>For questions or requests, email <a href={'mailto:' + email}>{email}</a>.</p>
        </section>
      </div>
    </Section>
  </div>;
}

export function PrivacyPage() {
  return <LegalPage document={privacy}/>;
}

export function TermsPage() {
  return <LegalPage document={terms}/>;
}

export function ContactPage() {
  const { details, reachOut } = contact;
  const enquiries = useNavigation().available(paths.enquiry);
  return <div className="rm-brand-page">
    <PageHero id="contact-title" eyebrow={contact.title} title={contact.subtitle}>
      <p className="rm-intro">{contact.intro}</p>
    </PageHero>
    <Section id="enquiry" labelledBy="reach-title">
      <div className={enquiries ? 'rm-split' : 'rm-narrow'}>
        <div>
          <Heading id="reach-title" eyebrow={reachOut.eyebrow} title={reachOut.title}/>
          <Prose paragraphs={[reachOut.description]}/>
          <ul className="rm-contact-list" role="list">
            <li><a href={'https://wa.me/91' + details.whatsapp} target="_blank" rel="noopener">WhatsApp: {details.whatsapp}</a></li>
            <li><a href={'https://instagram.com/' + details.instagram.toLowerCase()} target="_blank" rel="noopener">Instagram: {details.instagram}</a></li>
            <li><a href={'mailto:' + details.email}>{details.email}</a></li>
            <li>{workingHours}</li>
          </ul>
        </div>
        {enquiries && <div className="rm-form-card"><EnquiryForm/></div>}
      </div>
    </Section>
  </div>;
}
