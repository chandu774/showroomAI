import crypto from 'node:crypto';
import twilio from 'twilio';
import { CallLog } from '../models/CallLog.js';
import { finalizeMediaStreamCallLog } from './mediaStream.js';

const E164_REGEX = /^\+[1-9]\d{6,14}$/;
const CALL_SID_REGEX = /^CA[0-9a-f]{32}$/i;
const ACTIVE_STATUSES = new Set(['queued', 'initiated', 'ringing', 'in-progress']);
const TERMINAL_STATUSES = new Set([
  'completed',
  'busy',
  'no-answer',
  'failed',
  'canceled',
]);

const COOLDOWN_MS = 15_000;
const MAX_CALLS_PER_HOUR = 20;

const lastCallByNumber = new Map();
const hourlyCallTimestamps = [];

export function isValidE164(phoneNumber) {
  return E164_REGEX.test(String(phoneNumber || '').trim());
}

export function isValidCallSid(callSid) {
  return CALL_SID_REGEX.test(String(callSid || '').trim());
}

/**
 * Middleware protecting outgoing call control endpoints using STAFF_API_KEY.
 */
export function requireStaffAuth(req, res, next) {
  const configuredKey = process.env.STAFF_API_KEY;
  if (!configuredKey) {
    return res.status(500).json({
      error: 'STAFF_API_KEY is not configured on the server.',
    });
  }

  const headerKey =
    req.get('x-staff-key') ||
    (req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();

  if (
    !headerKey ||
    headerKey.length !== configuredKey.length ||
    !crypto.timingSafeEqual(Buffer.from(headerKey), Buffer.from(configuredKey))
  ) {
    return res.status(401).json({
      error: 'Unauthorized. Valid staff access key is required.',
    });
  }

  return next();
}

function getTwilioConfig() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_PHONE_NUMBER;
  const publicBaseUrl = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');

  if (
    !accountSid ||
    !authToken ||
    accountSid === 'your_twilio_account_sid_here' ||
    authToken === 'your_twilio_auth_token_here'
  ) {
    throw new Error('Twilio credentials are not configured.');
  }

  if (
    !publicBaseUrl ||
    !publicBaseUrl.startsWith('https://') ||
    publicBaseUrl.includes('your-ngrok-subdomain')
  ) {
    throw new Error(
      'PUBLIC_BASE_URL must be configured as an active HTTPS tunnel URL.',
    );
  }

  return {
    client: twilio(accountSid, authToken),
    fromNumber,
    publicBaseUrl,
  };
}

/**
 * Validate destination, enforce duplicate/rate safeguards, and initiate a Twilio outgoing call.
 */
