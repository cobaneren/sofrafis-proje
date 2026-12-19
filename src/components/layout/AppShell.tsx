import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  CalendarDays,
  ChefHat,
  Home,
  Plus,
  User,
} from 'lucide-react';
import type { NavTab } from '../../types/app';
import { triggerFeedback } from '../../utils/feedback';

interface AppShellProps {
  activeTab: NavTab;
  pageTitle: string;
  headerEyebrow?: string;
  onTitleClick?: () => void;
  headerAction?: React.ReactNode;
  onSelectTab: (tab: NavTab) => void;
  onOpenQuickAdd: () => void;
  hideBottomDock?: boolean;
  fullHeight?: boolean;
  onScrollDockHiddenChange?: (hidden: boolean) => void;
  children: React.ReactNode;
}

type NavItemDef = {
  id: NavTab;
  label: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement> & { strokeWidth?: number }>;
};

const LEFT_NAV_ITEMS: NavItemDef[] = [
  { id: 'ozet', label: 'Bugün', icon: Home },
  { id: 'plan', label: 'Geçmiş', icon: CalendarDays },
];

const RIGHT_NAV_ITEMS: NavItemDef[] = [
  { id: 'sohbet', label: 'Mutfak', icon: ChefHat },
  { id: 'profil', label: 'Ben', icon: User },
];

const ALL_NAV_ITEMS: NavItemDef[] = [...LEFT_NAV_ITEMS, ...RIGHT_NAV_ITEMS];

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center rounded-[9px] shrink-0 bg-[var(--text-primary)] text-[var(--bg-canvas)]"
      style={{ width: size, height: size }}
    >
      <svg
        width={Math.round(size * 0.56)}
        height={Math.round(size * 0.56)}
        viewBox="0 0 16 16"
        fill="none"
      >
        <path
          d="M3 2.5C3 1.95 3.45 1.5 4 1.5H12C12.55 1.5 13 1.95 13 2.5V14.2L10.75 12.6L8 14.2L5.25 12.6L3 14.2V2.5Z"
          fill="currentColor"
        />
        <rect x="5" y="4.9" width="6" height="1.35" rx="0.675" fill="var(--bg-canvas)" />
        <rect x="5" y="7.9" width="3.8" height="1.35" rx="0.675" fill="var(--bg-canvas)" />
      </svg>
    </span>
  );
}

/**
 * Open Culinary Ledger App Shell:
 * - Gallery-paper editorial masthead (32px Bricolage Grotesque display title + uppercase date eyebrow)
 * - Open minimalist desktop left rail (same canvas tone, 0.5px hairline divider)
 * - Mobile Unified Island Bar: single centered translucent capsule housing
 *   [ Bugün ] [ Geçmiş ] ( + ) [ Mutfak ] [ Ben ]
 *   with zero right-edge overhang, zero nested blur, and dead-center thumb ergonomics.
 */
