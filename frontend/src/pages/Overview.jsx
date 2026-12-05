import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { BRAND } from '../config/brand.js';

const API_BASE = 'http://localhost:3000/api';

function formatDuration(seconds) {
  const secs = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

export default function Overview() {
  const [data, setData] = useState({ vehicles: [], leads: [], calls: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [vehiclesRes, leadsRes, callsRes] = await Promise.all([
        axios.get(`${API_BASE}/vehicles`),
        axios.get(`${API_BASE}/leads`),
        axios.get(`${API_BASE}/calls`),
      ]);
      setData({
        vehicles: vehiclesRes.data || [],
        leads: leadsRes.data || [],
        calls: callsRes.data || [],
      });
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const totalCalls = data.calls.length;
  const newLeads = data.leads.filter((lead) => lead.followUpRequired).length;
  const avgDuration =
    totalCalls > 0
      ? Math.round(
          data.calls.reduce((sum, c) => sum + (Number(c.duration) || 0), 0) / totalCalls,
        )
      : 0;
  const availableVehicles = data.vehicles.filter((v) => v.available).length;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{BRAND.name} Overview</h1>
          <p>{BRAND.tagline}</p>
        </div>
        <button type="button" className="btn-ghost" onClick={loadOverview} disabled={loading}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="error-banner">
          <span>Failed to load overview metrics: {error}</span>
          <button type="button" className="btn-ghost" onClick={loadOverview}>
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="stats-grid">
          <div className="skeleton-card" />
          <div className="skeleton-card" />
          <div className="skeleton-card" />
          <div className="skeleton-card" />
        </div>
      ) : (
        <div className="stats-grid">
          <div className="card">
            <div className="stat-label">Total Calls</div>
            <div className="stat-value">{totalCalls}</div>
            <div className="stat-sub">Recorded voice sessions</div>
          </div>

          <div className="card">
            <div className="stat-label">New Leads</div>
            <div className="stat-value">{newLeads}</div>
            <div className="stat-sub">{data.leads.length} total inquiries captured</div>
          </div>

          <div className="card">
            <div className="stat-label">Avg Call Duration</div>
            <div className="stat-value">{formatDuration(avgDuration)}</div>
            <div className="stat-sub">Across browser &amp; phone calls</div>
          </div>

          <div className="card">
            <div className="stat-label">Available Inventory</div>
            <div className="stat-value">{availableVehicles}</div>
            <div className="stat-sub">{data.vehicles.length} total vehicles listed</div>
          </div>
        </div>
      )}

      <div className="split-grid">
        <div className="card">
          <div className="card-head">
            <h3>Recent Leads</h3>
            <Link className="btn-ghost" to="/leads">
              View All
            </Link>
          </div>
          {loading ? (
            <>
              <div className="skeleton-line" />
              <div className="skeleton-line" />
            </>
          ) : data.leads.length === 0 ? (
            <div className="empty-state">No leads captured yet.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Caller</th>
                    <th>Interest</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.leads.slice(0, 4).map((lead) => (
                    <tr key={lead._id}>
                      <td>{lead.callerName}</td>
                      <td>{lead.interestedVehicle}</td>
                      <td>
                        <span
                          className={`badge ${
                            lead.followUpRequired ? 'badge-amber' : 'badge-green'
                          }`}
                        >
                          {lead.followUpRequired ? 'Follow-up' : 'Completed'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h3>Recent Calls</h3>
            <Link className="btn-ghost" to="/calls">
              View All
            </Link>
          </div>
          {loading ? (
            <>
              <div className="skeleton-line" />
              <div className="skeleton-line" />
            </>
          ) : data.calls.length === 0 ? (
            <div className="empty-state">No calls recorded yet.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Call ID</th>
                    <th>Duration</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {data.calls.slice(0, 4).map((call) => (
                    <tr key={call._id || call.callId}>
                      <td className="num">{String(call.callId).slice(0, 14)}</td>
                      <td className="num">{formatDuration(call.duration)}</td>
                      <td>{call.summary || 'Voice session'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
