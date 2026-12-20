'use client';

import { RollingNumber, Segmented } from '@/components/motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Search, PackageSearch, RefreshCw, MessageCircle, Home, Menu, Check, ArrowUp, ListChecks } from 'lucide-react';
import { PortalAuthForm } from '@/components/PortalAuthForm';
import { BrandLogo } from '@/components/BrandLogo';
import { ThemeToggle } from '@/components/ThemeToggle';
import { FlorenceLogo } from '@/components/FlorenceLogo';
import { ProductCard } from '@/components/ProductCard';
import { CatalogHome } from '@/components/CatalogHome';
import { CustomerCatalogItem } from '@/lib/catalogApi';

const MANUAL_STOCK_VENDOR = 'Apple';
const HOME_VIEW = 'home' as const;

interface CustomerInfo {
  name: string;
  email: string;
  companyName: string;
  enabledBrands: string[];
  appleShowPrices: boolean;
  pricedVendorBrands: string[];
}

interface PricedItem {
  partNumber: string;
  description: string;
  category: string;
  vendor: string;
  stock?: number;
  availability?: string;
  price: number;
  image: string | null;
}

type SortKey = 'default' | 'part' | 'priceAsc' | 'priceDesc' | 'qtyDesc';
const PREFS_KEY = 'florence-portal-prefs';
const LOW_STOCK_MAX = 5;

function timeAgo(from: number | null, now: number) {
  if (!from) return '';
  const sec = Math.max(0, Math.round((now - from) / 1000));
  if (sec < 30) return 'just now';
  if (sec < 90) return '1 min ago';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  return `${Math.round(min / 60)} h ago`;
}

interface StockToast {
  id: string;
  text: string;
}

const WHATSAPP_NUMBER = '971525348090';
const STOCK_POLL_INTERVAL_MS = 15_000;
const TOAST_LIFETIME_MS = 6_000;
const SPOTLIGHT_MIN_INTERVAL_MS = 16_000;
const SPOTLIGHT_MAX_INTERVAL_MS = 37_000;

