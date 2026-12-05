import express, { Router } from 'express';
import mongoose from 'mongoose';
import { CallLog } from '../models/CallLog.js';
import {
  endVoiceSession,
  handleVoiceTurn,
  incrementNoSpeech,
  recordReceptionistLine,
} from '../voice/aiBridge.js';
import {
  createStreamToken,
  finalizeMediaStreamCallLog,
} from '../voice/mediaStream.js';
import {
  buildGoodbyeTwiml,
  buildReplyTwiml,
  buildRetryTwiml,
  buildStreamTwiml,
  validateTwilioRequest,
} from '../voice/twilioAdapter.js';

const router = Router();

const NO_SPEECH_RETRY =
  'I did not catch that. Could you please tell me which vehicle model or service you are looking for?';
const NO_SPEECH_GOODBYE =
  'I still could not hear anything. Thank you for calling the showroom. Goodbye.';
const ERROR_FALLBACK =
  'I am sorry, I ran into a temporary issue checking that. Please say that again.';

router.use(express.urlencoded({ extended: false }));

function buildStreamTwiMlResponse(req, res, direction) {
  const callSid = req.body?.CallSid;

  try {
    const publicBaseUrl = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
    const streamUrl = `${publicBaseUrl.replace(/^http/i, 'ws')}/voice/stream`;
    const streamToken = createStreamToken(callSid);

    if (callSid && mongoose.connection.readyState === 1) {
      const update = {
        callId: callSid,
        direction,
        status: 'in-progress',
      };
      if (req.body?.To) update.to = String(req.body.To);
      if (req.body?.From) update.from = String(req.body.From);
      void CallLog.updateOne(
        { callId: callSid },
        { $set: update },
        { upsert: true },
      ).catch((err) => console.warn('[Voice] CallLog upsert failed:', err.message));
    }

    return res
      .type('text/xml')
      .send(buildStreamTwiml({ streamUrl, callSid, streamToken, direction }));
  } catch (err) {
    console.error(`[Voice] /${direction} error:`, err.message);
    return res
      .type('text/xml')
      .send(
        buildGoodbyeTwiml(
          'Sorry, our phone receptionist is temporarily unavailable. Please try again shortly.',
        ),
      );
  }
}

router.post('/incoming', validateTwilioRequest, (req, res) => {
  return buildStreamTwiMlResponse(req, res, 'inbound');
});

router.post('/outgoing-answer', validateTwilioRequest, (req, res) => {
  return buildStreamTwiMlResponse(req, res, 'outgoing');
});

router.post('/respond', validateTwilioRequest, async (req, res) => {
  const callSid = req.body?.CallSid;
  const speechResult = String(req.body?.SpeechResult || '').trim();

  if (!speechResult) {
    const misses = incrementNoSpeech(callSid);
    if (misses >= 2) {
      recordReceptionistLine(callSid, NO_SPEECH_GOODBYE);
      await endVoiceSession(callSid, undefined, { clear: false });
      return res.type('text/xml').send(buildGoodbyeTwiml(NO_SPEECH_GOODBYE));
    }

    recordReceptionistLine(callSid, NO_SPEECH_RETRY);
    return res.type('text/xml').send(buildRetryTwiml(NO_SPEECH_RETRY));
  }

  try {
    const reply = await handleVoiceTurn(callSid, speechResult);
    return res.type('text/xml').send(buildReplyTwiml(reply));
  } catch (err) {
    console.error('[Voice] /respond error:', err.message);
    recordReceptionistLine(callSid, ERROR_FALLBACK);
    return res.type('text/xml').send(buildRetryTwiml(ERROR_FALLBACK));
  }
});

router.post('/status', validateTwilioRequest, async (req, res) => {
  const callSid = req.body?.CallSid;
  const callStatus = String(req.body?.CallStatus || '').toLowerCase();
  const callDuration = req.body?.CallDuration;

  const terminalStatuses = new Set([
    'completed',
    'canceled',
    'failed',
    'busy',
    'no-answer',
  ]);

  if (callSid && mongoose.connection.readyState === 1 && callStatus) {
    const update = {
      callId: callSid,
      status: callStatus,
    };
    if (req.body?.To) update.to = String(req.body.To);
    if (req.body?.From) update.from = String(req.body.From);
    if (callDuration !== undefined && Number.isFinite(Number(callDuration))) {
      update.duration = Math.max(0, Math.round(Number(callDuration)));
    }
    if (
      terminalStatuses.has(callStatus) &&
      !req.body?.CallDuration
    ) {
      update.summary = `Call ${callStatus}`;
    }

    await CallLog.updateOne(
      { callId: callSid },
      { $set: update },
      { upsert: true },
    ).catch((err) => console.warn('[Voice] Status CallLog update failed:', err.message));
  }

  if (terminalStatuses.has(callStatus) || !callStatus) {
    await Promise.all([
      finalizeMediaStreamCallLog(callSid, callDuration, { clear: true }),
      endVoiceSession(callSid, callDuration, { clear: true }),
    ]);
  }

  return res.sendStatus(204);
});

export default router;
