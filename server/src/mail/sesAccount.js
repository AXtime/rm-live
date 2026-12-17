// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What SES says about the sending account (L27), for the site admin's Mail tab.
 * @typedef {object} SesAccount
 * @property {boolean} productionAccess False while in the sandbox: only verified addresses get mail.
 * @property {boolean} sendingEnabled
 * @property {number | null} max24HourSend
 * @property {number | null} sentLast24Hours
 * @property {number | null} maxSendRate Per second.
 * @property {string | null} enforcementStatus HEALTHY, PROBATION or SHUTDOWN.
 */

/**
 * Ask SES (v2 GetAccount). Needs `ses:GetAccount` in the sending user's policy. The SDK is loaded
 * on first use, as the mailer does.
 * @param {string} region
 * @returns {Promise<SesAccount>}
 */
export async function getSesAccount(region) {
  const { SESv2Client, GetAccountCommand } = await import('@aws-sdk/client-sesv2');
  const out = await new SESv2Client({ region }).send(new GetAccountCommand({}));
  return {
    productionAccess: out.ProductionAccessEnabled === true,
    sendingEnabled: out.SendingEnabled === true,
    max24HourSend: out.SendQuota?.Max24HourSend ?? null,
    sentLast24Hours: out.SendQuota?.SentLast24Hours ?? null,
    maxSendRate: out.SendQuota?.MaxSendRate ?? null,
    enforcementStatus: out.EnforcementStatus ?? null,
  };
}
