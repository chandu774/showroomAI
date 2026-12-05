import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';

const LEADS_URL = 'http://localhost:3000/api/leads';

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function Leads() {
  const [leads, setLeads] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedLead, setSelectedLead] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLeads = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await axios.get(LEADS_URL);
      setLeads(data || []);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  useEffect(() => {
    if (!selectedLead) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSelectedLead(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedLead]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (statusFilter === 'PENDING' && !lead.followUpRequired) return false;
      if (statusFilter === 'COMPLETED' && lead.followUpRequired) return false;
      if (!q) return true;
      return `${lead.callerName} ${lead.callerPhone} ${lead.interestedVehicle}`
        .toLowerCase()
        .includes(q);
    });
  }, [leads, search, statusFilter]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Captured Leads</h1>
          <p>Customer inquiries recorded by your voice and phone AI concierge.</p>
        </div>
        <button type="button" className="btn-ghost" onClick={loadLeads} disabled={loading}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="error-banner">
          <span>{error}</span>
          <button type="button" className="btn-ghost" onClick={loadLeads}>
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
            placeholder="Search by caller name, phone, or vehicle..."
            aria-label="Search leads"
          />

          <div className="filter-pills" role="group" aria-label="Filter leads by follow-up status">
            <button
              type="button"
              className={`pill-btn${statusFilter === 'ALL' ? ' active' : ''}`}
              onClick={() => setStatusFilter('ALL')}
            >
              All ({leads.length})
            </button>
            <button
              type="button"
              className={`pill-btn${statusFilter === 'PENDING' ? ' active' : ''}`}
              onClick={() => setStatusFilter('PENDING')}
            >
              Follow-up Required
            </button>
            <button
              type="button"
              className={`pill-btn${statusFilter === 'COMPLETED' ? ' active' : ''}`}
              onClick={() => setStatusFilter('COMPLETED')}
            >
              Completed
            </button>
          </div>
        </div>

        {loading ? (
          <>
            <div className="skeleton-line" />
            <div className="skeleton-line" />
            <div className="skeleton-line" />
          </>
        ) : filteredLeads.length === 0 ? (
          <div className="empty-state">
            {leads.length === 0
              ? 'No leads captured yet.'
              : 'No leads match your current search or filter.'}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Caller Name</th>
                  <th>Phone</th>
                  <th>Interested Vehicle</th>
                  <th>Budget</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredLeads.map((lead) => (
                  <tr
                    key={lead._id}
                    className="clickable"
                    onClick={() => setSelectedLead(lead)}
                  >
                    <td>{lead.callerName}</td>
                    <td className="num">{lead.callerPhone}</td>
                    <td>{lead.interestedVehicle}</td>
                    <td className="num">
                      {lead.budget
                        ? `INR ${Number(lead.budget).toLocaleString('en-IN')}`
                        : '—'}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          lead.followUpRequired ? 'badge-amber' : 'badge-green'
                        }`}
                      >
                        {lead.followUpRequired ? 'Follow-up Required' : 'Completed'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLead(lead);
                        }}
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedLead && (
        <div
          className="drawer-backdrop"
          onClick={() => setSelectedLead(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Lead details"
        >
          <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h3>Lead Details</h3>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setSelectedLead(null)}
              >
                Close
              </button>
            </div>

            <div className="drawer-row">
              <div className="drawer-label">Caller Name</div>
              <div>{selectedLead.callerName}</div>
            </div>

            <div className="drawer-row">
              <div className="drawer-label">Phone Number</div>
              <div>
                <a
                  href={`tel:${String(selectedLead.callerPhone || '').replace(/[^\d+]/g, '')}`}
                  style={{ color: 'var(--accent)', textDecoration: 'none' }}
                >
                  {selectedLead.callerPhone}
                </a>
              </div>
            </div>

            <div className="drawer-row">
              <div className="drawer-label">Interested Vehicle</div>
              <div>{selectedLead.interestedVehicle}</div>
            </div>

            <div className="drawer-row">
              <div className="drawer-label">Budget</div>
              <div className="num">
                {selectedLead.budget
                  ? `INR ${Number(selectedLead.budget).toLocaleString('en-IN')}`
                  : 'Not specified'}
              </div>
            </div>

            <div className="drawer-row">
              <div className="drawer-label">Follow-up Status</div>
              <div style={{ marginTop: 4 }}>
                <span
                  className={`badge ${
                    selectedLead.followUpRequired ? 'badge-amber' : 'badge-green'
                  }`}
                >
                  {selectedLead.followUpRequired ? 'Follow-up Required' : 'Completed'}
                </span>
              </div>
            </div>

            <div className="drawer-row">
              <div className="drawer-label">Captured At</div>
              <div>{formatDate(selectedLead.createdAt)}</div>
            </div>

            <div className="drawer-row">
              <div className="drawer-label">Record ID</div>
              <div className="num" style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                {selectedLead._id}
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
