/** web-push 4 ships without types, and the separate type package still describes version 3. Only what push.ts uses. */
declare module 'web-push' {
  export function generateRequestDetails(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: {
      vapidDetails: { subject: string; publicKey: string; privateKey: string };
      TTL: number;
      urgency: 'very-low' | 'low' | 'normal' | 'high';
    },
  ): { method: string; headers: Record<string, string | number>; body: Buffer; endpoint: string };
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
}
