# Showroom AI Receptionist

Voice-based AI receptionist for the Rolls-Royce showroom supporting both browser WebSocket audio (`Gemini Live`) and Twilio phone calls (`<Gather>` + `<Say>`), backed by MongoDB Atlas and a React staff dashboard.

## Twilio Phone Call Setup

### 1. Environment Variables (`.env`)
Ensure these variables are set in `.env`:
```env
GEMINI_API_KEY=your_gemini_api_key
PORT=3000
MONGODB_URI=your_mongodb_uri
TWILIO_ACCOUNT_SID=your_twilio_account_sid
TWILIO_AUTH_TOKEN=your_twilio_auth_token
PUBLIC_BASE_URL=https://your-ngrok-subdomain.ngrok-free.app
```

### 2. Run Locally
Start the backend server and React dashboard:
```powershell
node src/server.js
npm --prefix frontend run dev
```

### 3. Expose Local Server with ngrok
In another terminal, tunnel port `3000`:
```powershell
ngrok http 3000
```
Copy the `https://...` forwarding URL into `PUBLIC_BASE_URL` in `.env` (no trailing slash) and restart `node src/server.js` so Twilio request signature validation matches the public URL.

### 4. Configure Twilio Phone Number Webhooks
In **Twilio Console -> Phone Numbers -> Manage -> Active numbers -> (Your Number) -> Configure**:
- **Voice Configuration -> A call comes in**: `Webhook` -> `POST` `https://<your-ngrok-domain>/voice/incoming`
- **Call status changes** (under Voice Configuration): `POST` `https://<your-ngrok-domain>/voice/status`
- Save configuration.

> **Twilio Trial Notes:** Trial accounts limit calls to 10 minutes max per call (75 minutes total), play a trial announcement before connecting, and only allow calls involving verified caller numbers (add your Jio / mobile number under **Verified Caller IDs**).

## Phone Call Test Checklist
- [ ] Verify your calling phone number under **Twilio Console -> Verified Caller IDs**.
- [ ] Start `node src/server.js`, `npm --prefix frontend run dev`, and `ngrok http 3000`; confirm `PUBLIC_BASE_URL` in `.env` matches the active ngrok HTTPS URL.
- [ ] Call your Twilio number (or forward your Jio number to it) from the verified phone.
- [ ] Confirm you hear the trial message followed by the showroom greeting: *"Welcome to the Rolls-Royce showroom. How may I assist you today?"*
- [ ] Ask about a car in inventory (e.g., *"What is the price of the Rolls-Royce Ghost Black Badge?"*) and verify the AI speaks a short, plain-text answer from MongoDB.
- [ ] Request a callback or private viewing (e.g., *"Book a private viewing for Ghost Black Badge under Rahul, phone 9876543210"*), let the AI confirm `saveLead`, and then stay silent twice or hang up to test silence handling / call end.
- [ ] Open `http://localhost:5173/leads` (and inspect MongoDB `leads` and `calllogs` collections) to confirm both the captured lead and the full phone call transcript appear in the dashboard.
