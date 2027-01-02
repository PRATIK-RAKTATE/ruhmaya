/** Small line drawings shared by the public pages. All decorative: the text beside them carries the meaning. */

export function Lotus() {
  return <svg className="rm-lotus" viewBox="0 0 64 40" width="64" height="40" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4">
    <path d="M32 4c6 7 6 21 0 32-6-11-6-25 0-32Z"/>
    <path d="M32 36c-3-10-10-17-19-19 0 10 8 18 19 19Z"/>
    <path d="M32 36c3-10 10-17 19-19 0 10-8 18-19 19Z"/>
    <path d="M32 36C24 32 12 30 4 32c6 4 18 6 28 4Z"/>
    <path d="M32 36c8-4 20-6 28-4-6 4-18 6-28 4Z"/>
  </svg>;
}

/** The double gold ring and star from the RUHMAYA logo. */
export function Ring() {
  return <svg className="rm-ring" viewBox="0 0 400 400" aria-hidden="true" fill="none" stroke="currentColor">
    <circle cx="200" cy="204" r="190" pathLength="1" strokeWidth="1.6"/>
    <circle cx="203" cy="200" r="186" pathLength="1" strokeWidth=".8"/>
    <path d="M200 0c1.500 9 4 11.500 13 13-9 1.500-11.500 4-13 13-1.500-9-4-11.500-13-13 9-1.500 11.500-4 13-13Z" fill="currentColor" stroke="none"/>
  </svg>;
}

/** The eight-petal flower from the client's Instagram post. */
export function Flower() {
  return <svg className="rm-flower" viewBox="-50 -50 100 100" width="96" height="96" aria-hidden="true" fill="currentColor">
    {[0, 45, 90, 135, 180, 225, 270, 315].map(angle =>
      <path key={angle} d="M0-3C-5-14-8-25-7-36-6-45-3-49 0-49S6-45 7-36C8-25 5-14 0-3Z" transform={`rotate(${angle})`}/>)}
  </svg>;
}

export function Chevron() {
  return <svg className="rm-chevron" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="m9 5 7 7-7 7"/></svg>;
}
