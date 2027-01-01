type LegalSection = { readonly title: string; readonly paragraphs?: readonly string[]; readonly items?: readonly string[] };
export type LegalDocument = {
  readonly title: string; readonly updated: string; readonly intro: string; readonly sections: readonly LegalSection[];
};

const updated = 'Last updated: 23 December 2026';

export const privacy: LegalDocument = {
  title: 'Privacy Policy',
  updated,
  intro: 'How RUHMAYA collects, uses and protects your information when you use ruhmaya.life and our sessions.',
  sections: [
    { title: 'Information we collect', paragraphs: ['We collect only what you give us or what is needed to provide a service. Depending on the features you use, this can include:'], items: [
      'Enquiries: your name, contact details, interest and message.',
      'Accounts: your email address and a protected (hashed) form of your password.',
      'Client Onboarding Form: your name, age, occupation, contact details and your answers about your concerns, emotions, wellbeing and goals. Some of this is sensitive, so share only what you are comfortable with.',
      'Bookings and payments: the service, appointment time, payment status and the payment receipt you upload. We do not ask for your card number, UPI PIN or bank password.',
      'Session material: messages, notes and follow-ups, and recordings where recording is used with your consent.',
      'Technical information: basic request and security information, such as IP address, used to run and protect the site.',
    ] },
    { title: 'How we use it', items: [
      'To answer enquiries and provide, schedule and prepare for sessions.',
      'To check payments and send booking confirmations, meeting links and reminders.',
      'To keep client records and provide the features you choose to use.',
      'To keep the website secure and meet legal obligations.',
    ], paragraphs: ['We do not sell your personal information or use it for advertising.'] },
    { title: 'Google services', paragraphs: [
      'RUHMAYA uses its own Google account to check availability, create Google Calendar events and Google Meet links, and send booking emails through Gmail. You do not need a Google account to book.',
      'If you choose to link your Google account, we receive basic profile information, including your Google account identifier and name. We use it only to recognise you in your RUHMAYA sessions. We do not get access to your Gmail or your calendar. You can remove our access at any time in your Google Account settings.',
      'RUHMAYA’s use and transfer of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements.',
    ] },
    { title: 'Who we share it with', paragraphs: ['Your information is available to the RUHMAYA owner and, where relevant, the instructor assigned to you. We also use service providers that process information for us:'], items: [
      'Hosting, database and file storage providers, including Cloudflare.',
      'Google, for calendar events, meetings and email.',
      'AI service providers, including OpenRouter, when an AI-assisted feature is used. The content needed for that feature is sent to them.',
    ] },
    { title: 'How long we keep it', items: [
      'Enquiries and onboarding forms are set to be deleted from our website records after 30 days.',
      'Payment receipt files are set to be deleted 180 days after they are reviewed.',
      'Account, booking and session records are kept while needed to provide services, keep business records or meet legal obligations.',
      'Emails and calendar events may remain in our Google account for longer.',
    ] },
    { title: 'Cookies', paragraphs: ['We use cookies and browser storage that are needed for sign-in, security and remembering your progress. We do not use advertising cookies.'] },
    { title: 'Security', paragraphs: ['We use measures such as encrypted connections, private file storage and restricted staff access. No online service can be guaranteed to be completely secure.'] },
    { title: 'Your choices', paragraphs: ['You can ask to see, correct or delete your information, or withdraw a consent you gave. We may need to confirm your identity, and may need to keep some records where the law requires it.'] },
    { title: 'Changes to this policy', paragraphs: ['If we change this policy, we will publish the new version here and update the date above.'] },
  ],
};

export const terms: LegalDocument = {
  title: 'Terms of Service',
  updated,
  intro: 'The terms that apply when you use ruhmaya.life or book a RUHMAYA session.',
  sections: [
    { title: 'Using RUHMAYA', paragraphs: ['By using this website or booking a session, you agree to these terms. If you do not agree, please do not use the website or book a session.'] },
    { title: 'Not medical care', paragraphs: [
      'RUHMAYA offers emotional wellness and personal growth support. Sessions and website content are not a substitute for professional medical or mental health diagnosis or treatment.',
      'RUHMAYA is not an emergency service. If you or someone else may be in danger, contact your local emergency services immediately.',
    ] },
    { title: 'Your account', paragraphs: ['Give accurate information, keep your password private and tell us if you think someone else has used your account.'] },
    { title: 'Bookings and payments', items: [
      'Prices are shown before you book.',
      'A selected time is held for a limited period while payment is pending.',
      'A booking is confirmed only after we have verified your payment and sent a confirmation.',
      'If a time is no longer available after you pay, we will contact you to resolve it.',
      'Upload only genuine receipts for your own booking.',
    ] },
    { title: 'Online sessions', paragraphs: ['Online sessions use Google Meet. Meeting links are for the people booked into the session, so please do not share them. Do not record a session without the agreement of everyone in it.'] },
    { title: 'AI-assisted features', paragraphs: ['Some features may use AI. AI responses can be incomplete or wrong, and should not be relied on for medical, legal or emergency decisions.'] },
    { title: 'Acceptable use', paragraphs: ['Do not misuse the website, try to access another person’s information, disrupt the service, or upload unlawful or harmful content. We may restrict access where this happens.'] },
    { title: 'Our content', paragraphs: ['The RUHMAYA name, website content, frameworks and session material belong to RUHMAYA or are used with permission. They are for your personal use and may not be copied or sold without our permission.'] },
    { title: 'Availability and responsibility', paragraphs: ['We aim to keep the website accurate and available, but cannot promise it will always be uninterrupted or error-free. We do not guarantee particular personal results. Nothing in these terms limits rights or responsibilities that cannot be limited by law.'] },
    { title: 'Changes to these terms', paragraphs: ['If we change these terms, we will publish the new version here and update the date above.'] },
  ],
};
