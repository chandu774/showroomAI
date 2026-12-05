import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';

const API_BASE = 'http://localhost:3000/api';
const STAFF_KEY = import.meta.env.VITE_STAFF_API_KEY || '';

const COUNTRY_CODES = [
  { code: '+91', label: 'India (+91)' },
  { code: '+1', label: 'US / Canada (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: 'CUSTOM', label: 'Custom (+...)' },
];

const ACTIVE_STATUSES = new Set(['queued', 'initiated', 'ringing', 'in-progress']);

function mapStatusLabel(status) {
  switch (String(status || '').toLowerCase()) {
    case 'queued':
    case 'initiated':
      return 'Connecting';
    case 'ringing':
      return 'Ringing';
    case 'in-progress':
      return 'Connected';
    case 'completed':
    case 'canceled':
      return 'Ended';
    case 'busy':
      return 'Busy';
    case 'no-answer':
      return 'No Answer';
    case 'failed':
      return 'Failed';
    default:
      return 'Idle';
  }
}

function getStatusBadgeClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'in-progress' || s === 'completed') return 'badge-green';
  if (s === 'queued' || s === 'initiated' || s === 'ringing') return 'badge-amber';
  if (s === 'busy' || s === 'no-answer' || s === 'failed' || s === 'canceled') {
    return 'badge-red';
  }
  return 'badge-info';
}

