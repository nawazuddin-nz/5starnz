import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { LogOut, ChefHat, Bell, BellOff, Flame, LayoutGrid, ListChecks, X } from "lucide-react";
import { toast } from "sonner";
import { StaffGate } from "@/components/StaffGate";
import { BrandMark } from "@/components/BrandMark";
import { formatINR } from "@/lib/format";
import { WaiterCallsPanel } from "@/components/kitchen/WaiterCallsPanel";
import { GroupedItemsView } from "@/components/kitchen/GroupedItemsView";

const Kitchen = () => (
  <StaffGate allow={["admin", "kitchen"]}><Inner /></StaffGate>
);

const STATUSES = ["pending", "preparing", "ready", "served", "cancelled"] as const;
type Status = typeof STATUSES[number];
type DietFilter = "all" | "veg" | "nonveg";
type StatusFilter = "all" | "preparing" | "ready";
type View = "cards" | "pull";

const Inner = () => {
  const [orders, setOrders] = useState<any[]>([]);
  const [items, setItems] = useState<Record<string, any[]>>({});
  const [vegMap, setVegMap] = useState<Record<string, boolean>>({}); // menu_item_id -> is_veg
  const [soundOn, setSoundOn] = useState(true);
  const [audioReady, setAudioReady] = useState(false);
  const [diet, setDiet] = useState<DietFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [view, setView] = useState<View>("cards");
  const knownIds = useRef<Set<string>>(new Set());
  const seededRef = useRef(false);
  const soundOnRef = useRef(soundOn);
  const audioReadyRef = useRef(audioReady);

  useEffect(() => { soundOnRef.current = soundOn; }, [soundOn]);
  useEffect(() => { audioReadyRef.current = audioReady; }, [audioReady]);

  const enableAudio = () => {
    playBeep();
    setAudioReady(true);
    toast.success("Sound enabled — you'll hear new orders 🔔");
  };

  const load = async () => {
    const { data: os } = await supabase
      .from("orders").select("*")
      .in("status", ["pending", "preparing", "ready"])
      .order("is_rush", { ascending: false })
      .order("created_at", { ascending: true });
    const list = os || [];
    if (!seededRef.current) {
      list.forEach((o: any) => knownIds.current.add(o.id));
      seededRef.current = true;
    }
    setOrders(list);
    const ids = list.map((o) => o.id);
    if (ids.length) {
      const { data: its } = await supabase.from("order_items").select("*").in("order_id", ids);
      const grouped: Record<string, any[]> = {};
      const menuItemIds = new Set<string>();
      (its || []).forEach((it: any) => {
        (grouped[it.order_id] ||= []).push(it);
        if (it.menu_item_id) menuItemIds.add(it.menu_item_id);
      });
      setItems(grouped);
      if (menuItemIds.size) {
        const { data: mi } = await supabase
          .from("menu_items").select("id,is_veg").in("id", Array.from(menuItemIds));
        const m: Record<string, boolean> = {};
        (mi || []).forEach((r: any) => { m[r.id] = r.is_veg; });
        setVegMap((prev) => ({ ...prev, ...m }));
      }
    } else setItems({});
  };

  useEffect(() => {
    load();
    const ch = supabase.channel(`kitchen-feed-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "orders" }, (p) => {
        const row = p.new as any;
        if (!knownIds.current.has(row.id)) {
          knownIds.current.add(row.id);
          // Only beep for live orders — unverified ones aren't actionable yet
          if (row.otp_verified) {
            toast.success(`🔔 New order from Table ${row.table_number}!`, { duration: 5000 });
            if (soundOnRef.current && audioReadyRef.current) playBeep();
          } else {
            toast(`🔐 Table ${row.table_number} placed an order — awaiting OTP verification`, { duration: 5000 });
          }
        }
        load();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders" }, (p) => {
        const row = p.new as any;
        const old = p.old as any;
        // Detect a fresh "appended items" event on an existing order
        if (row?.last_appended_at && row.last_appended_at !== old?.last_appended_at) {
          toast.success(`➕ More items added to Table ${row.table_number}!`, { duration: 5000 });
          if (soundOnRef.current && audioReadyRef.current) playBeep();
        }
        load();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "order_items" }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setStatus = async (id: string, status: Status) => {
    const { error } = await supabase.from("orders").update({ status }).eq("id", id);
    if (error) toast.error(error.message); else toast.success(`Marked ${status}`);
  };

  const toggleRush = async (id: string, current: boolean) => {
    const { error } = await supabase.from("orders").update({ is_rush: !current }).eq("id", id);
    if (error) toast.error(error.message);
  };

  const toggleItemPrepared = async (itemId: string, prepared: boolean) => {
    // Optimistic local update for snappy UX
    setItems((prev) => {
      const next: Record<string, any[]> = {};
      Object.entries(prev).forEach(([oid, arr]) => {
        next[oid] = arr.map((i) => (i.id === itemId ? { ...i, is_prepared: prepared } : i));
      });
      return next;
    });
    const { error } = await supabase.rpc("set_item_prepared", { _item_id: itemId, _prepared: prepared });
    if (error) { toast.error(error.message); load(); }
  };

  // Window during which an appended order remains "newly updated" (15 min)
  const APPEND_WINDOW_MS = 15 * 60_000;

  // Orders awaiting staff OTP verification — shown in a dedicated panel.
  const pendingVerification = useMemo(
    () => orders.filter((o) => o.staff_otp && !o.otp_verified),
    [orders]
  );

  // Apply filters + bubble recently-appended orders to the top
  const visibleOrders = useMemo(() => {
    const filtered = orders.filter((o) => {
      if (!o.otp_verified) return false; // hidden until staff verifies
      if (statusFilter !== "all" && o.status !== statusFilter) return false;
      if (diet === "all") return true;
      const its = items[o.id] || [];
      if (its.length === 0) return true;
      const hasMatch = its.some((it: any) => {
        const isVeg = vegMap[it.menu_item_id];
        if (isVeg === undefined) return true;
        return diet === "veg" ? isVeg : !isVeg;
      });
      return hasMatch;
    });
    const isAppended = (o: any) =>
      o.last_appended_at && Date.now() - new Date(o.last_appended_at).getTime() < APPEND_WINDOW_MS;
    return [...filtered].sort((a, b) => {
      // Rush first, then appended-recently, then oldest first
      if (!!b.is_rush !== !!a.is_rush) return b.is_rush ? 1 : -1;
      if (isAppended(a) !== isAppended(b)) return isAppended(a) ? -1 : 1;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });
  }, [orders, items, vegMap, diet, statusFilter]);

  // Pull-list data: flat items filtered by veg + status, with order metadata for grouping.
  const pullItems = useMemo(() => {
    const flat: any[] = [];
    visibleOrders.forEach((o) => {
      (items[o.id] || []).forEach((it: any) => {
        if (diet !== "all" && vegMap[it.menu_item_id] !== undefined) {
          const isVeg = vegMap[it.menu_item_id];
          if (diet === "veg" ? !isVeg : isVeg) return;
        }
        flat.push(it);
      });
    });
    return flat;
  }, [visibleOrders, items, vegMap, diet]);

  const ordersByItemOrderId = useMemo(() => {
    const m: Record<string, { table_number: number; is_rush: boolean }> = {};
    visibleOrders.forEach((o) => { m[o.id] = { table_number: o.table_number, is_rush: !!o.is_rush }; });
    return m;
  }, [visibleOrders]);

  return (
    <main className="min-h-screen bg-gradient-warm pb-12">
      <header className="sticky top-0 z-30 glass border-b border-border/50">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span className="hidden rounded-full bg-gradient-primary px-3 py-1 text-xs font-bold text-primary-foreground sm:inline-flex">
              <ChefHat className="mr-1 h-3.5 w-3.5" /> Kitchen
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={() => setSoundOn((s) => !s)}>
              {soundOn ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </Button>
            <Button asChild variant="ghost" size="sm"><Link to="/admin/dashboard">Admin</Link></Button>
            <Button variant="outline" size="sm" onClick={async () => { await supabase.auth.signOut(); window.location.href = "/admin"; }}>
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </Button>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-4 pt-6">
        <WaiterCallsPanel audioReady={audioReady} />

        {pendingVerification.length > 0 && (
          <PendingVerificationPanel orders={pendingVerification} onVerified={load} />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-bold">Live Orders</h1>
            <p className="text-sm text-muted-foreground">{visibleOrders.length} active</p>
          </div>
          <div className="flex items-center gap-2">
            {!audioReady && (
              <Button onClick={enableAudio} variant="gold" size="sm" className="animate-pulse-glow">
                <Bell className="h-4 w-4" /> Enable sound
              </Button>
            )}
            <div className="flex rounded-full bg-secondary p-1">
              <ViewBtn active={view === "cards"} onClick={() => setView("cards")} icon={LayoutGrid} label="Cards" />
              <ViewBtn active={view === "pull"} onClick={() => setView("pull")} icon={ListChecks} label="Pull list" />
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="mt-4 flex flex-wrap gap-2">
          <FilterChip label="All" active={diet === "all"} onClick={() => setDiet("all")} />
          <FilterChip label="🟢 Veg" active={diet === "veg"} onClick={() => setDiet("veg")} />
          <FilterChip label="🔴 Non-Veg" active={diet === "nonveg"} onClick={() => setDiet("nonveg")} />
          <span className="mx-1 self-center text-border">|</span>
          <FilterChip label="All status" active={statusFilter === "all"} onClick={() => setStatusFilter("all")} />
          <FilterChip label="Preparing" active={statusFilter === "preparing"} onClick={() => setStatusFilter("preparing")} />
          <FilterChip label="Ready" active={statusFilter === "ready"} onClick={() => setStatusFilter("ready")} />
        </div>

        {view === "pull" ? (
          <div className="mt-6">
            <GroupedItemsView items={pullItems} ordersByItemOrderId={ordersByItemOrderId} />
          </div>
        ) : (
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleOrders.length === 0 ? (
              <p className="col-span-full py-20 text-center text-muted-foreground">No active orders. 🍗</p>
            ) : visibleOrders.map((o) => {
              const its = items[o.id] || [];
              const mins = Math.max(0, Math.floor((Date.now() - new Date(o.created_at).getTime()) / 60000));
              const urgent = (mins >= 10 && o.status !== "ready") || o.is_rush;
              const preparedCount = its.filter((i: any) => i.is_prepared).length;
              const allPrepared = its.length > 0 && preparedCount === its.length;
              const appendedRecently = o.last_appended_at &&
                (Date.now() - new Date(o.last_appended_at).getTime()) < APPEND_WINDOW_MS;
              const newItemsCount = appendedRecently
                ? its.filter((it: any) =>
                    it.created_at && o.last_appended_at &&
                    Math.abs(new Date(it.created_at).getTime() - new Date(o.last_appended_at).getTime()) < 60_000
                  ).length
                : 0;
              return (
                <article
                  key={o.id}
                  className={`animate-scale-in rounded-2xl bg-card p-4 shadow-soft transition-smooth ${
                    urgent ? "ring-2 ring-destructive" : appendedRecently ? "ring-4 ring-gold shadow-elegant" : ""
                  }`}
                >
                  {appendedRecently && (
                    <div className="mb-2 flex items-center gap-2 rounded-lg bg-gold px-2.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-gold-foreground animate-pulse-glow">
                      🆕 {newItemsCount > 0 ? `${newItemsCount} new item${newItemsCount > 1 ? "s" : ""} added` : "Items added"}
                      <span className="ml-auto text-[10px] font-medium normal-case opacity-90">
                        {Math.max(0, Math.floor((Date.now() - new Date(o.last_appended_at).getTime()) / 60000))}m ago
                      </span>
                    </div>
                  )}
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-display text-2xl font-bold">Table {o.table_number}</p>
                      <p className="text-[11px] uppercase tracking-wider text-muted-foreground">#{o.id.slice(0, 8)}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <div className="flex items-center gap-1">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${urgent ? "bg-destructive text-destructive-foreground" : "bg-gold text-gold-foreground"}`}>
                          {mins}m
                        </span>
                        <button
                          onClick={async () => {
                            if (!confirm(`Cancel order for Table ${o.table_number}?`)) return;
                            const { error } = await supabase.rpc("cancel_order", { _order_id: o.id });
                            if (error) toast.error(error.message); else toast.success("Order cancelled");
                          }}
                          title="Cancel order"
                          className="grid h-7 w-7 place-items-center rounded-full bg-secondary text-muted-foreground tap-scale hover:bg-destructive hover:text-destructive-foreground transition-smooth"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {o.is_rush && (
                        <span className="flex items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold uppercase text-destructive-foreground">
                          <Flame className="h-3 w-3" /> Rush
                        </span>
                      )}
                    </div>
                  </div>
                  {o.customer_name && <p className="mt-1 text-xs text-muted-foreground">{o.customer_name}</p>}

                  <ul className="mt-3 space-y-1.5 border-t border-border/60 pt-3 text-sm">
                    {its.map((it: any) => {
                      const isNew = appendedRecently && it.created_at && o.last_appended_at &&
                        Math.abs(new Date(it.created_at).getTime() - new Date(o.last_appended_at).getTime()) < 60_000;
                      return (
                        <li
                          key={it.id}
                          className={`flex items-center gap-2 rounded-lg p-1.5 transition-smooth ${
                            it.is_prepared ? "bg-secondary/40 opacity-60" : ""
                          } ${isNew && !it.is_prepared ? "ring-1 ring-gold/50" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={!!it.is_prepared}
                            onChange={(e) => toggleItemPrepared(it.id, e.target.checked)}
                            className="h-5 w-5 shrink-0 cursor-pointer accent-primary"
                            title={it.is_prepared ? "Mark not prepared" : "Mark prepared & sent to table"}
                          />
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-sm font-extrabold text-primary-foreground">
                            {it.quantity}
                          </span>
                          <span className={`flex-1 font-medium leading-tight ${it.is_prepared ? "line-through" : ""}`}>
                            {it.name}
                          </span>
                          {isNew && !it.is_prepared && (
                            <span className="rounded-full bg-gold px-1.5 py-0.5 text-[9px] font-bold uppercase text-gold-foreground">New</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {its.length > 0 && (
                    <p className="mt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {preparedCount}/{its.length} items sent
                    </p>
                  )}

                  {o.notes && <p className="mt-3 rounded-lg bg-secondary p-2 text-xs italic text-muted-foreground">"{o.notes}"</p>}

                  <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-3 text-sm">
                    <span className="font-semibold">{formatINR(Number(o.total))}</span>
                    <CurrentBadge s={o.status} />
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {o.status === "pending" && (
                      <Button size="sm" variant="hero" className="col-span-2" onClick={() => setStatus(o.id, "preparing")}>
                        Start Preparing
                      </Button>
                    )}
                    {o.status === "preparing" && !allPrepared && (
                      <Button size="sm" variant="gold" className="col-span-2" onClick={() => setStatus(o.id, "ready")}>
                        Mark All Ready
                      </Button>
                    )}
                    {(o.status === "ready" || (o.status === "preparing" && allPrepared)) && (
                      <Button size="sm" variant="hero" className="col-span-2" onClick={() => setStatus(o.id, "served")}>
                        {allPrepared ? "✓ All sent — Mark Served" : "Mark Served"}
                      </Button>
                    )}
                    <Button size="sm" variant={o.is_rush ? "destructive" : "outline"} onClick={() => toggleRush(o.id, !!o.is_rush)}>
                      <Flame className="h-3.5 w-3.5" /> {o.is_rush ? "Un-rush" : "Rush"}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
};

const FilterChip = ({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) => (
  <button
    onClick={onClick}
    className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition-smooth ${
      active ? "bg-gradient-primary text-primary-foreground shadow-soft" : "bg-secondary text-secondary-foreground hover:bg-secondary/70"
    }`}
  >
    {label}
  </button>
);

const ViewBtn = ({ active, onClick, icon: Icon, label }: any) => (
  <button
    onClick={onClick}
    className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-smooth ${
      active ? "bg-card shadow-soft" : "text-muted-foreground"
    }`}
  >
    <Icon className="h-3.5 w-3.5" /> {label}
  </button>
);

const CurrentBadge = ({ s }: { s: string }) => {
  const m: Record<string, string> = {
    pending: "bg-secondary text-foreground",
    preparing: "bg-gold/25 text-gold-foreground",
    ready: "bg-primary text-primary-foreground",
  };
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${m[s] || "bg-secondary"}`}>{s}</span>;
};

/* -------- PENDING OTP VERIFICATION PANEL --------
   Customers placed an order but the admin requires staff to verify a 4-digit
   code first. Staff types the code the customer is showing them; on a match,
   the order becomes live and flows through the kitchen as usual. */
const PendingVerificationPanel = ({ orders, onVerified }: { orders: any[]; onVerified: () => void }) => (
  <div className="mb-6 rounded-2xl border-2 border-dashed border-gold bg-gold/5 p-4 shadow-soft">
    <div className="mb-3 flex items-center gap-2">
      <span className="grid h-7 w-7 place-items-center rounded-full bg-gold text-gold-foreground">🔐</span>
      <div>
        <h2 className="font-display text-lg font-bold">Awaiting OTP verification</h2>
        <p className="text-xs text-muted-foreground">
          Ask the customer for their 4-digit code, then enter it to release the order to the kitchen.
        </p>
      </div>
    </div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {orders.map((o) => (
        <VerifyCard key={o.id} order={o} onVerified={onVerified} />
      ))}
    </div>
  </div>
);

const VerifyCard = ({ order, onVerified }: { order: any; onVerified: () => void }) => {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (code.length !== 4) { setError("Enter the 4-digit code"); return; }
    setBusy(true); setError(null);
    const { data, error: rpcErr } = await supabase.rpc("verify_order_otp", {
      _order_id: order.id, _code: code,
    });
    setBusy(false);
    if (rpcErr) { setError(rpcErr.message); return; }
    if (data === true) {
      toast.success(`✓ Table ${order.table_number} verified`);
      setCode("");
      onVerified();
    } else {
      setError("Wrong code — please try again");
    }
  };

  return (
    <form onSubmit={submit} className="rounded-xl bg-card p-3 shadow-soft">
      <div className="flex items-baseline justify-between">
        <p className="font-display text-lg font-bold">Table {order.table_number}</p>
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">#{order.id.slice(0, 8)}</p>
      </div>
      {order.customer_name && (
        <p className="text-xs text-muted-foreground">{order.customer_name} • {formatINR(Number(order.total))}</p>
      )}
      <div className="mt-2 flex items-stretch gap-2">
        <input
          inputMode="numeric"
          pattern="\d{4}"
          maxLength={4}
          value={code}
          onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 4)); if (error) setError(null); }}
          placeholder="• • • •"
          className="h-10 w-full rounded-lg border border-border bg-background px-3 text-center font-display text-lg font-bold tracking-[0.4em] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          autoComplete="off"
        />
        <Button type="submit" size="sm" variant="hero" disabled={busy || code.length !== 4}>
          {busy ? "…" : "Verify"}
        </Button>
      </div>
      {error && <p className="mt-1.5 text-[11px] font-semibold text-destructive">{error}</p>}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-2 w-full"
        disabled={busy}
        onClick={async () => {
          if (!confirm(`Cancel pending order for Table ${order.table_number}?`)) return;
          setBusy(true);
          const { error: rpcErr } = await supabase.rpc("cancel_order", { _order_id: order.id });
          setBusy(false);
          if (rpcErr) toast.error(rpcErr.message);
          else { toast.success("Order cancelled"); onVerified(); }
        }}
      >
        <X className="h-3.5 w-3.5" /> Cancel order
      </Button>
    </form>
  );
};

const playBeep = () => {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.frequency.value = 880; g.gain.value = 0.08;
    o.start(); o.stop(ctx.currentTime + 0.18);
    setTimeout(() => {
      const o2 = ctx.createOscillator(); const g2 = ctx.createGain();
      o2.connect(g2); g2.connect(ctx.destination);
      o2.frequency.value = 1320; g2.gain.value = 0.08;
      o2.start(); o2.stop(ctx.currentTime + 0.18);
    }, 200);
  } catch {}
};

export default Kitchen;