export async function initiateOutgoingCall(rawPhoneNumber) {
  const to = String(rawPhoneNumber || '').trim();
  if (!isValidE164(to)) {
    const err = new Error(
      'Invalid phone number. Use E.164 format with country code, e.g. +919876543210.',
    );
    err.statusCode = 400;
    throw err;
  }

  const { client, fromNumber, publicBaseUrl } = getTwilioConfig();
  let callerId = fromNumber;

  if (!callerId) {
    const numbers = await client.incomingPhoneNumbers.list({ limit: 1 });
    callerId = numbers[0]?.phoneNumber || '';
  }

  if (!isValidE164(callerId)) {
    const err = new Error(
      'TWILIO_PHONE_NUMBER is missing or invalid on the server.',
    );
    err.statusCode = 500;
    throw err;
  }

  if (to === callerId) {
    const err = new Error('Destination number cannot be the same as the Twilio caller ID.');
    err.statusCode = 400;
    throw err;
  }

  const now = Date.now();
  while (hourlyCallTimestamps.length > 0 && now - hourlyCallTimestamps[0] > 3_600_000) {
    hourlyCallTimestamps.shift();
  }
  if (hourlyCallTimestamps.length >= MAX_CALLS_PER_HOUR) {
    const err = new Error('Hourly outgoing call limit reached. Please try again later.');
    err.statusCode = 429;
    throw err;
  }

  const lastAt = lastCallByNumber.get(to);
  if (lastAt && now - lastAt < COOLDOWN_MS) {
    const err = new Error('Please wait a few seconds before calling the same number again.');
    err.statusCode = 429;
    throw err;
  }

  const existingActive = await CallLog.findOne({
    direction: 'outgoing',
    to,
    status: { $in: [...ACTIVE_STATUSES] },
  }).lean();

  if (existingActive) {
    const err = new Error(`A call to ${to} is already active (${existingActive.status}).`);
    err.statusCode = 409;
    throw err;
  }

  lastCallByNumber.set(to, now);
  hourlyCallTimestamps.push(now);

  try {
    const call = await client.calls.create({
      to,
      from: callerId,
      url: `${publicBaseUrl}/voice/outgoing-answer`,
      method: 'POST',
      statusCallback: `${publicBaseUrl}/voice/status`,
      statusCallbackMethod: 'POST',
      statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
    });

    await CallLog.updateOne(
      { callId: call.sid },
      {
        $set: {
          callId: call.sid,
          direction: 'outgoing',
          to,
          from: callerId,
          status: call.status || 'queued',
          summary: `Outgoing call to ${to}`,
        },
      },
      { upsert: true },
    );

    return {
      callSid: call.sid,
      status: call.status || 'queued',
      to,
      from: callerId,
    };
  } catch (err) {
    // Allow immediate retry if Twilio rejected call creation (e.g. unverified number)
    lastCallByNumber.delete(to);
    const wrapped = new Error(err.message || 'Twilio failed to initiate the call.');
    wrapped.statusCode = err.status && err.status >= 400 && err.status < 500 ? 400 : 502;
    throw wrapped;
  }
}

/**
 * Terminate an active Twilio call and update CallLog.
 */
export async function terminateOutgoingCall(callSid) {
  const sid = String(callSid || '').trim();
  if (!isValidCallSid(sid)) {
    const err = new Error('Invalid Twilio Call SID.');
    err.statusCode = 400;
    throw err;
  }

  const { client } = getTwilioConfig();
  const updated = await client.calls(sid).update({ status: 'completed' });
  const finalStatus = updated.status || 'completed';

  await CallLog.updateOne(
    { callId: sid },
    {
      $set: {
        status: finalStatus,
        ...(updated.duration !== undefined && updated.duration !== null
          ? { duration: Math.max(0, Math.round(Number(updated.duration) || 0)) }
          : {}),
      },
    },
  );

  await finalizeMediaStreamCallLog(sid, updated.duration, { clear: true });

  return {
    callSid: sid,
    status: finalStatus,
  };
}

/**
 * Fetch current call status/details from MongoDB and sync with Twilio if still active.
 */
export async function getCallStatusRecord(callSid) {
  const sid = String(callSid || '').trim();
  if (!isValidCallSid(sid)) {
    const err = new Error('Invalid Twilio Call SID.');
    err.statusCode = 400;
    throw err;
  }

  let record = await CallLog.findOne({ callId: sid }).lean();
  if (!record) {
    return null;
  }

  if (!TERMINAL_STATUSES.has(String(record.status || '').toLowerCase())) {
    try {
      const { client } = getTwilioConfig();
      const liveCall = await client.calls(sid).fetch();
      const liveStatus = String(liveCall.status || record.status).toLowerCase();
      const liveDuration =
        liveCall.duration !== undefined && liveCall.duration !== null
          ? Math.max(0, Math.round(Number(liveCall.duration) || 0))
          : record.duration;

      record = await CallLog.findOneAndUpdate(
        { callId: sid },
        {
          $set: {
            status: liveStatus,
            duration: liveDuration,
          },
        },
        { new: true },
      ).lean();
    } catch {
      // Return latest stored record if Twilio fetch is transiently unavailable.
    }
  }

  return record;
}