export function AppShell({
  activeTab,
  pageTitle,
  headerEyebrow,
  onTitleClick,
  headerAction,
  onSelectTab,
  onOpenQuickAdd,
  hideBottomDock = false,
  fullHeight = false,
  onScrollDockHiddenChange,
  children,
}: AppShellProps) {
  const reducedMotion = useReducedMotion();
  const [scrolled, setScrolled] = useState(false);
  const [compactDock, setCompactDock] = useState(false);
  const [viewportHeightPx, setViewportHeightPx] = useState<number | null>(null);

  const lastScrollYRef = useRef(0);
  const scrollDeltaRef = useRef(0);
  const scrolledRef = useRef(false);
  const compactDockRef = useRef(false);

  const updateScrolled = (next: boolean) => {
    if (scrolledRef.current !== next) {
      scrolledRef.current = next;
      setScrolled(next);
    }
  };

  const updateCompactDock = (next: boolean) => {
    if (compactDockRef.current !== next) {
      compactDockRef.current = next;
      setCompactDock(next);
    }
  };

  useEffect(() => {
    updateCompactDock(false);
    lastScrollYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;
    scrollDeltaRef.current = 0;
  }, [activeTab]);

  useEffect(() => {
    if (!fullHeight || typeof window === 'undefined' || !window.visualViewport) {
      setViewportHeightPx(null);
      return;
    }
    const vv = window.visualViewport;
    const syncHeight = () => {
      const next = Math.round(vv.height);
      setViewportHeightPx(next > 0 && next < window.innerHeight - 24 ? next : null);
    };
    syncHeight();
    vv.addEventListener('resize', syncHeight);
    vv.addEventListener('scroll', syncHeight);
    return () => {
      vv.removeEventListener('resize', syncHeight);
      vv.removeEventListener('scroll', syncHeight);
    };
  }, [fullHeight]);

  useEffect(() => {
    onScrollDockHiddenChange?.(compactDock);
  }, [compactDock, onScrollDockHiddenChange]);

  useEffect(() => {
    if (fullHeight) {
      updateScrolled(false);
      updateCompactDock(false);
      return;
    }
    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      if (!scrolledRef.current && y > 56) {
        updateScrolled(true);
      } else if (scrolledRef.current && y < 34) {
        updateScrolled(false);
      }

      const docScrollable =
        document.documentElement.scrollHeight > window.innerHeight + 64;
      if (!docScrollable || y < 44) {
        scrollDeltaRef.current = 0;
        updateCompactDock(false);
        lastScrollYRef.current = y;
        return;
      }

      const delta = y - lastScrollYRef.current;
      lastScrollYRef.current = y;
      if (Math.abs(delta) < 1) return;

      if (
        (delta > 0 && scrollDeltaRef.current < 0) ||
        (delta < 0 && scrollDeltaRef.current > 0)
      ) {
        scrollDeltaRef.current = 0;
      }
      scrollDeltaRef.current += delta;

      if (scrollDeltaRef.current > 40) {
        updateCompactDock(true);
        scrollDeltaRef.current = 0;
      } else if (scrollDeltaRef.current < -16) {
        updateCompactDock(false);
        scrollDeltaRef.current = 0;
      }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [fullHeight]);

  const handleTabSelect = (tab: NavTab) => {
    triggerFeedback(tab !== activeTab ? 'nav' : 'tap');
    onSelectTab(tab);
  };

  const handleQuickAdd = () => {
    triggerFeedback('sheet_open');
    onOpenQuickAdd();
  };

  const contentMaxWidth =
    activeTab === 'plan'
      ? 'max-w-[1080px]'
      : activeTab === 'ozet'
        ? 'max-w-[600px]'
        : 'max-w-[680px]';

  const renderMobileNavButton = (item: NavItemDef) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        data-testid={`mobile-nav-${item.id}`}
        onClick={() => handleTabSelect(item.id)}
        aria-current={isActive ? 'page' : undefined}
        aria-label={item.label}
        className={`focus-ring relative flex-1 min-w-[44px] h-[50px] rounded-full flex flex-col items-center justify-center gap-[3px] cursor-pointer select-none active:scale-[0.95] transition-transform duration-100 ${
          isActive
            ? 'text-[var(--text-primary)] font-semibold'
            : 'text-[var(--text-tertiary)] font-medium hover:text-[var(--text-secondary)]'
        }`}
      >
        {isActive ? (
          <motion.span
            layoutId={reducedMotion ? undefined : 'island-active-pill'}
            transition={{ type: 'spring', stiffness: 460, damping: 38, mass: 0.85 }}
            aria-hidden="true"
            className="absolute inset-x-0.5 inset-y-0.5 rounded-full bg-[var(--bg-well)] dark:bg-white/[0.11]"
          />
        ) : null}
        <Icon
          className="relative z-10 w-[20px] h-[20px]"
          strokeWidth={isActive ? 2.25 : 1.65}
          aria-hidden="true"
        />
        <span className="relative z-10 text-[10.5px] leading-[12px] tracking-[0.01em] whitespace-nowrap">
          {item.label}
        </span>
      </button>
    );
  };

  return (
    <div
      className={`${
        fullHeight ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      } flex flex-col lg:flex-row bg-[var(--bg-canvas)] text-[var(--text-primary)]`}
      style={fullHeight && viewportHeightPx ? { height: `${viewportHeightPx}px` } : undefined}
    >
      {/* Desktop Open Editorial Rail (lg+) */}
      <aside
        aria-label="Ana menü"
        className="hidden lg:flex lg:flex-col lg:w-[232px] lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh bg-[var(--bg-canvas)] border-r-[0.5px] border-[var(--separator)] px-5 py-8 z-20"
      >
        <div className="flex items-center gap-2.5 px-2">
          <BrandMark size={26} />
          <span className="font-display text-[20px] leading-[24px] font-bold tracking-[-0.025em] text-[var(--text-primary)]">
            SofraFiş
          </span>
        </div>

        <nav className="mt-8 flex-1 flex flex-col gap-1" aria-label="Sayfalar">
          {ALL_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`desktop-nav-${item.id}`}
                onClick={() => handleTabSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative focus-ring min-h-[44px] px-3 rounded-[12px] flex items-center gap-3 text-[15px] leading-[20px] cursor-pointer whitespace-nowrap active:scale-[0.97] transition-colors duration-150 ${
                  active
                    ? 'font-semibold text-[var(--text-primary)] bg-[var(--bg-well)]'
                    : 'font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-well)]/50'
                }`}
              >
                <Icon
                  className="w-[19px] h-[19px] shrink-0"
                  strokeWidth={active ? 2.2 : 1.7}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          data-testid="desktop-quick-add"
          onClick={handleQuickAdd}
          className="focus-ring mt-4 w-full min-h-[46px] px-4 rounded-full bg-[var(--accent)] text-white flex items-center justify-center gap-2 text-[14px] font-semibold cursor-pointer active:scale-[0.97] transition-transform duration-100"
        >
          <Plus className="w-[18px] h-[18px]" strokeWidth={2.4} aria-hidden="true" />
          <span>Yeni kayıt</span>
        </button>
      </aside>

      {/* Main Column */}
      <div
        className={`flex-1 min-w-0 flex flex-col relative isolate ${
          fullHeight ? 'min-h-0 overflow-hidden' : ''
        }`}
      >
        {/* Solid Scrolled Sticky Bar (zero ghosting) */}
        {!fullHeight ? (
          <div
            aria-hidden={!scrolled}
            data-scrolled={scrolled ? 'true' : 'false'}
            className={`fixed top-0 left-0 right-0 lg:left-[232px] z-30 pt-safe bg-[var(--bg-canvas)] border-b-[0.5px] border-[var(--separator)] transition-opacity duration-150 ${
              scrolled ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}
          >
            <div className={`w-full mx-auto px-5 lg:px-8 h-[52px] flex items-center justify-between gap-3 ${contentMaxWidth}`}>
              {onTitleClick ? (
                <button
                  type="button"
                  tabIndex={scrolled ? 0 : -1}
                  onClick={onTitleClick}
                  aria-label={`${pageTitle}. Bugüne dönmek için dokun`}
                  className="focus-ring min-h-[44px] flex items-center text-left min-w-0 rounded-[10px] cursor-pointer active:scale-[0.97] transition-transform duration-100"
                >
                  <span className="font-display text-[18px] leading-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)] truncate">
                    {pageTitle}
                  </span>
                </button>
              ) : (
                <span className="font-display text-[18px] leading-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)] truncate">
                  {pageTitle}
                </span>
              )}

              {scrolled && headerAction ? (
                <div className="shrink-0 flex items-center">{headerAction}</div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Open Editorial Masthead */}
        <header className="relative z-20 pt-safe shrink-0">
          <div
            className={`w-full mx-auto px-5 lg:px-8 flex items-end justify-between gap-3 ${
              fullHeight ? 'min-h-[58px] pt-2.5 pb-1' : 'min-h-[64px] pt-3.5 pb-1'
            } ${contentMaxWidth}`}
          >
            {onTitleClick ? (
              <button
                type="button"
                data-testid="header-title-today-btn"
                onClick={onTitleClick}
                aria-label={`${pageTitle}${headerEyebrow ? `, ${headerEyebrow}` : ''}. Bugüne dönmek için dokun`}
                className="focus-ring min-h-[44px] flex flex-col justify-end items-start text-left min-w-0 rounded-[12px] cursor-pointer active:scale-[0.97] transition-transform duration-100"
              >
                {headerEyebrow ? (
                  <span className="text-[11.5px] leading-[15px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)] truncate max-w-full">
                    {headerEyebrow}
                  </span>
                ) : null}
                <h1 className="font-display text-[32px] leading-[36px] font-bold tracking-[-0.03em] text-[var(--text-primary)] truncate max-w-full">
                  {pageTitle}
                </h1>
              </button>
            ) : (
              <div className="min-w-0 flex flex-col justify-end">
                {headerEyebrow ? (
                  <span className="text-[11.5px] leading-[15px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)] truncate">
                    {headerEyebrow}
                  </span>
                ) : null}
                <h1 className="font-display text-[32px] leading-[36px] font-bold tracking-[-0.03em] text-[var(--text-primary)] truncate">
                  {pageTitle}
                </h1>
              </div>
            )}

            {headerAction ? (
              <div className="shrink-0 flex items-center pb-0.5">{headerAction}</div>
            ) : null}
          </div>
        </header>

        {/* Scrollable Content Workspace */}
        <main
          className={`relative flex-1 w-full mx-auto px-5 lg:px-8 ${
            fullHeight
              ? 'min-h-0 flex flex-col overflow-hidden pt-1 pb-0'
              : 'pt-3 pb-[calc(112px+env(safe-area-inset-bottom,0px))] lg:pt-5 lg:pb-16'
          } ${contentMaxWidth}`}
        >
          {children}
        </main>
      </div>

      {/* Centered Unified Island Bar (Mobile only) */}
      <div
        aria-hidden={hideBottomDock}
        className={`lg:hidden fixed bottom-0 inset-x-0 z-40 pointer-events-none transition-all duration-200 ${
          hideBottomDock ? 'translate-y-28 opacity-0' : 'translate-y-0 opacity-100'
        }`}
      >
        {/* Progressive 88px bottom mask melting content behind the island */}
        <div
          aria-hidden="true"
          className="nav-bottom-fade absolute inset-x-0 bottom-0 h-[88px] pointer-events-none"
        />

        <div className="relative px-4 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] pt-2 flex justify-center">
          <nav
            aria-label="Alt navigasyon"
            data-testid="floating-bottom-dock"
            className="nav-glass-pill w-full max-w-[374px] h-[64px] rounded-full pointer-events-auto flex items-center justify-between px-2 gap-1"
          >
            {LEFT_NAV_ITEMS.map(renderMobileNavButton)}

            {/* Embedded Center Primary Action (+) — Zero overhang, crisp cobalt anchor */}
            <button
              type="button"
              data-testid="dock-quick-add"
              onClick={handleQuickAdd}
              aria-label="Hızlı ekle"
              className="focus-ring w-[48px] h-[48px] mx-1 shrink-0 rounded-full bg-[var(--accent)] text-white shadow-[0_6px_18px_rgba(0,102,255,0.30)] flex items-center justify-center cursor-pointer active:scale-[0.92] transition-transform duration-100"
            >
              <Plus className="w-[23px] h-[23px]" strokeWidth={2.5} aria-hidden="true" />
            </button>

            {RIGHT_NAV_ITEMS.map(renderMobileNavButton)}
          </nav>
        </div>
      </div>
    </div>
  );
}