function formatDuration(seconds) {
  const secs = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function OutgoingCalls() {
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [activeCall, setActiveCall] = useState(null);
  const [liveSeconds, setLiveSeconds] = useState(0);
  const [connectedAt, setConnectedAt] = useState(null);
  const [history, setHistory] = useState([]);
  const [expandedIds, setExpandedIds] = useState({});
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState('');

  const fullE164Number = useMemo(() => {
    const trimmed = phoneInput.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('+') || countryCode === 'CUSTOM') {
      return `+${trimmed.replace(/[^\d]/g, '')}`;
    }
    const digits = trimmed.replace(/\D/g, '').replace(/^0+/, '');
    return digits ? `${countryCode}${digits}` : '';
  }, [countryCode, phoneInput]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const { data } = await axios.get(`${API_BASE}/calls`);
      const outgoing = (data || []).filter((c) => c.direction === 'outgoing');
      setHistory(outgoing);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // Poll active call status from backend
  useEffect(() => {
    if (!activeCall?.callSid) return undefined;
    const currentStatus = String(activeCall.status || '').toLowerCase();
    if (!ACTIVE_STATUSES.has(currentStatus)) return undefined;

    const timer = setInterval(async () => {
      try {
        const { data } = await axios.get(
          `${API_BASE}/calls/${activeCall.callSid}/status`,
        );
        const nextStatus = String(data.status || '').toLowerCase();

        setActiveCall((prev) => {
          if (!prev || prev.callSid !== activeCall.callSid) return prev;
          return {
            ...prev,
            status: nextStatus,
            duration: data.duration ?? prev.duration,
          };
        });

        if (nextStatus === 'in-progress' && !connectedAt) {
          setConnectedAt(Date.now());
        }

        if (!ACTIVE_STATUSES.has(nextStatus)) {
          clearInterval(timer);
          void loadHistory();
        }
      } catch {
        // Keep polling transiently if a single status check fails.
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [activeCall?.callSid, activeCall?.status, connectedAt, loadHistory]);

  // Live duration ticker while connected
  useEffect(() => {
    if (activeCall?.status !== 'in-progress' || !connectedAt) return undefined;
    const ticker = setInterval(() => {
      setLiveSeconds(Math.max(1, Math.floor((Date.now() - connectedAt) / 1000)));
    }, 1000);
    return () => clearInterval(ticker);
  }, [activeCall?.status, connectedAt]);

  async function handleStartCall(event) {
    event.preventDefault();
    setError('');

    if (!/^\+[1-9]\d{6,14}$/.test(fullE164Number)) {
      setError('Enter a valid phone number in E.164 format (e.g. +919876543210).');
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await axios.post(
        `${API_BASE}/calls/outgoing`,
        { to: fullE164Number },
        {
          headers: {
            'x-staff-key': STAFF_KEY,
          },
        },
      );

      setConnectedAt(null);
      setLiveSeconds(0);
      setActiveCall({
        callSid: data.callSid,
        to: data.to,
        from: data.from,
        status: data.status || 'queued',
        duration: 0,
      });
      void loadHistory();
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEndCall() {
    if (!activeCall?.callSid) return;
    setEnding(true);
    setError('');

    try {
      const { data } = await axios.post(
        `${API_BASE}/calls/${activeCall.callSid}/end`,
        {},
        {
          headers: {
            'x-staff-key': STAFF_KEY,
          },
        },
      );
      setActiveCall((prev) =>
        prev ? { ...prev, status: data.status || 'completed' } : prev,
      );
      void loadHistory();
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setEnding(false);
    }
  }

  const isCallActive = Boolean(
    activeCall && ACTIVE_STATUSES.has(String(activeCall.status || '').toLowerCase()),
  );
  const displayedDuration =
    activeCall?.status === 'in-progress'
      ? liveSeconds
      : activeCall?.duration || liveSeconds;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Outgoing Calls</h1>
          <p>Place outbound AI concierge calls and monitor live status and transcripts.</p>
        </div>
        <button
          type="button"
          className="btn-ghost"
          onClick={loadHistory}
          disabled={loadingHistory}
        >
          Refresh History
        </button>
      </div>

      {error && (
        <div className="error-banner">
          <span>{error}</span>
          <button type="button" className="btn-ghost" onClick={() => setError('')}>
            Dismiss
          </button>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h3>Initiate Outgoing AI Call</h3>
          {fullE164Number && (
            <span className="num" style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
              E.164: {fullE164Number}
            </span>
          )}
        </div>

        <form className="dialer-row" onSubmit={handleStartCall}>
          <div className="field" style={{ minWidth: 180 }}>
            <label htmlFor="countryCode">Country Code</label>
            <select
              id="countryCode"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              disabled={isCallActive}
            >
              {COUNTRY_CODES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ flex: '1 1 240px' }}>
            <label htmlFor="phoneNumber">Phone Number</label>
            <input
              id="phoneNumber"
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder={
                countryCode === 'CUSTOM' ? '+14165550123' : '9876543210 or +919876543210'
              }
              disabled={isCallActive}
              required
            />
          </div>

          <button
            type="submit"
            className="btn"
            disabled={submitting || isCallActive}
          >
            {submitting ? 'Calling...' : 'CALL'}
          </button>

          <button
            type="button"
            className="btn-danger"
            onClick={handleEndCall}
            disabled={!isCallActive || ending}
          >
            {ending ? 'Ending...' : 'End Call'}
          </button>
        </form>

        <div className="live-call-panel">
          <div>
            <div className="stat-label" style={{ marginBottom: 4 }}>
              Call Status
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className={`badge ${getStatusBadgeClass(activeCall?.status)}`}>
                {mapStatusLabel(activeCall?.status)}
              </span>
              {activeCall?.to && (
                <span className="num" style={{ fontSize: '0.9rem' }}>
                  {activeCall.to}
                </span>
              )}
            </div>
          </div>

          <div>
            <div className="stat-label" style={{ marginBottom: 4 }}>
              Duration
            </div>
            <div className="num" style={{ fontSize: '1.1rem', fontWeight: 700 }}>
              {formatDuration(displayedDuration)}
            </div>
          </div>

          <div>
            <div className="stat-label" style={{ marginBottom: 4 }}>
              Call SID
            </div>
            <div className="num" style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
              {activeCall?.callSid || '—'}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Outgoing Call History ({history.length})</h3>
        </div>

        {loadingHistory ? (
          <>
            <div className="skeleton-line" />
            <div className="skeleton-line" />
          </>
        ) : history.length === 0 ? (
          <div className="empty-state">No outgoing calls placed yet.</div>
        ) : (
          <div className="call-list">
            {history.map((call) => {
              const key = call._id || call.callId;
              const isOpen = Boolean(expandedIds[key]);
              return (
                <article key={key} className="call-item">
                  <div className="call-item-top">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <strong className="num">{call.to || call.callId}</strong>
                        <span className={`badge ${getStatusBadgeClass(call.status)}`}>
                          {mapStatusLabel(call.status)}
                        </span>
                      </div>
                      <div className="call-meta">
                        <span className="num">SID: {call.callId}</span>
                        <span className="num">Duration: {formatDuration(call.duration)}</span>
                        <span>Started: {formatDate(call.createdAt)}</span>
                      </div>
                    </div>

                    {call.transcript && (
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() =>
                          setExpandedIds((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                      >
                        {isOpen ? 'Hide Transcript' : 'View Transcript'}
                      </button>
                    )}
                  </div>

                  {isOpen && call.transcript && (
                    <div className="transcript-drawer">{call.transcript}</div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
