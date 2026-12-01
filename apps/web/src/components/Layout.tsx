import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  Coins,
  HandCoins,
  LogOut,
  Menu,
  Radar,
  ScanSearch,
  Search,
  Settings,
  Wallet,
  X,
} from 'lucide-react';

const NAV = [
  { to: '/', label: 'Monitor', icon: Activity },
  { to: '/pemindai', label: 'Pemindai X', icon: Radar },
  { to: '/kandidat', label: 'Kandidat', icon: ScanSearch },
  { to: '/klaim-fee', label: 'Klaim Fee', icon: HandCoins },
  { to: '/cek-wallet', label: 'Cek Wallet', icon: Search },
  { to: '/token-saya', label: 'Token Saya', icon: Coins },
  { to: '/pengaturan', label: 'Pengaturan Agen', icon: Settings },
  { to: '/wallet', label: 'Kelola Wallet', icon: Wallet },
];

export function Layout({ onLogout }: { onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="shell">
      <button
        className="menu-toggle"
        aria-label={open ? 'Tutup menu' : 'Buka menu'}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <X size={20} /> : <Menu size={20} />}
      </button>
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <span className="brand-mark">007</span>
          <span className="brand-name">Agen 007</span>
        </div>
        <nav>
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              onClick={() => setOpen(false)}
            >
              <Icon size={18} aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>
        <button className="nav-link logout" onClick={onLogout}>
          <LogOut size={18} aria-hidden />
          Keluar
        </button>
      </aside>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
