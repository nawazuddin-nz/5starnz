import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Plus, Minus, ShoppingBag, Leaf, Flame, Search, ArrowLeft } from "lucide-react";
import { useCart } from "@/contexts/CartContext";
import { formatINR } from "@/lib/format";
import { BrandMark } from "@/components/BrandMark";
import { FloatingCartBar } from "@/components/FloatingCartBar";
import { VariantPicker, type Variant } from "@/components/VariantPicker";
import { CallWaiterButton } from "@/components/CallWaiterButton";
import { useTableSession } from "@/hooks/useTableSession";
import { useAppSettings } from "@/hooks/useAppSettings";
import { toast } from "sonner";
import { UserSquare2 } from "lucide-react";

type Item = {
  id: string; name: string; description: string | null; price: number;
  image_url: string | null; is_available: boolean; is_veg: boolean;
  category_id: string | null; sort_order: number;
  variants: Variant[] | null;
};

type DietFilter = "all" | "veg" | "nonveg";

const Menu = () => {
  const [params] = useSearchParams();
  const tableNumber = Number(params.get("table") || "1");
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [diet, setDiet] = useState<DietFilter>("all");
  const [query, setQuery] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const cart = useCart();
  const { sessionId } = useTableSession(tableNumber);
  const settings = useAppSettings();
  const waiterMode = settings?.ordering_mode === "waiter";

  useEffect(() => {
    sessionStorage.setItem("fsc_table", String(tableNumber));
  }, [tableNumber]);

  useEffect(() => {
    const load = async () => {
      const { data: its } = await supabase.from("menu_items").select("*").order("sort_order");
      const normalized: Item[] = (its || []).map((it: any) => {
        const rawVariants = Array.isArray(it.variants) ? (it.variants as Variant[]) : [];
        // Respect admin's choice: only show variants the admin configured.
        // No variants = single price item (one tap "Add").
        return { ...it, variants: rawVariants };
      });
      setItems(normalized);
      setLoading(false);
    };
    load();

    const ch = supabase
      .channel("menu-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_items" }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  const filtered = useMemo(() => {
    return items.filter((i) => {
      if (diet === "veg" && !i.is_veg) return false;
      if (diet === "nonveg" && i.is_veg) return false;
      if (query && !i.name.toLowerCase().includes(query.toLowerCase())) return false;
      return true;
    });
  }, [items, diet, query]);

  const [pickerItem, setPickerItem] = useState<Item | null>(null);

  const addToCart = (i: Item, variant?: Variant) => {
    if (!i.is_available) return;
    const price = variant ? Number(variant.price) : Number(i.price);
    cart.add({
      menu_item_id: i.id,
      name: i.name,
      price,
      variant_label: variant?.label || null,
      image_url: i.image_url,
    });
    toast.success(`${i.name}${variant ? ` (${variant.label})` : ""} added`, { duration: 1500 });
  };

  const handleAdd = (i: Item) => {
    if (!i.is_available) return;
    if (i.variants && i.variants.length > 0) {
      setPickerItem(i);
    } else {
      addToCart(i);
    }
  };

  if (waiterMode) {
    return (
      <main className="grid min-h-screen place-items-center bg-gradient-warm px-6 text-center">
        <div className="max-w-sm rounded-3xl bg-card p-8 shadow-elegant">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-gradient-gold text-gold-foreground shadow-gold">
            <UserSquare2 className="h-7 w-7" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold">Waiter service</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Self-ordering is currently disabled. Please call a waiter to take your order at Table {tableNumber}.
          </p>
          <div className="mt-5">
            <CallWaiterButton tableNumber={tableNumber} sessionId={sessionId} />
          </div>
          <Link to={`/my-orders?table=${tableNumber}`} className="mt-3 inline-block text-xs font-semibold text-primary hover:underline">
            Track my orders →
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gradient-warm pb-32">
      {/* Sticky header */}
      <header className="sticky top-0 z-30 glass border-b border-border/50">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3">
          <Link to="/" className="grid h-10 w-10 place-items-center rounded-full bg-secondary text-foreground tap-scale">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <BrandMark />
          <div className="flex items-center gap-2">
            <Link
              to={`/my-orders?table=${tableNumber}`}
              className="rounded-full bg-secondary px-3 py-2 text-[11px] font-bold text-foreground tap-scale"
              title="Track all my orders"
            >
              My Orders
            </Link>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-gold text-xs font-bold text-gold-foreground shadow-gold">
              T{tableNumber}
            </div>
          </div>
        </div>

        {/* Search */}
        <div className="mx-auto max-w-md px-4 pb-3">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dishes…"
              className="h-11 w-full rounded-full border border-border bg-background/80 pl-11 pr-4 text-sm outline-none transition-smooth focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>

        {/* Diet filter (Veg / Non-Veg) */}
        <div className="mx-auto max-w-md px-4 pb-3">
          <div className="flex gap-2">
            <DietChip label="All" active={diet === "all"} onClick={() => setDiet("all")} />
            <DietChip label="🟢 Veg" active={diet === "veg"} onClick={() => setDiet("veg")} />
            <DietChip label="🔴 Non-Veg" active={diet === "nonveg"} onClick={() => setDiet("nonveg")} />
          </div>
        </div>
      </header>

      {/* Items */}
      <section className="mx-auto max-w-md px-4 pt-4">
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-20 text-center text-muted-foreground">No dishes found.</p>
        ) : (
          <div className="space-y-3">
            {filtered.map((i, idx) => {
              const hasVariants = (i.variants?.length || 0) > 0;
              const inCart = !hasVariants ? cart.items.find((c) => c.menu_item_id === i.id && !c.variant_label) : null;
              const variantQty = hasVariants
                ? cart.items.filter((c) => c.menu_item_id === i.id).reduce((s, c) => s + c.quantity, 0)
                : 0;
              const minPrice = hasVariants
                ? Math.min(...i.variants!.map((v) => Number(v.price)))
                : Number(i.price);
              return (
                <article
                  key={i.id}
                  style={{ animationDelay: `${idx * 30}ms` }}
                  className="animate-fade-in-up flex gap-3 rounded-2xl bg-card p-3 shadow-soft transition-smooth hover:shadow-float"
                >
                  <div className="relative grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-secondary to-muted">
                    {i.image_url ? (
                      <img src={i.image_url} alt={i.name} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <span className="font-display text-3xl text-primary/40">★</span>
                    )}
                    {!i.is_available && (
                      <div className="absolute inset-0 grid place-items-center bg-foreground/70 text-[10px] font-bold uppercase tracking-wider text-background">
                        Sold Out
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col">
                    <div className="flex items-start gap-2">
                      <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-sm border ${i.is_veg ? "border-green-600" : "border-red-700"}`}>
                        <span className={`h-2 w-2 rounded-full ${i.is_veg ? "bg-green-600" : "bg-red-700"}`} />
                      </span>
                      <h3 className="font-semibold leading-tight text-foreground">{i.name}</h3>
                      {hasVariants && (
                        <span className="ml-auto rounded-full bg-gold/20 px-2 py-0.5 text-[10px] font-bold text-gold-foreground">
                          {i.variants!.length} options
                        </span>
                      )}
                    </div>
                    {i.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{i.description}</p>
                    )}
                    <div className="mt-auto flex items-center justify-between pt-2">
                      <span className="font-display text-lg font-bold text-foreground">
                        {hasVariants && <span className="mr-1 text-xs font-normal text-muted-foreground">from</span>}
                        {formatINR(minPrice)}
                      </span>
                      {hasVariants ? (
                        <Button size="sm" variant="hero" disabled={!i.is_available} onClick={() => handleAdd(i)}>
                          <Plus className="h-3.5 w-3.5" /> {variantQty > 0 ? `Add more (${variantQty})` : "Choose"}
                        </Button>
                      ) : inCart ? (
                        <div className="flex items-center gap-2 rounded-full bg-primary p-1 text-primary-foreground shadow-soft">
                          <button onClick={() => cart.setQuantity(inCart.key, inCart.quantity - 1)} className="grid h-7 w-7 place-items-center rounded-full bg-primary-foreground/15 tap-scale">
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[18px] text-center text-sm font-bold">{inCart.quantity}</span>
                          <button onClick={() => cart.setQuantity(inCart.key, inCart.quantity + 1)} className="grid h-7 w-7 place-items-center rounded-full bg-primary-foreground/15 tap-scale">
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <Button size="sm" variant="hero" disabled={!i.is_available} onClick={() => handleAdd(i)}>
                          <Plus className="h-3.5 w-3.5" /> Add
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Call Waiter */}
        <div className="mt-6">
          <CallWaiterButton tableNumber={tableNumber} sessionId={sessionId} />
        </div>
      </section>

      {/* Floating cart — always visible */}
      <FloatingCartBar tableNumber={tableNumber} />

      {pickerItem && (
        <VariantPicker
          open={!!pickerItem}
          onOpenChange={(v) => { if (!v) setPickerItem(null); }}
          itemName={pickerItem.name}
          variants={pickerItem.variants || []}
          onConfirm={(v) => { addToCart(pickerItem, v); setPickerItem(null); }}
        />
      )}
    </main>
  );
};

const DietChip = ({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) => (
  <button
    onClick={onClick}
    className={`flex-1 whitespace-nowrap rounded-full px-4 py-2.5 text-sm font-semibold transition-bounce ${
      active
        ? "bg-gradient-primary text-primary-foreground shadow-soft"
        : "bg-secondary text-secondary-foreground hover:bg-secondary/70"
    }`}
  >
    {label}
  </button>
);

export default Menu;
