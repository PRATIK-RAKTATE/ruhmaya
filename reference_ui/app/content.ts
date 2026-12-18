const site = "https://frequencylab.com.au";

export function destination(path: string) {
  return `${site}/${path}/`;
}

export const booking = destination("bookings-sign-up");
export const privacy = destination("privacy-policy");

type Link = { label: string; href: string; children?: Link[] };

export const navigation: Link[] = [
  { label: "HOME", href: "/" },
  {
    label: "SESSIONS", href: destination("bookings-the-frequency-lab-sessions"),
    children: [
      { label: "DAILY SESSIONS", href: destination("daily-sessions-sound-medicine-sydney") },
      { label: "PRIVATE GROUP SESSIONS", href: destination("frequency-lab-private-group-sessions") },
      { label: "CORPORATE SESSIONS", href: destination("frequency-lab-corporate-sessions") },
      { label: "PACKAGES", href: destination("frequency-lab-packages") },
      { label: "SIGN IN TO ACCOUNT", href: "https://bookeo.com/frequencylab/customer" },
    ],
  },
  { label: "GIFT VOUCHERS", href: destination("gift-vouchers-frequency-lab") },
  {
    label: "WHAT IS FREQUENCY LAB?", href: destination("about-frequency-lab"),
    children: [
      { label: "ABOUT US", href: destination("about-frequency-lab") },
      { label: "FACILITATORS", href: destination("facilitators") },
      { label: "MEDIA & TESTIMONIALS", href: destination("what-people-are-saying-about-frequency-lab-testimonials-media") },
    ],
  },
  { label: "CONTACT US", href: destination("contact-frequency-lab") },
];

export const experiences = [
  {
    title: "Light",
    subtitle: "Light Meditation Technology",
    description: "Our light meditation experiences invite you into a world behind closed eyes—where waves of colour, intricate fractals, and flowing geometry appear as if painted by light itself. These immersive journeys guide your awareness into expanded states of consciousness, opening pathways for creativity, deep meditation, and moments of profound clarity.",
    science: "This technology works by stimulating the pineal region of the brain with specific light frequencies, inducing visual phenomena and gently guiding the brain into superconscious states. Research shows this supports brainwave entrainment, enhances meditative depth, and creates the conditions for restorative healing and heightened insight.",
  },
  {
    title: "Sound",
    subtitle: "Immersive Sound Journeys",
    description: "Feel yourself carried by waves of sound as ancient instruments played live and modern frequencies weave together to create a deeply immersive experience. The resonance of gongs, crystal bowls, and didgeridoo merges with layered electronic soundscapes, allowing you to drop into a state of deep rest, renewal, and expanded awareness. No two sessions are ever the same—each one is a unique exploration of frequency that meets you exactly where you are.",
    science: "Sound at Frequency Lab is designed using principles of frequency and vibration science. Instruments and electronic tones are tuned to entrain brainwaves, harmonise the nervous system, and promote coherence in mind and body. Research shows sound therapy can reduce stress, regulate the vagus nerve, support emotional processing, and induce meditative states that optimise both mental and physical wellbeing.",
  },
  {
    title: "Vibration",
    subtitle: "Sonic Waterbeds",
    description: "Lie back and feel sound move through you—not just around you. Our custom-designed sonic waterbeds turn music and frequencies into gentle waves of vibration that flow through your entire body. It’s an experience that dissolves tension, restores balance, and leaves you with a profound sense of calm and renewal.",
    science: "Each bed is fitted with built-in vibrational speakers that translate sound into low-frequency waves, directly transmitted through the body. Research shows this form of vibroacoustic therapy can relax the nervous system, enhance blood circulation, reduce muscle tension, and support overall physical and emotional wellbeing.",
  },
];

export const packages = [
  { image: "daily", extension: "jpg", alt: "FL-daily-sessions", label: "Book Session", href: navigation[1].href },
  { image: "packages", extension: "png", alt: "FL-prepaid-packages", label: "Book Packages", href: destination("frequency-lab-packages") },
  { image: "gift", extension: "png", alt: "Gift vouchers", label: "Purchase Gift Vouchers", href: navigation[2].href },
];
