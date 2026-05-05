import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { LogOut, Plus, Minus, ShoppingBag, Trash2, Search, Send, ChevronLeft } from "lucide-react";
import { toast } from "sonner";
import { StaffGate } from "@/components/StaffGate";
import { BrandMark } from "@/components/BrandMark";
import { formatINR } from "@/lib/format";

type Variant = { label: string; price: number };
type Item = {
  id: string; name: string; price: number; image_url: string | null;
  is_available: boolean; is_veg: boolean; variants: Variant[] | null; category_id: string | null;
};
type Line = {
  key: string; menu_item_id: string; name: string;
  variant_label: string | null; unit_price: number; quantity: number;
};

const Waiter = () => (
  <StaffGate allow={["admin", "kitchen", "pro_admin"]}>
    <Inner />
  </StaffGate>
);

const Inner = () => {
  const [step, setStep] = useState<"table" | "menu">("table");
  const [tables, setTables] = useState<any[]>([]);
  const [tableNumber, setTableNumber] = useState<number | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [cats, setCats] = useState<any[]>([]);
  const [catFilter, setCatFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [placing, setPlacing] = useState(false);

  useEffect(() => {
    supabase.from("restaurant_tables").select("*").order("table_number")
      .then(({ data }) => setTables(data || []));
  }, []);

  useEffect(() => {
    if (step !== "menu") return;
    supabase.from("menu_items").select("*").order("sort_order").order("name")
      .then(({ data }) => setItems((data as any) || []));
    supabase.from("categories").select("*").order("sort_order").order("name")
      .then(({ data }) => setCats(data || []));
  }, [step]);

  const total = useMemo(() => lines.reduce((s, l) => s + l.unit_price * l.quantity, 0), [lines]);
  const count = useMemo(() => lines.reduce((s, l) => s + l.quantity, 0), [lines]);

  const filtered = useMemo(() => items.filter((i) => {
    if (catFilter !== "all" && i.category_id !== catFilter) return false;
    if (query && !i.name.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  }), [items, catFilter, query]);

  const addLine = (i: Item, variant?: Variant) => {
    if (!i.is_available) return;
    const price = variant ? Number(variant.price) : Number(i.price);
    const key = variant ? `${i.id}::${variant.label}` : i.id;
    setLines((prev) => {
      const found = prev.find((l) => l.key === key);
      if (found) return prev.map((l) => l.key === key ? { ...l, quantity: l.quantity + 1 } : l);
      return [...prev, { key, menu_item_id: i.id, name: i.name, variant_label: variant?.label || null, unit_price: price, quantity: 1 }];
    });
  };

  const setQty = (key: string, qty: number) =>
    setLines((prev) => qty <= 0 ? prev.filter((l) => l.key !== key) : prev.map((l) => l.key === key ? { ...l, quantity: qty } : l));

  const place = async () => {
    if (lines.length === 0 || tableNumber == null || placing) return;
    setPlacing(true);
    const payload = lines.map((l) => ({
      menu_item_id: l.menu_item_id,
      name: l.variant_label ? `${l.name} (${l.variant_label})` : l.name,
      variant_label: l.variant_label,
      unit_price: l.unit_price,
      quantity: l.quantity,
    }));
    const { data, error } = await supabase.rpc("waiter_place_order", {
      _table_number: tableNumber,
      _customer_name: name.trim() || null,
      _notes: notes.trim() || null,
      _items: payload as any,
      _idempotency_key: crypto.randomUUID(),
    });
    setPlacing(false);
    if (error || !data) { toast.error(error?.message || "Failed"); return; }
    toast.success(`Order sent to kitchen — Table ${tableNumber}`);
    setLines([]); setName(""); setNotes("");
  };

  if (step === "table") {
    return (
      <main className="min-h-screen bg-gradient-warm pb-12">
        <Header />
        <section className="mx-auto max-w-4xl px-4 pt-6">
          <h1 className="font-display text-3xl font-bold">Pick a table</h1>
          <p className="text-sm text-muted-foreground">Select the table you're taking the order for.</p>
          <div className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {tables.map((t) => (
              <button
                key={t.id}
                onClick={() => { setTableNumber(t.table_number); setStep("menu"); }}
                className="rounded-2xl bg-card p-4 text-center shadow-soft tap-scale hover:ring-2 hover:ring-primary/40 transition-smooth"
              >
                <p className="font-display text-2xl font-bold">T{t.table_number}</p>
                {t.label && <p className="text-[11px] text-muted-foreground">{t.label}</p>}
              </button>
            ))}
            {tables.length === 0 && <p className="col-span-full py-8 text-center text-muted-foreground">No tables configured.</p>}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gradient-warm pb-44">
      <Header />
      <section className="mx-auto max-w-4xl px-4 pt-4">
        <div className="mb-3 flex items-center justify-between">
          <button onClick={() => setStep("table")} className="flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-primary">
            <ChevronLeft className="h-4 w-4" /> Tables
          </button>
          <span className="rounded-full bg-gradient-gold px-3 py-1 text-xs font-bold text-gold-foreground shadow-gold">Table {tableNumber}</span>
        </div>

        <div className="mb-3 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dishes…"
              className="h-10 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <select
            value={catFilter} onChange={(e) => setCatFilter(e.target.value)}
            className="h-10 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          >
            <option value="all">All categories</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {filtered.map((i) => {
            const variants = Array.isArray(i.variants) ? i.variants : [];
            return (
              <article key={i.id} className={`rounded-2xl bg-card p-3 shadow-soft transition-smooth ${!i.is_available ? "opacity-50" : ""}`}>
                <div className="flex items-center gap-2">
                  <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-sm border ${i.is_veg ? "border-green-600" : "border-red-700"}`}>
                    <span className={`h-2 w-2 rounded-full ${i.is_veg ? "bg-green-600" : "bg-red-700"}`} />
                  </span>
                  <p className="flex-1 font-semibold">{i.name}</p>
                  {!i.is_available && <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-bold text-destructive">Sold out</span>}
                </div>
                {variants.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {variants.map((v) => (
                      <Button key={v.label} size="sm" variant="outline" disabled={!i.is_available} onClick={() => addLine(i, v)}>
                        <Plus className="h-3 w-3" /> {v.label} · {formatINR(Number(v.price))}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-display text-base font-bold">{formatINR(Number(i.price))}</span>
                    <Button size="sm" variant="hero" disabled={!i.is_available} onClick={() => addLine(i)}>
                      <Plus className="h-3 w-3" /> Add
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Sticky cart bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 px-4 py-3 backdrop-blur shadow-elegant">
        <div className="mx-auto max-w-4xl">
          {lines.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground"><ShoppingBag className="mr-1 inline h-4 w-4" /> No items added yet</p>
          ) : (
            <>
              <div className="mb-2 max-h-40 overflow-y-auto space-y-1.5">
                {lines.map((l) => (
                  <div key={l.key} className="flex items-center gap-2 rounded-lg bg-secondary/50 p-2 text-sm">
                    <span className="flex-1 font-medium truncate">{l.name}{l.variant_label ? ` (${l.variant_label})` : ""}</span>
                    <div className="flex items-center gap-1 rounded-full bg-card p-0.5 shadow-soft">
                      <button onClick={() => setQty(l.key, l.quantity - 1)} className="grid h-6 w-6 place-items-center rounded-full bg-secondary"><Minus className="h-3 w-3" /></button>
                      <span className="min-w-[16px] text-center text-xs font-bold">{l.quantity}</span>
                      <button onClick={() => setQty(l.key, l.quantity + 1)} className="grid h-6 w-6 place-items-center rounded-full bg-secondary"><Plus className="h-3 w-3" /></button>
                    </div>
                    <span className="w-16 text-right text-sm font-semibold">{formatINR(l.unit_price * l.quantity)}</span>
                    <button onClick={() => setQty(l.key, 0)} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
              </div>
              <div className="mb-2 flex flex-col gap-2 sm:flex-row">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer name (optional)"
                  className="h-9 flex-1 rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" />
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)"
                  className="h-9 flex-1 rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" />
              </div>
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{count} items</p>
                  <p className="font-display text-xl font-bold text-primary">{formatINR(total)}</p>
                </div>
                <Button variant="hero" size="lg" onClick={place} disabled={placing}>
                  <Send className="h-4 w-4" /> {placing ? "Sending…" : "Send to Kitchen"}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
};

const Header = () => (
  <header className="sticky top-0 z-30 glass border-b border-border/50">
    <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
      <div className="flex items-center gap-3">
        <BrandMark />
        <span className="rounded-full bg-gradient-gold px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-gold-foreground">Waiter</span>
      </div>
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm"><Link to="/kitchen">Kitchen</Link></Button>
        <Button variant="outline" size="sm" onClick={async () => { await supabase.auth.signOut(); window.location.href = "/admin"; }}>
          <LogOut className="h-3.5 w-3.5" /> Sign out
        </Button>
      </div>
    </div>
  </header>
);

export default Waiter;
