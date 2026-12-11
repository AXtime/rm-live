// SPDX-License-Identifier: AGPL-3.0-only
// The parts of web-push (MPL-2.0, no types of its own) that server/src/push/ uses.
declare module 'web-push' {
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function generateRequestDetails(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string | Buffer,
    options: {
      vapidDetails: { subject: string; publicKey: string; privateKey: string };
      TTL?: number;
      urgency?: 'very-low' | 'low' | 'normal' | 'high';
      topic?: string;
    },
  ): { method: string; headers: Record<string, string | number>; body: Buffer; endpoint: string };
}
