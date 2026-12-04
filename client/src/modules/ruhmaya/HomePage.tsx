import { Link } from './navigation.js';
import { paths } from './routes.js';
import { ActionLink } from './ui.js';
import './home.css';

const values = [
  ['Awareness', 'Notice what is happening without rushing to judge or fix it.'],
  ['Self-compassion', 'Meet learning edges with honesty and kindness.'],
  ['Intentional choice', 'Choose the next useful step, even when it is small.']
];

const steps = [
  ['Notice', 'Recognise the pattern, moment or feeling that needs attention.'],
  ['Name', 'Put words to the emotion, need, belief or expectation.'],
  ['Pause', 'Create space before reacting automatically.'],
  ['Choose', 'Identify a response that reflects your values and needs.'],
  ['Reflect', 'Notice what you learned and what to practise next.']
];

const foundations = [
  ['Understand your patterns', 'Notice recurring experiences, emotional triggers and learned beliefs about yourself.'],
  ['Reconnect with your needs', 'Make room for your feelings, values, boundaries and voice without judging yourself for having them.'],
  ['Choose a new response', 'Practise a pause, make a conscious choice and build evidence of self-trust.']
];

const concepts = [
  ['Emotional Awareness', 'Recognise emotions, name feelings and get curious about the needs beneath them.',
    'At the end of the day, ask which feeling visited most often and what it might be signalling.'],
  ['Mindful Living', 'Bring your attention back to the present moment.',
    'Do one ordinary activity without multitasking for two minutes.'],
  ['Healthy Boundaries', 'Communicate limits respectfully and make room for your own needs.',
    'Complete the sentence “One thing I need more clarity around is…”'],
  ['Values & Purpose', 'Identify what matters to you and let it guide everyday decisions.',
    'Name three values you want to experience more often, such as honesty, creativity, connection or courage.'],
  ['Everyday Growth', 'Bring reflection into daily life through small, achievable actions.',
    'Choose one realistic action that supports the person you want to become.']
];