export default function PortalClient() {
  const [checkingSession, setCheckingSession] = useState(true);
  const [customer, setCustomer] = useState<CustomerInfo | null>(null);
  const [activeView, setActiveView] = useState<string>(HOME_VIEW);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const activeBrand = activeView === HOME_VIEW ? null : activeView;

  useEffect(() => {
    setSidebarOpen(window.innerWidth > 820);
  }, []);

  // Availability-only catalog — every brand except Apple (Apple joins this list only when its prices are off).
  const [catalogItems, setCatalogItems] = useState<CustomerCatalogItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [search, setSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('all');
  const [catalogAvail, setCatalogAvail] = useState('all');
  const [catalogSelected, setCatalogSelected] = useState<Set<string>>(new Set());

  // Priced Apple items — real stock + this customer's markup-adjusted price.
  const [pricedItems, setPricedItems] = useState<PricedItem[]>([]);
  const [loadingPriced, setLoadingPriced] = useState(false);
  const [pricedSearch, setPricedSearch] = useState('');
  const [pricedCategory, setPricedCategory] = useState('all');
  const [pricedSelected, setPricedSelected] = useState<Set<string>>(new Set());

  // Sidebar brand search, list sort, "updated x ago", back-to-top
  const [navQuery, setNavQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('default');
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [showTop, setShowTop] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  // "Sold"/availability-change toasts — diffed against the previous poll's snapshot.
  const [toasts, setToasts] = useState<StockToast[]>([]);
  const prevStockRef = useRef<Map<string, number>>(new Map());
  const prevAvailRef = useRef<Map<string, string>>(new Map());

  const pushToast = (text: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), TOAST_LIFETIME_MS);
  };

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/customer/me', { cache: 'no-store' });
        const data = (res.ok ? await res.json() : { customer: null }) as { customer: CustomerInfo | null };
        setCustomer(data.customer);
      } finally {
        setCheckingSession(false);
      }
    })();
  }, []);

  const loadCatalog = async (silent = false) => {
    if (!silent) setLoadingCatalog(true);
    try {
      const res = await fetch('/api/customer/catalog', { cache: 'no-store' });
      if (res.status === 401) {
        setCustomer(null);
        return;
      }
      const data = (res.ok ? await res.json() : { items: [] }) as { items: CustomerCatalogItem[] };
      const items = data.items ?? [];
      for (const item of items) {
        const prevAvail = prevAvailRef.current.get(item.wic);
        if (prevAvail !== undefined && prevAvail !== item.availability) {
          pushToast(`${item.description || item.wic} — now ${item.availability}`);
        }
      }
      prevAvailRef.current = new Map(items.map((i) => [i.wic, i.availability]));
      setCatalogItems(items);
      setLastUpdated(Date.now());
    } finally {
      if (!silent) setLoadingCatalog(false);
    }
  };

  const loadPriced = async (silent = false) => {
    if (!silent) setLoadingPriced(true);
    try {
      const res = await fetch('/api/customer/browse', { cache: 'no-store' });
      if (res.status === 401) {
        setCustomer(null);
        return;
      }
      const data = (await res.json()) as { items: PricedItem[] };
      const items = data.items ?? [];
      for (const item of items) {
        if (typeof item.stock === 'number') {
          const prevStock = prevStockRef.current.get(item.partNumber);
          if (prevStock !== undefined && item.stock < prevStock) {
            const sold = prevStock - item.stock;
            pushToast(`${sold} ${sold === 1 ? 'unit' : 'units'} sold — ${item.description || item.partNumber}`);
          }
          prevStockRef.current.set(item.partNumber, item.stock);
        } else if (item.availability) {
          const prevAvail = prevAvailRef.current.get(item.partNumber);
          if (prevAvail !== undefined && prevAvail !== item.availability) {
            pushToast(`${item.description || item.partNumber} — now ${item.availability}`);
          }
          prevAvailRef.current.set(item.partNumber, item.availability);
        }
      }
      setPricedItems(items);
      setLastUpdated(Date.now());
    } finally {
      if (!silent) setLoadingPriced(false);
    }
  };

  useEffect(() => {
    if (!customer) return;
    loadCatalog();
    loadPriced();
    const interval = setInterval(() => {
      loadCatalog(true);
      loadPriced(true);
    }, STOCK_POLL_INTERVAL_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer]);

  // Spotlight ticker — picks a random real item name from whatever brands this customer can see, on a
  // short randomized interval, and shows a "Sold X Units" marketing toast. The sold count is a
  // fabricated random number (1-20, occasionally 100-200) purely for engagement — it is NOT tied to
  // actual sales or stock changes (that's the real toast logic above).
  const catalogItemsRef = useRef<CustomerCatalogItem[]>([]);
  const pricedItemsRef = useRef<PricedItem[]>([]);
  useEffect(() => {
    catalogItemsRef.current = catalogItems;
  }, [catalogItems]);
  useEffect(() => {
    pricedItemsRef.current = pricedItems;
  }, [pricedItems]);

  useEffect(() => {
    if (!customer) return;
    let timeoutId: ReturnType<typeof setTimeout>;

    const truncate = (text: string, max = 32) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
    const randomInt = (min: number, max: number) => Math.floor(min + Math.random() * (max - min + 1));
    // Mostly a small 1-20 count, occasionally jumping to a 100-200 "big sale" number for variety.
    const randomSoldCount = () => (Math.random() < 0.15 ? randomInt(100, 200) : randomInt(1, 20));

    const spotlightOne = () => {
      const names: string[] = [
        ...catalogItemsRef.current.map((i) => i.description || i.wic),
        ...pricedItemsRef.current.map((i) => i.description || i.partNumber),
      ];
      if (names.length > 0) {
        const name = names[Math.floor(Math.random() * names.length)];
        const count = randomSoldCount();
        pushToast(`${truncate(name)} — Sold ${count} ${count === 1 ? 'Unit' : 'Units'}`);
      }
    };

    const scheduleNext = () => {
      const delay = SPOTLIGHT_MIN_INTERVAL_MS + Math.random() * (SPOTLIGHT_MAX_INTERVAL_MS - SPOTLIGHT_MIN_INTERVAL_MS);
      timeoutId = setTimeout(() => {
        spotlightOne();
        scheduleNext();
      }, delay);
    };
    scheduleNext();

    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer]);

  // Restore the last brand + sort this customer used (only if that brand is still enabled for them).
  useEffect(() => {
    if (!customer) return;
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const prefs = JSON.parse(raw) as { view?: string; sort?: SortKey };
      if (prefs.view && customer.enabledBrands.includes(prefs.view)) setActiveView(prefs.view);
      if (prefs.sort) setSortKey(prefs.sort);
    } catch {
      /* ignore corrupt prefs */
    }
  }, [customer]);

  useEffect(() => {
    if (!customer) return;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ view: activeView === HOME_VIEW ? undefined : activeView, sort: sortKey }));
    } catch {
      /* storage unavailable */
    }
  }, [customer, activeView, sortKey]);

  // Tab title follows the page the customer is on.
  useEffect(() => {
    document.title = !customer
      ? 'Client Portal · Florence Trading'
      : activeView === HOME_VIEW
        ? 'Home · Florence Trading'
        : `${activeView} · Florence Trading`;
  }, [customer, activeView]);

  // Keeps "Updated … ago" fresh.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);

  const handleLogout = async () => {
    await fetch('/api/customer/logout', { method: 'POST' });
    setCustomer(null);
    setCatalogItems([]);
    setPricedItems([]);
    setCatalogSelected(new Set());
    setPricedSelected(new Set());
    setSearch('');
    setPricedSearch('');
    setNavQuery('');
    setActiveView(HOME_VIEW);
    setToasts([]);
    prevStockRef.current = new Map();
    prevAvailRef.current = new Map();
  };

  const toggleCatalogSelected = (wic: string) => {
    setCatalogSelected((prev) => {
      const next = new Set(prev);
      if (next.has(wic)) next.delete(wic);
      else next.add(wic);
      return next;
    });
  };

  // Selection sets are keyed by wic/partNumber, which aren't unique across brands — without this,
  // switching brands could leave a stale "Send N" button referencing another brand's items.
  const switchView = (view: string) => {
    setActiveView(view);
    setCatalogSelected(new Set());
    setPricedSelected(new Set());
    if (window.innerWidth <= 820) setSidebarOpen(false);
  };

  const togglePricedSelected = (partNumber: string) => {
    setPricedSelected((prev) => {
      const next = new Set(prev);
      if (next.has(partNumber)) next.delete(partNumber);
      else next.add(partNumber);
      return next;
    });
  };

  const isAppleTab = activeBrand === MANUAL_STOCK_VENDOR;
  const showBrandPriced = isAppleTab
    ? !!customer?.appleShowPrices
    : !!activeBrand && !!customer?.pricedVendorBrands.includes(activeBrand);

  // ---- Availability view (every brand not priced for this customer) ----
  const brandItems = useMemo(() => catalogItems.filter((i) => i.vendor === activeBrand), [catalogItems, activeBrand]);

  const catalogCategories = useMemo(
    () => Array.from(new Set(brandItems.map((i) => i.group).filter(Boolean))).sort(),
    [brandItems]
  );

  const catalogFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return brandItems.filter(
      (i) =>
        (catalogCategory === 'all' || i.group === catalogCategory) &&
        (catalogAvail === 'all' || i.availability === catalogAvail) &&
        (!q || i.wic.toLowerCase().includes(q) || i.description.toLowerCase().includes(q) || i.group.toLowerCase().includes(q))
    );
  }, [brandItems, catalogCategory, catalogAvail, search]);

  const catalogGroups = useMemo(() => {
    const groups = new Map<string, CustomerCatalogItem[]>();
    catalogFiltered.forEach((item) => {
      const list = groups.get(item.group) ?? [];
      list.push(item);
      groups.set(item.group, list);
    });
    return Array.from(groups.entries());
  }, [catalogFiltered]);

  const filteredBrands = useMemo(() => {
    const q = navQuery.trim().toLowerCase();
    return (customer?.enabledBrands ?? []).filter((b) => !q || b.toLowerCase().includes(q));
  }, [customer, navQuery]);

  const handleSendCatalogWhatsApp = () => {
    const selectedItems = brandItems.filter((i) => catalogSelected.has(i.wic));
    if (selectedItems.length === 0) return;
    const lines = selectedItems.map(
      (i, idx) => `${idx + 1}. ${i.wic}${i.description ? ` — ${i.description}` : ''}\n   Availability: ${i.availability}`
    );
    const message = [`*Stock Request from ${customer!.name}${customer!.companyName ? ` (${customer!.companyName})` : ''}*`, '', ...lines].join('\n');
    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`, '_blank');
  };

  // ---- Priced view (Apple, or any vendor brand with a markup set for this customer) ----
  const brandPricedItems = useMemo(() => pricedItems.filter((i) => i.vendor === activeBrand), [pricedItems, activeBrand]);

  const pricedCategories = useMemo(
    () => Array.from(new Set(brandPricedItems.map((i) => i.category).filter(Boolean))).sort(),
    [brandPricedItems]
  );

  const pricedFiltered = useMemo(() => {
    const q = pricedSearch.trim().toLowerCase();
    return brandPricedItems.filter(
      (i) =>
        (pricedCategory === 'all' || i.category === pricedCategory) &&
        (!q || i.partNumber.toLowerCase().includes(q) || i.description.toLowerCase().includes(q) || i.category.toLowerCase().includes(q))
    );
  }, [brandPricedItems, pricedCategory, pricedSearch]);

  const pricedSorted = useMemo(() => {
    const list = [...pricedFiltered];
    if (sortKey === 'part') list.sort((a, b) => a.partNumber.localeCompare(b.partNumber));
    else if (sortKey === 'priceAsc') list.sort((a, b) => a.price - b.price);
    else if (sortKey === 'priceDesc') list.sort((a, b) => b.price - a.price);
    else if (sortKey === 'qtyDesc') list.sort((a, b) => (b.stock ?? -1) - (a.stock ?? -1));
    return list;
  }, [pricedFiltered, sortKey]);

  const allPricedSelected = pricedSorted.length > 0 && pricedSorted.every((i) => pricedSelected.has(i.partNumber));
  const toggleAllPriced = () =>
    setPricedSelected(allPricedSelected ? new Set() : new Set(pricedSorted.map((i) => i.partNumber)));
  const allCatalogSelected = catalogFiltered.length > 0 && catalogFiltered.every((i) => catalogSelected.has(i.wic));
  const toggleAllCatalog = () =>
    setCatalogSelected(allCatalogSelected ? new Set() : new Set(catalogFiltered.map((i) => i.wic)));

  const copyPartNumber = async (pn: string) => {
    try {
      await navigator.clipboard.writeText(pn);
      pushToast(`Copied ${pn}`);
      return;
    } catch {
      /* fall through to the legacy path (older browsers, or no clipboard permission) */
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = pn;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      pushToast(ok ? `Copied ${pn}` : 'Could not copy — select the text instead');
    } catch {
      pushToast('Could not copy — select the text instead');
    }
  };

  // Swipe in from the left edge to open the menu, swipe left on it to close (phones only).
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start || window.innerWidth > 820) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dy) > 60 || Math.abs(dx) < 70) return;
    if (dx > 0 && start.x < 28 && !sidebarOpen) setSidebarOpen(true);
    else if (dx < 0 && sidebarOpen) setSidebarOpen(false);
  };

  const handleSendPricedWhatsApp = () => {
    const selectedItems = brandPricedItems.filter((i) => pricedSelected.has(i.partNumber));
    if (selectedItems.length === 0) return;
    const lines = selectedItems.map(
      (i, idx) =>
        `${idx + 1}. ${i.partNumber}${i.description ? ` — ${i.description}` : ''}\n   ${
          typeof i.stock === 'number' ? `Stock: ${i.stock}` : `Availability: ${i.availability}`
        } | Price: ${isAppleTab ? 'AED' : 'USD'} ${i.price.toFixed(2)}`
    );
    const message = [`*Stock Request from ${customer!.name}${customer!.companyName ? ` (${customer!.companyName})` : ''}*`, '', ...lines].join('\n');
    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`, '_blank');
  };

  if (checkingSession) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm" style={{ color: 'var(--muted)' }}>
        Loading…
      </div>
    );
  }

  if (!customer) {
    return <PortalAuthForm onLoggedIn={(c) => setCustomer(c)} />;
  }

  return (
    <div className="mx-auto flex w-full flex-1 flex-col sm:px-6 sm:py-6 lg:px-8">
      <div className="mac-window portal-window" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className={`mac-backdrop ${sidebarOpen ? 'show' : ''}`} onClick={() => setSidebarOpen(false)} />

        <div className={`mac-sidebar ${sidebarOpen ? 'sb-open' : 'sb-closed'}`}>
          <div className="mac-brand">
            <div className="mark">
              <FlorenceLogo size={20} />
            </div>
            <span className="name">Florence</span>
          </div>

          <button
            onClick={() => switchView(HOME_VIEW)}
            className={`mac-nav-item ${activeView === HOME_VIEW ? 'active' : ''}`}
          >
            <Home size={15} />
            Home
            <span className="sp" />
          </button>

          <div className="mac-nav-section">Brands</div>
          {customer.enabledBrands.length > 8 && (
            <div className="nav-search">
              <Search />
              <input
                value={navQuery}
                onChange={(e) => setNavQuery(e.target.value)}
                placeholder="Find a brand…"
                aria-label="Find a brand"
              />
              {navQuery && (
                <button type="button" className="nav-search-clear" onClick={() => setNavQuery('')} aria-label="Clear brand search">
                  ×
                </button>
              )}
            </div>
          )}
          {filteredBrands.length === 0 && <div className="nav-empty">No brand matches “{navQuery}”</div>}
          {filteredBrands.map((brand) => (
            <button
              key={brand}
              onClick={() => switchView(brand)}
              className={`mac-nav-item ${activeView === brand ? 'active' : ''}`}
            >
              <BrandLogo vendor={brand} size={15} />
              {brand}
              <span className="sp" />
            </button>
          ))}

          <div className="portal-account" style={{ marginTop: 'auto', paddingTop: 14 }}>
            <div className="mac-nav-section" style={{ padding: '0 10px 4px' }}>
              Signed in as
            </div>
            <div style={{ padding: '0 10px', fontSize: 12, color: 'var(--muted)', wordBreak: 'break-word' }}>
              {customer.name}
              <br />
              {customer.email}
            </div>
          </div>
        </div>

        <div className="mac-main">
          <div className="mac-toolbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button className="menu-toggle" onClick={() => setSidebarOpen((v) => !v)} aria-label="Toggle sidebar">
                <Menu />
              </button>
              <h2>{activeView === HOME_VIEW ? 'Home' : activeBrand}</h2>
            </div>
            <div className="toolbar-actions">
              <ThemeToggle />
              <button className="toolbar-btn" onClick={handleLogout}>
                <LogOut /> Log Out
              </button>
            </div>
          </div>

          <div
            ref={scrollRef}
            className="mac-scroll"
            style={activeView === HOME_VIEW ? { padding: 0 } : undefined}
            onScroll={(e) => setShowTop(e.currentTarget.scrollTop > 700)}
          >
            {activeView === HOME_VIEW ? (
              <CatalogHome priced />
            ) : customer.enabledBrands.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '48px 0', textAlign: 'center', color: 'var(--muted)' }}>
                <PackageSearch size={24} />
                No brands are enabled on your account yet. Ask Florence to enable at least one brand.
              </div>
            ) : showBrandPriced ? (
              <>
                <div className="section-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>
                    {isAppleTab ? 'Stock & Pricing' : 'Availability & Pricing'}
                    {lastUpdated && <span className="updated-ago"> · Updated {timeAgo(lastUpdated, now)}</span>}
                  </span>
                  <button className="toolbar-btn" onClick={() => loadPriced()} disabled={loadingPriced}>
                    <RefreshCw /> Refresh
                  </button>
                </div>

                <div className="search-field pinned">
                  <Search />
                  <input value={pricedSearch} onChange={(e) => setPricedSearch(e.target.value)} placeholder="Search part number, description, or category…" />
                </div>

                <div className="filter-bar">
                  <select className="filter-select" value={pricedCategory} onChange={(e) => setPricedCategory(e.target.value)}>
                    <option value="all">All Categories</option>
                    {pricedCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select className="filter-select" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} aria-label="Sort">
                    <option value="default">Sort: Default</option>
                    <option value="part">Part number A–Z</option>
                    <option value="priceAsc">Price: low to high</option>
                    <option value="priceDesc">Price: high to low</option>
                    <option value="qtyDesc">Quantity: high to low</option>
                  </select>
                </div>

                <div className="stats" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <div className="stat">
                    <div className="k">Items Available</div>
                    <div className="v">{loadingPriced ? '…' : pricedFiltered.length}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                    {pricedSorted.length > 0 && (
                      <button className="toolbar-btn" onClick={toggleAllPriced}>
                        <ListChecks /> {allPricedSelected ? 'Clear' : `Select all ${pricedSorted.length}`}
                      </button>
                    )}
                    {pricedSelected.size > 0 && (
                      <button className="whatsapp-chip" onClick={handleSendPricedWhatsApp}>
                        <MessageCircle /> Send {pricedSelected.size}
                      </button>
                    )}
                  </div>
                </div>

                {loadingPriced ? (
                  <div className="apple-list skeleton-list" aria-busy="true" aria-label="Loading">
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="skeleton-list-row">
                        <div className="skeleton skeleton-dot" />
                        <div style={{ flex: 1 }}>
                          <div className="skeleton skeleton-line" style={{ width: '32%' }} />
                          <div className="skeleton skeleton-line" style={{ width: '70%' }} />
                        </div>
                        <div className="skeleton skeleton-line" style={{ width: 70 }} />
                      </div>
                    ))}
                  </div>
                ) : pricedFiltered.length === 0 ? (
                  <div className="pc-empty">{brandPricedItems.length === 0 ? 'Nothing available yet — check back soon.' : 'No matches for this search.'}</div>
                ) : isAppleTab ? (
                  // Apple: a plain list — Part Number, Description, Qty, Price. No photos.
                  <div className="apple-list" role="table" aria-label="Apple stock and pricing">
                    <div className="apple-list-head" role="row">
                      <span />
                      <span role="columnheader">Part Number</span>
                      <span role="columnheader">Description</span>
                      <span role="columnheader" className="num">Qty</span>
                      <span role="columnheader" className="num">Price</span>
                    </div>
                    {pricedSorted.map((item) => (
                      <div className="apple-list-row" role="row" key={item.partNumber}>
                        <button
                          type="button"
                          className={`select-dot ${pricedSelected.has(item.partNumber) ? 'checked' : ''}`}
                          onClick={() => togglePricedSelected(item.partNumber)}
                          aria-label={pricedSelected.has(item.partNumber) ? 'Deselect' : 'Select'}
                        >
                          <Check />
                        </button>
                        <span className="al-pn" role="cell">
                          <button type="button" className="copy-pn" onClick={() => copyPartNumber(item.partNumber)} title="Tap to copy part number" aria-label={`Copy part number ${item.partNumber}`}>
                            {item.partNumber}
                          </button>
                        </span>
                        <span className="al-desc" role="cell">{item.description}</span>
                        <span className="al-qty num" role="cell">
                          {typeof item.stock === 'number' && item.stock > 0 && item.stock <= LOW_STOCK_MAX && <span className="low-pill">Low</span>}
                          {typeof item.stock === 'number' ? <RollingNumber value={item.stock} /> : '—'}
                          <small>Qty</small>
                        </span>
                        <span className="al-price num" role="cell">
                          <small>AED</small> {item.price.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="pc-grid">
                    {pricedSorted.map((item) => (
                      <ProductCard
                        key={item.partNumber}
                        vendor={item.vendor}
                        description={item.description}
                        wic={item.partNumber}
                        availability={typeof item.stock === 'number' ? (item.stock > 0 ? 'Available' : 'Limited') : item.availability ?? ''}
                        image={item.image}
                        imageBroken={false}
                        onImageBroken={() => {}}
                        selected={pricedSelected.has(item.partNumber)}
                        onToggleSelect={() => togglePricedSelected(item.partNumber)}
                        foot={
                          <div className="pc-price-unlocked">
                            <span className="cur">{isAppleTab ? 'AED' : 'USD'}</span>
                            {item.price.toFixed(2)}
                          </div>
                        }
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="section-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>
                    Stock &amp; Availability · no pricing shown here
                    {lastUpdated && <span className="updated-ago"> · Updated {timeAgo(lastUpdated, now)}</span>}
                  </span>
                  <button className="toolbar-btn" onClick={() => loadCatalog()} disabled={loadingCatalog}>
                    <RefreshCw /> Refresh
                  </button>
                </div>

                <div className="search-field pinned">
                  <Search />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search part number, description, or category…" />
                </div>

                <div className="filter-bar">
                  <select className="filter-select" value={catalogCategory} onChange={(e) => setCatalogCategory(e.target.value)}>
                    <option value="all">All Categories</option>
                    {catalogCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <Segmented
                    label="Availability"
                    value={catalogAvail}
                    onChange={setCatalogAvail}
                    options={[
                      { value: 'all', label: 'All' },
                      { value: 'Available', label: 'Available' },
                      { value: 'On Demand', label: 'On Demand' },
                      { value: 'Limited', label: 'Limited' },
                    ]}
                  />
                </div>

                <div className="stats" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <div className="stat">
                    <div className="k">Items Available</div>
                    <div className="v">{loadingCatalog ? '…' : catalogFiltered.length}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                    {catalogFiltered.length > 0 && (
                      <button className="toolbar-btn" onClick={toggleAllCatalog}>
                        <ListChecks /> {allCatalogSelected ? 'Clear' : `Select all ${catalogFiltered.length}`}
                      </button>
                    )}
                    {catalogSelected.size > 0 && (
                      <button className="whatsapp-chip" onClick={handleSendCatalogWhatsApp}>
                        <MessageCircle /> Send {catalogSelected.size}
                      </button>
                    )}
                  </div>
                </div>

                {loadingCatalog && catalogItems.length === 0 ? (
                  <div className="skeleton-rail" aria-busy="true" aria-label="Loading">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="skeleton-card">
                        <div className="skeleton skeleton-img" />
                        <div className="skeleton skeleton-line" style={{ width: '40%' }} />
                        <div className="skeleton skeleton-line" />
                      </div>
                    ))}
                  </div>
                ) : catalogGroups.length === 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '32px 0', textAlign: 'center', color: 'var(--muted)' }}>
                    <PackageSearch size={24} />
                    No matches for these filters.
                  </div>
                ) : (
                  catalogGroups.map(([group, groupItems]) => (
                    <div key={group}>
                      <div className="section-header">{group}</div>
                      <div className="pc-grid">
                        {groupItems.map((item) => (
                          <ProductCard
                            key={item.wic}
                            vendor={item.vendor}
                            description={item.description}
                            wic={item.wic}
                            availability={item.availability}
                            image={item.image}
                            imageBroken={false}
                            onImageBroken={() => {}}
                            selected={catalogSelected.has(item.wic)}
                            onToggleSelect={() => toggleCatalogSelected(item.wic)}
                            foot={<span style={{ fontSize: 11.5, color: 'var(--muted)' }}>No pricing shown here</span>}
                          />
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </>
            )}
          </div>
          <div className="edge-blur" aria-hidden="true" />
          {showTop && (
            <button
              type="button"
              className="to-top"
              aria-label="Back to top"
              onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              <ArrowUp />
            </button>
          )}
        </div>
      </div>

      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
