import { SessionOfferings } from './SessionOfferings.js';
import { Link } from './navigation.js';
import { CardGrid, CtaBand, FaqList, FounderPortrait, Heading, LinkBand, Prose, Section } from './brand.js';
import { Flower, Ring } from './icons.js';
import { about, contact, experience, faq, home, howWeWork, whyRuhmaya } from './content/index.js';
import founderPhoto from './assets/founder-snnehaa-johri.webp';
import './home.css';

// All visitor-facing copy lives once in ./content (verbatim client text, checked by client/test/content.test.mjs).
const { hero, welcome, philosophyBanner } = home;
const journey = howWeWork.journey;
const { psychosomatic, healing, letter, caption } = experience;
const instagram = contact.details.instagram.toLowerCase();
const [followStart, followEnd] = caption.follow.split('@' + instagram);
const [greeting = '', founderLine] = about.paragraphs[0].split('\n');
const [, greetingStart, founder, greetingEnd] = /^(.*I’m )(.+?)(\.)$/.exec(greeting) ?? ['', greeting, '', ''];
function toSessions() {
  // After the browser's own jump to #sessions, which would otherwise clear the focus again.
  setTimeout(() => document.getElementById('sessions-title')?.focus({ preventScroll: true }));
}

export function HomePage() {
  return <div className="rm-brand-page">
    <section className="rm-hero" aria-labelledby="home-title">
      <div className="rm-wrap">
        <div>
          <h1 id="home-title">{hero.title.replace(/Yourself\.$/, '')}<em>Yourself.</em></h1>
          {hero.paragraphs.map(text => <p key={text}>{text}</p>)}
          <div className="rm-hero-actions">
            <Link className="rm-btn rm-btn--solid" href="/how-we-work">{hero.buttons.howWeWork}</Link>
            <a className="rm-btn" href="#sessions" onClick={toSessions}>{hero.buttons.startJourney}</a>
          </div>
        </div>
        <div className="rm-hero-photo">
          <img src={founderPhoto} width={896} height={1200} alt="Snnehaa Johri, founder of RUHMAYA" fetchPriority="high"/>
          <Ring/>
        </div>
      </div>
    </section>

    {/* The client's Instagram post as page text: its slides lead and its caption supports them (plan Appendix A.15). */}
    <Section tone="tint" className="rm-experience" labelledBy="experience-title">
      <div className="rm-split">
        <Heading id="experience-title" title={experience.title}><p className="rm-lead">{experience.lead}</p></Heading>
        <div className="rm-prose">
          <p><strong>{caption.question}</strong></p>
          <p>{caption.signals}</p>
          <p className="rm-lead">{caption.selfAwareness}</p>
        </div>
      </div>
      <div className="rm-split">
        <div>
          <h3 className="rm-display">{psychosomatic.title}</h3>
          <p className="rm-experience-meaning">{psychosomatic.meaning}</p>
        </div>
        <ul className="rm-experience-list" role="list">{psychosomatic.signs.map(text => <li key={text}>{text}</li>)}</ul>
      </div>
      <div className="rm-split">
        <h3 className="rm-display">{healing.title}</h3>
        <div>
          <ul className="rm-experience-list" role="list">{healing.steps.map(text => <li key={text}>{text}</li>)}</ul>
          <p className="rm-lead">{healing.closing}</p>
        </div>
      </div>
      <div className="rm-experience-letter rm-split">
        <div>
          <h3 className="rm-display">{letter.title}</h3>
          <Flower/>
        </div>
        <div className="rm-prose">
          <p className="rm-lead">{letter.greeting}</p>
          {letter.paragraphs.map(text => <p key={text}>{text}</p>)}
          <p className="rm-lead">{letter.closing}</p>
        </div>
      </div>
      <div className="rm-experience-close">
        <Prose paragraphs={caption.space}/>
        <div>
          <p className="rm-lead">{caption.care}</p>
          <p><strong>{caption.invitation}</strong></p>
          <a className="rm-btn rm-btn--solid" href="#sessions" onClick={toSessions}>{hero.buttons.startJourney}</a>
          <p>{followStart}<a href={'https://instagram.com/' + instagram} target="_blank" rel="noopener">@{instagram}</a>{followEnd}</p>
        </div>
      </div>
    </Section>

    <Section labelledBy="welcome-title">
      <div className="rm-split">
        <Heading id="welcome-title" title={welcome.title}/>
        <div className="rm-prose">
          {welcome.paragraphs.map((text, index) =>
            <p key={text} className={index === welcome.paragraphs.length - 1 ? 'rm-lead' : undefined}>{text}</p>)}
        </div>
      </div>
    </Section>

    {/* Photo slot: the client's realistic (non-AI) photo of an Indian woman goes here once supplied (plan §3.1). */}
    <LinkBand tone="navy" href="/our-story#philosophy" label={philosophyBanner.button}/>

    <Section labelledBy="founder-title">
      <div className="rm-about">
        <FounderPortrait/>
        <div>
          <Heading id="founder-title" eyebrow="About Me" title={about.title} rule/>
          <p className="rm-lead">{greetingStart}<strong>{founder}</strong>{greetingEnd}<br/>{founderLine}</p>
          <Link className="rm-btn" href="/about">About Me</Link>
        </div>
      </div>
    </Section>

    <SessionOfferings/>

    <Section tone="tint" labelledBy="why-title">
      <div className="rm-split">
        <Heading id="why-title" eyebrow={whyRuhmaya.intro.title} title={whyRuhmaya.intro.subtitle}/>
        <div>
          <Prose paragraphs={whyRuhmaya.intro.paragraphs}/>
          <Link className="rm-btn" href="/our-story">{whyRuhmaya.intro.link}</Link>
        </div>
      </div>
    </Section>

    <Section labelledBy="how-we-work">
      <Heading id="how-we-work" eyebrow={journey.eyebrow} title={journey.title}/>
      <CardGrid items={journey.steps} numbered/>
      <Link className="rm-btn" href="/how-we-work">How we work</Link>
    </Section>

    <Section className="rm-section--ruled" labelledBy="faq-title">
      <div className="rm-split">
        <Heading id="faq-title" title={faq.title}><p className="rm-intro">{faq.intro}</p></Heading>
        <div>
          {/* Teaser: the first 3 FAQ items (plan §3.1). */}
          <FaqList items={faq.items.slice(0, 3)}/>
          <Link className="rm-btn" href="/faq">FAQs</Link>
        </div>
      </div>
    </Section>

    <CtaBand href="#sessions" onClick={toSessions}/>
  </div>;
}
