/* eslint-disable @next/next/no-img-element -- Render the captured asset sizes directly. */

import { BackgroundVideo, BackToTop, CookieNotice, Header, Icon, NewsletterForm, PageMotion, Reviews, ScienceCard } from "./components";
import { booking, experiences, packages } from "./content";

export default function Home() {
  return (
    <>
      <Header />
      <main id="content" tabIndex={-1}>
        <section className="hero section-pad" aria-label="Frequency Lab">
          <BackgroundVideo name="frequency-lab" />
          <img className="hero-logo" src="/media/hero-logo.png" alt="Frequency Lab" width={800} height={547} fetchPriority="high" data-motion="rise" />
        </section>
        <p className="session-strip">Session times – <a href={booking}>Book Here</a></p>

        <section className="intro section-pad">
          <div className="content-width">
            <h1 className="section-heading">Australia’s <strong className="gold">first</strong> <strong>immersive</strong> <strong>sound medicine</strong> studio</h1>
            <div className="intro-copy">
              <p>At Frequency Lab, we bring together the science of sound, vibration, and light to create a transformative experience for both mind and body. Our approach is grounded in neuroscience and frequency research, designed to optimise wellbeing, focus, and inner balance.</p>
              <p>Our studio integrates advanced technologies such as <strong>sonic waterbeds</strong>, which translate sound frequencies into full-body vibrations, and <strong>light meditation systems </strong>that stimulate the pineal gland, supporting brainwave entrainment and expanded states of consciousness. Combined with carefully tuned soundscapes and live instrumentation, each session is engineered to promote deep nervous system regulation, clarity of thought, and measurable shifts in wellbeing. Led by a team of trained sound facilitators, sessions fuse ancient instruments—such as gongs, didgeridoo, and crystal bowls—with nature sounds and modern electronic frequencies. This synergy of tradition and technology ensures no two experiences are the same, while each one delivers targeted effects supported by sound science.</p>
              <h2>At Frequency Lab, you are stepping into the future of wellness: a space where frequency, technology, and human intention converge to activate new dimensions of health and consciousness.</h2>
            </div>
          </div>
        </section>
        <section className="science section-pad" aria-label="Light, sound and vibration">
          <div className="content-width tile-grid">{experiences.map((experience) => <ScienceCard key={experience.title} experience={experience} />)}</div>
        </section>

        <section className="instrument-banner section-pad" data-motion="reveal">
          <BackgroundVideo name="instruments" />
          <h2 className="section-heading">Achieve a harmonious balance of mind, body, and spirit through the synergy of light, sound, and vibration.</h2>
        </section>

        <section className="packages section-pad" aria-labelledby="packages-title">
          <div className="content-width">
            <h2 id="packages-title" className="section-heading">frequency <strong className="gold">lab</strong> <strong>packages</strong></h2>
            <div className="tile-grid">
              {packages.map(({ image, extension, alt, label, href }) => (
                <article className="package-card" key={image}>
                  <img src={`/media/${image}-400.${extension}`} srcSet={`/media/${image}-400.${extension} 400w, /media/${image}.${extension} 800w`} sizes="(max-width: 900px) calc(100vw - 60px), 400px" alt={alt} width={400} height={400} loading="lazy" />
                  <a href={href} className="outline-button package-button">{label}<Icon kind="awesome">{"\uf061"}</Icon></a>
                </article>
              ))}
            </div>
          </div>
        </section>
        <section className="newsletter section-pad">
          <div className="newsletter-panel content-width" data-motion="rise">
            <div className="newsletter-copy">
              <h2 className="section-heading">Join the<br /><span>frequency <strong>lab</strong></span> community</h2>
              <p>Get the latest news, updates and offers from our studio delivered to your inbox.</p>
            </div>
            <NewsletterForm />
          </div>
        </section>
        <div className="studio-video section-pad" data-motion="rise">
          <iframe title="Frequency Lab studio video" src="https://www.youtube.com/embed/ZRHhrCWzEUY?autoplay=0&enablejsapi=1&wmode=opaque" width={500} height={281} allow="autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen loading="lazy" />
        </div>
        <section className="studio-banner section-pad" data-motion="reveal">
          <h2 className="section-heading">Transcend the physical body and unite with light, sound and vibration.</h2>
        </section>
        <Reviews />
        <div className="closing-image"><img src="/media/light-sound-vibration.jpg" alt="Light, sound, vibration" width={2000} height={572} loading="lazy" /></div>
      </main>
      <footer className="site-footer section-pad">
        <p>© 2024 - 2023Frequency Lab • All Rights Reserved • Website by <a href="https://pebblesink.com.au">Pebbles Ink</a></p>
      </footer>
      <BackToTop />
      <CookieNotice />
      <PageMotion />
    </>
  );
}
