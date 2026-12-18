import { NavLink, Outlet } from 'react-router-dom';
import { cn } from '@kismet/ui';

const TABS = [
  { to: '/settings/account', label: 'Account' },
  { to: '/settings/profile', label: 'Profile' },
  { to: '/settings/privacy', label: 'Privacy' },
  { to: '/settings/notifications', label: 'Notifications' },
  { to: '/settings/sessions', label: 'Sessions' },
  { to: '/settings/safety', label: 'Safety' },
  { to: '/settings/data', label: 'Data & account' },
];

/** Settings shell with section tabs and the active section below. */
export function SettingsLayout() {
  return (
    <div>
      <div className="mb-6">
        <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
          Your account
        </p>
        <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Settings</h1>
      </div>
      <nav
        aria-label="Settings sections"
        className="scrollbar-none -mx-1 mb-8 overflow-x-auto px-1"
      >
        <ul className="flex items-center gap-1 border-b border-white/10 pb-px">
          {TABS.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                className={({ isActive }) =>
                  cn(
                    'inline-flex h-10 items-center rounded-t-md border-b-2 px-3.5 text-sm whitespace-nowrap transition-colors',
                    isActive
                      ? 'border-ember-500 font-medium text-cream-50'
                      : 'border-transparent text-cream-400 hover:bg-white/5 hover:text-cream-100',
                  )
                }
              >
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="animate-fade-in">
        <Outlet />
      </div>
    </div>
  );
}
