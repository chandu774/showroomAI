import twilio from 'twilio';

const { VoiceResponse } = twilio.twiml;

const GATHER_OPTIONS = {
  input: ['speech'],
  action: '/voice/respond',
  method: 'POST',
  speechTimeout: 'auto',
  language: 'en-IN',
};

const SAY_OPTIONS = {
  language: 'en-IN',
};

/**
 * Express middleware that verifies incoming webhooks really come from Twilio.
 */
export function validateTwilioRequest(req, res, next) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const baseUrl = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');

  if (!authToken || !baseUrl || authToken === 'your_twilio_auth_token_here') {
    console.error(
      '[Twilio] TWILIO_AUTH_TOKEN or PUBLIC_BASE_URL is not configured.',
    );
    return res
      .status(500)
      .type('text/plain')
      .send('Twilio webhook configuration missing.');
  }

  const signature = req.get('x-twilio-signature') || '';
  const fullUrl = `${baseUrl}${req.originalUrl}`;
  const isValid = twilio.validateRequest(
    authToken,
    signature,
    fullUrl,
    req.body || {},
  );

  if (!isValid) {
    console.warn(`[Twilio] Rejected invalid signature for ${req.originalUrl}`);
    return res.status(403).type('text/plain').send('Invalid Twilio signature.');
  }

  return next();
}

function appendGatherWithSay(twiml, spokenText) {
  const gather = twiml.gather(GATHER_OPTIONS);
  gather.say(SAY_OPTIONS, spokenText);
  // If Twilio detects silence and skips the action URL, redirect to count no-speech turns.
  twiml.redirect({ method: 'POST' }, '/voice/respond');
  return twiml.toString();
}

export function buildGreetingTwiml(greetingText) {
  const twiml = new VoiceResponse();
  return appendGatherWithSay(twiml, greetingText);
}

export function buildReplyTwiml(replyText) {
  const twiml = new VoiceResponse();
  return appendGatherWithSay(twiml, replyText);
}

export function buildRetryTwiml(promptText) {
  const twiml = new VoiceResponse();
  return appendGatherWithSay(twiml, promptText);
}

export function buildGoodbyeTwiml(goodbyeText) {
  const twiml = new VoiceResponse();
  twiml.say(SAY_OPTIONS, goodbyeText);
  twiml.hangup();
  return twiml.toString();
}

export function buildStreamTwiml({
  streamUrl,
  callSid,
  streamToken,
  direction = 'inbound',
}) {
  const twiml = new VoiceResponse();
  const connect = twiml.connect();
  const stream = connect.stream({ url: streamUrl });
  if (callSid) {
    stream.parameter({ name: 'callSid', value: callSid });
  }
  if (streamToken) {
    stream.parameter({ name: 'streamToken', value: streamToken });
  }
  if (direction) {
    stream.parameter({ name: 'direction', value: direction });
  }
  return twiml.toString();
}
