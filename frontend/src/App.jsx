import { useEffect, useState } from 'react';
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import { BRAND } from './config/brand.js';
import Calls from './pages/Calls.jsx';
import Inventory from './pages/Inventory.jsx';
import Leads from './pages/Leads.jsx';
import OutgoingCalls from './pages/OutgoingCalls.jsx';
import Overview from './pages/Overview.jsx';

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return '200, 164, 93';
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return '200, 164, 93';
  return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
}

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', BRAND.accentColor);
    root.style.setProperty('--accent-rgb', hexToRgb(BRAND.accentColor));
    document.title = `${BRAND.name} — Staff Dashboard`;

    const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#111318"/><rect x="2" y="2" width="60" height="60" rx="12" fill="none" stroke="${BRAND.accentColor}" stroke-width="3"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="${BRAND.accentColor}" font-family="Georgia,serif" font-size="26" font-weight="700">${BRAND.logoText}</text></svg>`;
    let link = document.querySelector("link[rel='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = `data:image/svg+xml,${encodeURIComponent(svgIcon)}`;
  }, []);

  const closeSidebar = () => setSidebarOpen(false);

  return (
    <BrowserRouter>
      <div className="layout">
        <div
          className={`sidebar-backdrop${sidebarOpen ? ' open' : ''}`}
          onClick={closeSidebar}
          aria-hidden="true"
        />

        <aside className={`sidebar${sidebarOpen ? ' open' : ''}`} aria-label="Staff navigation">
          <div className="brand-lockup">
            <span className="brand-mark">{BRAND.logoText}</span>
            <div className="brand-meta">
              <h2>{BRAND.name}</h2>
              <span>Staff Console</span>
            </div>
          </div>

          <nav className="nav">
            <NavLink
              to="/"
              end
              onClick={closeSidebar}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              Overview
            </NavLink>
            <NavLink
              to="/inventory"
              onClick={closeSidebar}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              Inventory
            </NavLink>
            <NavLink
              to="/leads"
              onClick={closeSidebar}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              Leads
            </NavLink>
            <NavLink
              to="/calls"
              onClick={closeSidebar}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              Calls
            </NavLink>
            <NavLink
              to="/outgoing"
              onClick={closeSidebar}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              Outgoing Calls
            </NavLink>
          </nav>

          <div className="sidebar-footer">
            <strong>Showroom Desk</strong>
            <span>{BRAND.phone}</span>
            <span>{BRAND.hours}</span>
          </div>
        </aside>

        <div className="main-shell">
          <header className="mobile-bar">
            <div className="brand-lockup" style={{ padding: 0 }}>
              <span className="brand-mark">{BRAND.logoText}</span>
              <div className="brand-meta">
                <h2>{BRAND.name}</h2>
                <span>Staff Console</span>
              </div>
            </div>
            <button
              type="button"
              className="menu-btn"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-expanded={sidebarOpen}
            >
              {sidebarOpen ? 'Close' : 'Menu'}
            </button>
          </header>

          <main className="main-content">
            <Routes>
              <Route path="/" element={<Overview />} />
              <Route path="/inventory" element={<Inventory />} />
              <Route path="/leads" element={<Leads />} />
              <Route path="/calls" element={<Calls />} />
              <Route path="/outgoing" element={<OutgoingCalls />} />
            </Routes>
          </main>
        </div>
      </div>
    </BrowserRouter>
  );
}