export function HomePage() {
  return <div className="rm-home">
    <section className="rm-home-hero" aria-labelledby="home-title">
      <div className="rm-page rm-home-wrap">
        <h1 id="home-title">Come Back<br/> to Yourself</h1>
        <p>There is more to you than the roles you play, the patterns you repeat, and the expectations you carry.
          RUHMAYA helps you pause, understand your inner world, and choose how you want to move forward.</p>
        <div className="rm-actions">
          <ActionLink href={paths.services}>Start your Healing Journey with Ruhmaya</ActionLink>
          <ActionLink href="#how-we-work" tone="secondary">How we work</ActionLink>
        </div>
        <div className="rm-home-links">
          <Link href={paths.reflect}>Reflection Room</Link>
          <Link href={paths.enquiry}>Send an enquiry</Link>
        </div>
      </div>
    </section>

    <div className="rm-page rm-home-wrap">
      <section className="rm-home-split" aria-labelledby="home-philosophy">
        <div className="rm-home-copy">
          <h2 id="home-philosophy">The Ruhmaya Philosophy</h2>
          <h3 className="rm-home-display">Meet yourself beyond the noise</h3>
          <p>Life teaches us how to perform, provide, achieve and keep going. Along the way, we can lose touch with
            what we feel, what we need and what we believe.</p>
          <p>RUHMAYA is a personal-development space for women to understand their inner patterns, reconnect with their
            own voice and make choices that feel aligned with who they are.</p>
          <p>Self-understanding creates room for more intentional living. Guided reflection, practical tools and small
            exercises help you build a more honest relationship with yourself, one moment at a time.</p>
        </div>
        <dl className="rm-home-values">
          {values.map(([name, detail]) => <div key={name}><dt>{name}</dt><dd>{detail}</dd></div>)}
        </dl>
      </section>

      <section className="rm-home-split rm-home-founder" aria-labelledby="home-founder">
        <div className="rm-home-copy">
          <h2 id="home-founder" className="rm-home-display">Snnehaa Johri</h2>
          <p>Founder of RUHMAYA</p>
        </div>
        <div className="rm-home-copy">
          <p>Snnehaa married at 19 and became a mother at 21 and again at 25. Living in a joint family taught her
            about relationships, adjustment, patience and strength.</p>
          <p>In her early thirties, vertigo, migraines, trigeminal neuralgia, varicose veins and stress sometimes kept
            her from travelling and joining family celebrations. She came to recognise how deeply the mind, emotions
            and body are connected. Those years led her to slow down, rebuild and rediscover herself.</p>
          <p>Through RUHMAYA, she hopes to help women find confidence and emotional freedom as they make room for
            healing, self-discovery and personal growth.</p>
        </div>
      </section>

      <section className="rm-home-split" aria-labelledby="home-story">
        <div className="rm-home-copy">
          <h2 id="home-story">Our Story</h2>
          <p className="rm-home-display">A journey back to yourself.</p>
        </div>
        <div className="rm-home-copy">
          <p>RUHMAYA was born from a simple belief: while we spend so much of our lives caring for others and meeting expectations,
            we must also learn to care for ourselves.</p>
          <p>My own journey through life, relationships, responsibilities and personal challenges helped me realise how easily a
            woman can lose touch with her own needs, confidence and dreams while trying to be everything for everyone.</p>
          <p>I began to understand that growth is not always about becoming someone new. Sometimes, it is about reconnecting with
            the person we have always been beneath the expectations, self-doubt and everyday pressures.</p>
          <p>That understanding became the heart of RUHMAYA.</p>
          <p>RUHMAYA is a space created to help women build greater self-awareness, emotional understanding, self-worth and
            healthier everyday habits. Through reflection, simple practices and mindful guidance, we encourage women to understand
            themselves better and make choices that feel more aligned with who they are.</p>
          <p>We believe that meaningful change does not have to happen all at once. It can begin with one honest realisation, one
            kinder thought, one healthy boundary or one small promise you keep to yourself.</p>
          <p>Because coming back to yourself is not about changing who you are. It is about learning to understand, value and
            nurture your inner true self.</p>
          <p className="rm-home-signature">RUHMAYA<br/>Come Back to Yourself<br/>By Snnehaa Johri.</p>
        </div>
      </section>

      <section className="rm-home-approach" aria-labelledby="how-we-work">
        <div className="rm-home-copy">
          <h2 id="how-we-work" tabIndex={-1}>How we work</h2>
          <h3 className="rm-home-display">From awareness to everyday action.</h3>
          <p>RUHMAYA translates self-discovery into clear, practical steps that can fit into real life.</p>
        </div>
        <ol className="rm-home-steps" role="list">
          {steps.map(([name, detail], index) => <li key={name}>
            <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
            <h4>{name}</h4>
            <p>{detail}</p>
          </li>)}
        </ol>
        <div className="rm-home-split rm-home-support">
          <div className="rm-home-copy">
            <h3>Who it may support</h3>
            <p>This approach is for women who want to understand themselves better, recognise recurring patterns, respond
              thoughtfully to emotional moments, strengthen boundaries or reconnect with their values. You can take each step
              at your own pace.</p>
            <div className="rm-actions"><ActionLink href={paths.services}>View offerings</ActionLink></div>
          </div>
          <div className="rm-home-copy">
            <h3>Three foundations</h3>
            <dl className="rm-home-foundations">
              {foundations.map(([name, detail]) => <div key={name}><dt>{name}</dt><dd>{detail}</dd></div>)}
            </dl>
          </div>
        </div>
        <section className="rm-home-concepts" aria-labelledby="home-concepts">
          <h3 id="home-concepts">Five concepts to practise</h3>
          <ul role="list">
            {concepts.map(([name, purpose, practice]) => <li key={name}>
              <h4>{name}</h4>
              <p>{purpose}</p>
              <p>{practice}</p>
            </li>)}
          </ul>
        </section>
      </section>
      <div className="rm-home-reminder">
        <p className="rm-home-display">You do not need to become someone else. You can come back to yourself.</p>
        <p>Begin with awareness, meet yourself with compassion and take the next step with intention.</p>
      </div>
    </div>
  </div>;
}
