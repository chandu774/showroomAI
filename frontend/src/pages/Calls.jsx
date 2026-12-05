import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';

const CALLS_URL = 'http://localhost:3000/api/calls';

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

export default function Calls() {
  const [calls, setCalls] = useState([]);
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadCalls = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await axios.get(CALLS_URL);
      setCalls(data || []);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCalls();
  }, [loadCalls]);

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return calls;
    return calls.filter((call) =>
      `${call.callId} ${call.summary} ${call.transcript}`.toLowerCase().includes(q),
    );
  }, [calls, search]);

  function toggleExpand(key) {
    setExpandedIds((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Call Logs</h1>
          <p>Recorded voice conversations and expandable transcripts.</p>
        </div>
        <button type="button" className="btn-ghost" onClick={loadCalls} disabled={loading}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="error-banner">
          <span>{error}</span>
          <button type="button" className="btn-ghost" onClick={loadCalls}>
            Retry
          </button>
        </div>
      )}

      <div className="card">
        <div className="toolbar">
          <input
            type="search"
            className="input search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by call ID, summary, or transcript text..."
            aria-label="Search call logs"
          />
        </div>

        {loading ? (
          <>
            <div className="skeleton-line" />
            <div className="skeleton-line" />
            <div className="skeleton-line" />
          </>
        ) : filteredCalls.length === 0 ? (
          <div className="empty-state">
            {calls.length === 0
              ? 'No call logs recorded yet.'
              : 'No call logs match your search.'}
          </div>
        ) : (
          <div className="call-list">
            {filteredCalls.map((call) => {
              const key = call._id || call.callId;
              const isOpen = Boolean(expandedIds[key]);
              return (
                <article key={key} className="call-item">
                  <div className="call-item-top">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <strong className="num">{call.to || call.callId}</strong>
                        {call.direction && (
                          <span className="badge badge-info">{call.direction}</span>
                        )}
                        {call.status && (
                          <span className="badge badge-green">{call.status}</span>
                        )}
                      </div>
                      <div className="call-meta">
                        <span className="num">SID: {call.callId}</span>
                        <span className="num">Duration: {formatDuration(call.duration)}</span>
                        <span>Date: {formatDate(call.createdAt)}</span>
                        {call.summary && <span>{call.summary}</span>}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => toggleExpand(key)}
                      aria-expanded={isOpen}
                    >
                      {isOpen ? 'Hide Transcript' : 'View Transcript'}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="transcript-drawer">
                      {call.transcript || 'No transcript text recorded for this call.'}
                    </div>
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
