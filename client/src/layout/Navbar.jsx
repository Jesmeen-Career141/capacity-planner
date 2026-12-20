import { useState, useRef, useEffect } from "react";
import { NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import TabPill from "../components/TabPill";
import {
  Users,
  Building2,
  ShieldCheck,
  KeyRound,
  LogOut,
  Plus,
  Briefcase,
  ChevronDown
} from "lucide-react";

const adminItems = [
  { to: "/ta-board", label: "TA Board" },
  { to: "/positions", label: "Positions", also: ["/positions-overview", "/confident-positions", "/all-positions", "/archive"] },
  { to: "/interviews", label: "Interviews", also: ["/interview-tracker"] },
  { to: "/results", label: "Results" },
];

// Set up once, opened rarely: kept under the account button
const settingsItems = [
  { to: "/clients", label: "Clients", icon: Building2 },
  { to: "/tas", label: "TAs", icon: Users },
  { to: "/accounts", label: "Logins", icon: ShieldCheck },
];

// The + button
const addItems = [
  { to: "/positions/new", label: "New position", icon: Briefcase },
  { to: "/clients", label: "New client", icon: Building2 },
  { to: "/tas", label: "New TA", icon: Users },
];

const myWorkItem = { to: "/my-work", label: "My Work" };
const menuItemClass = "flex w-full border-0 bg-transparent font-body no-underline items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-forest-800 hover:bg-forest-50 cursor-pointer";

function Navbar() {
  const [openMenu, setOpenMenu] = useState(null); // 'add' | 'account'
  const userMenuOpen = openMenu === "account";
  const setUserMenuOpen = (open) => setOpenMenu(open ? "account" : null);
  const menusRef = useRef(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user, logout } = useAuth();
  const isAdmin = user.role === "admin";
  const navItems = isAdmin ? (user.ta ? [...adminItems, myWorkItem] : adminItems) : [myWorkItem];
  const initials = user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  const isHere = (item) => pathname === item.to || pathname.startsWith(`${item.to}/`) || Boolean(item.also?.includes(pathname));

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menusRef.current && !menusRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <header className="app-navbar relative z-30 flex shrink-0 items-center justify-between">
      {/* Brand logo on the left */}
      <Link to="/" className="app-brand">
        <img src="/career141Logo20.webp" alt="Career141, 20 years of excellence" />
      </Link>

      {/* Main navigation links across the top */}
      <nav className="app-nav no-scrollbar">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={() => `app-nav-link${isHere(item) ? " app-nav-link--active has-pill" : ""}`}
          >
            {isHere(item) && <TabPill group="menu" />}
            {item.label}
          </NavLink>
        ))}
      </nav>

      {/* User profile & actions on the right */}
      <div className="flex items-center gap-2.5 shrink-0" ref={menusRef}>
        {isAdmin && (
          <div className="relative">
            <button type="button" className="app-add" title="Add new" aria-label="Add new" aria-expanded={openMenu === "add"} onClick={() => setOpenMenu(openMenu === "add" ? null : "add")}>
              <Plus size={18} />
            </button>
            {openMenu === "add" && (
              <div className="app-account-menu absolute right-0 top-full mt-2 w-48 rounded-xl border border-forest-200/70 bg-white/95 p-1.5 shadow-lg backdrop-blur-md z-50">
                {addItems.map(({ to, label, icon: Icon }) => (
                  <Link key={to} to={to} state={{ add: true }} onClick={() => setOpenMenu(null)} className={menuItemClass}>
                    <Icon size={14} /> {label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="relative">
          <button
            type="button"
            onClick={() => setUserMenuOpen(!userMenuOpen)}
            className="app-account"
            title="Your account"
          >
            <b>{initials}</b>
            <span>{user.name}</span>
            <ChevronDown size={14} />
          </button>

          {userMenuOpen && (
            <div className="app-account-menu absolute right-0 top-full mt-2 w-48 rounded-xl border border-forest-200/70 bg-white/95 p-1.5 shadow-lg backdrop-blur-md z-50">
              <div className="px-3 py-2 border-b border-forest-100 text-[11px] font-bold text-forest-900 uppercase tracking-wider">
                {user.name}
              </div>
              {isAdmin && settingsItems.map(({ to, label, icon: Icon }) => (
                <Link key={to} to={to} onClick={() => setUserMenuOpen(false)} className={menuItemClass}>
                  <Icon size={14} /> {label}
                </Link>
              ))}
              <button
                type="button"
                onClick={() => { setUserMenuOpen(false); navigate("/change-password"); }}
                className={menuItemClass}
              >
                <KeyRound size={14} /> Change password
              </button>
              <button type="button" onClick={logout} className={menuItemClass}>
                <LogOut size={14} /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default Navbar;