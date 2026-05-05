import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, LogOut, Trash2, QrCode as QrIcon, Download, Wallet, CheckCircle2, ShieldCheck, Image as ImageIcon, Tags, FileSpreadsheet, BarChart3, Archive } from "lucide-react";
import * as XLSX from "xlsx";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { formatINR } from "@/lib/format";
import { StaffGate } from "@/components/StaffGate";
import { BrandMark } from "@/components/BrandMark";
import { QRCodeSVG } from "qrcode.react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";

const AdminDashboard = () => (
  <StaffGate allow={["admin"]}>
    <Inner />
  </StaffGate>
);

const Inner = () => {
  const [tab, setTab] = useState("bills");
  return (
    <main className="min-h-screen bg-gradient-warm pb-16">
      <header className="sticky top-0 z-30 glass border-b border-border/50">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <BrandMark />
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm"><Link to="/kitchen">Kitchen</Link></Button>
            <Button
              variant="outline" size="sm"
              onClick={async () => { await supabase.auth.signOut(); window.location.href = "/admin"; }}
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </Button>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-4 pt-6">
        <h1 className="font-display text-3xl font-bold">Admin Dashboard</h1>
        <p className="text-sm text-muted-foreground">Manage menu, tables, and watch orders flow.</p>

        <Tabs value={tab} onValueChange={setTab} className="mt-6">
          <TabsList className="grid w-full grid-cols-5 rounded-full bg-secondary p-1">
            <TabsTrigger value="bills" className="rounded-full">Bills</TabsTrigger>
            <TabsTrigger value="menu" className="rounded-full">Menu</TabsTrigger>
            <TabsTrigger value="tables" className="rounded-full">Tables & QR</TabsTrigger>
            <TabsTrigger value="orders" className="rounded-full">Orders</TabsTrigger>
            <TabsTrigger value="settings" className="rounded-full">Settings</TabsTrigger>
          </TabsList>
          <TabsContent value="bills" className="mt-6"><CounterBills /></TabsContent>
          <TabsContent value="menu" className="mt-6"><MenuManager /></TabsContent>
          <TabsContent value="tables" className="mt-6"><TablesManager /></TabsContent>
          <TabsContent value="orders" className="mt-6"><OrdersOverview /></TabsContent>
          <TabsContent value="settings" className="mt-6"><SettingsPanel /></TabsContent>
        </Tabs>
      </section>
    </main>
  );
};

/* -------- MENU MANAGER (simple price editor) --------
   Admin only edits Regular / Large prices and availability inline.
   Adding new dishes still works via the small "+ Add dish" form.
*/
const MenuManager = () => {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // Local in-progress edits keyed by item id: { regular: string, large: string }
  const [drafts, setDrafts] = useState<Record<string, { regular: string; large: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase.from("menu_items").select("*").order("sort_order").order("name");
    const list = data || [];
    setItems(list);
    // Seed drafts from current variants (or fall back to base price for Regular)
    const next: Record<string, { regular: string; large: string }> = {};
    list.forEach((it: any) => {
      const v = Array.isArray(it.variants) ? it.variants : [];
      const reg = v.find((x: any) => String(x.label).toLowerCase() === "regular");
      const lg = v.find((x: any) => String(x.label).toLowerCase() === "large");
      next[it.id] = {
        regular: String(reg?.price ?? it.price ?? ""),
        // Large is OPTIONAL — leave blank if admin hasn't set it
        large: lg?.price != null ? String(lg.price) : "",
      };
    });
    setDrafts(next);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const setDraft = (id: string, key: "regular" | "large", val: string) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id], [key]: val } }));

  const savePrices = async (it: any) => {
    const d = drafts[it.id];
    const reg = Number(d.regular);
    const hasLarge = d.large.trim() !== "";
    const lg = Number(d.large);
    if (!reg || reg <= 0) {
      toast.error("Enter a valid Regular price");
      return;
    }
    if (hasLarge && (!lg || lg <= 0)) {
      toast.error("Large price must be greater than 0 (or leave it blank)");
      return;
    }
    // If only Regular exists, store empty variants — customer sees a simple "Add" with one price.
    // If Large is set, store both so customer is prompted to choose.
    const variants = hasLarge
      ? [{ label: "Regular", price: reg }, { label: "Large", price: lg }]
      : [];
    setSavingId(it.id);
    const { error } = await supabase
      .from("menu_items")
      .update({
        price: reg, // keep base price in sync with Regular
        variants: variants as any,
      })
      .eq("id", it.id);
    setSavingId(null);
    if (error) toast.error(error.message);
    else { toast.success(`${it.name} prices updated`); load(); }
  };

  const toggleAvail = async (id: string, val: boolean) => {
    const { error } = await supabase.from("menu_items").update({ is_available: val }).eq("id", id);
    if (error) toast.error(error.message);
    else { toast.success(val ? "Marked available" : "Marked sold out"); load(); }
  };

  const remove = async (id: string, name: string) => {
    if (!confirm(`Delete "${name}"?`)) return;
    const { error } = await supabase.from("menu_items").delete().eq("id", id);
    if (error) toast.error(error.message);
    else { toast.success("Deleted"); load(); }
  };

  // Split veg / non-veg for clarity
  const veg = items.filter((i) => i.is_veg);
  const nonveg = items.filter((i) => !i.is_veg);

  return (
    <div className="space-y-6">
      <AddDishCard onAdded={load} />

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted" />)}
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-2xl bg-card p-8 text-center text-sm text-muted-foreground shadow-soft">
          No dishes yet. Add your first dish above.
        </p>
      ) : (
        <>
          <PriceSection title="🟢 Veg" items={veg} drafts={drafts} setDraft={setDraft}
            savePrices={savePrices} toggleAvail={toggleAvail} remove={remove} savingId={savingId} reload={load} />
          <PriceSection title="🔴 Non-Veg" items={nonveg} drafts={drafts} setDraft={setDraft}
            savePrices={savePrices} toggleAvail={toggleAvail} remove={remove} savingId={savingId} reload={load} />
        </>
      )}
    </div>
  );
};

// Normalize URLs from common sources (Google Drive share -> direct view)
const normalizeImageUrl = (raw: string): string => {
  const url = raw.trim();
  if (!url) return url;
  // Google Drive: https://drive.google.com/file/d/<ID>/view?usp=sharing
  const driveFile = url.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (driveFile) return `https://drive.google.com/uc?export=view&id=${driveFile[1]}`;
  // Google Drive: https://drive.google.com/open?id=<ID>
  const driveOpen = url.match(/drive\.google\.com\/open\?id=([^&]+)/);
  if (driveOpen) return `https://drive.google.com/uc?export=view&id=${driveOpen[1]}`;
  return url;
};

const isValidHttpUrl = (s: string): boolean => {
  try { const u = new URL(s); return u.protocol === "http:" || u.protocol === "https:"; }
  catch { return false; }
};

const ItemImageCell = ({ item, onUpdated }: { item: any; onUpdated: () => void }) => {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");

  const save = async () => {
    const normalized = normalizeImageUrl(url);
    if (!isValidHttpUrl(normalized)) { toast.error("Enter a valid http(s) image URL"); return; }
    setBusy(true);
    try {
      const { error } = await supabase.from("menu_items").update({ image_url: normalized }).eq("id", item.id);
      if (error) throw error;
      toast.success("Photo updated");
      setOpen(false); setUrl("");
      onUpdated();
    } catch (err: any) {
      toast.error(err?.message || "Update failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => { setUrl(item.image_url || ""); setOpen((v) => !v); }}
        className="relative grid h-14 w-14 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-xl border border-border bg-secondary tap-scale"
      >
        {item.image_url ? (
          <img src={item.image_url} alt={item.name} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <ImageIcon className="h-5 w-5 text-muted-foreground" />
        )}
        <span className="absolute inset-x-0 bottom-0 bg-foreground/70 py-0.5 text-center text-[9px] font-bold uppercase tracking-wider text-background">
          {busy ? "…" : item.image_url ? "Edit" : "Add URL"}
        </span>
      </button>
      {open && (
        <div className="absolute left-0 top-full z-20 mt-2 w-72 rounded-xl border border-border bg-popover p-3 shadow-lg">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Image URL</p>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://… (Drive, Imgur, any source)"
            className="h-9 w-full rounded-lg border border-border bg-background px-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          <div className="mt-2 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setUrl(""); }}>Cancel</Button>
            <Button size="sm" variant="hero" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
          </div>
        </div>
      )}
    </div>
  );
};

const PriceSection = ({ title, items, drafts, setDraft, savePrices, toggleAvail, remove, savingId, reload }: any) => {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="mb-2 font-display text-lg font-bold">{title} <span className="text-sm font-normal text-muted-foreground">({items.length})</span></h3>
      <div className="space-y-2">
        {items.map((it: any) => {
          const d = drafts[it.id] || { regular: "", large: "" };
          const original = Array.isArray(it.variants) ? it.variants : [];
          const origReg = original.find((x: any) => String(x.label).toLowerCase() === "regular")?.price ?? it.price;
          const origLg = original.find((x: any) => String(x.label).toLowerCase() === "large")?.price;
          const draftLgNum = d.large.trim() === "" ? null : Number(d.large);
          const origLgNum = origLg != null ? Number(origLg) : null;
          const dirty = Number(d.regular) !== Number(origReg) || draftLgNum !== origLgNum;
          return (
            <article key={it.id} className="rounded-2xl bg-card p-3 shadow-soft sm:p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                {/* Image */}
                <ItemImageCell item={it} onUpdated={reload} />

                {/* Name */}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{it.name}</p>
                  {!it.image_url && (
                    <span className="mt-0.5 inline-block rounded-full bg-gold/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold-foreground">
                      No photo
                    </span>
                  )}
                  {!it.is_available && (
                    <span className="ml-1 mt-0.5 inline-block rounded-full bg-destructive/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-destructive">
                      Sold out
                    </span>
                  )}
                </div>

                {/* Price inputs — Large is optional */}
                <div className="flex gap-2">
                  <PriceInput label="Regular" value={d.regular} onChange={(v) => setDraft(it.id, "regular", v)} />
                  <PriceInput label="Large (optional)" value={d.large} onChange={(v) => setDraft(it.id, "large", v)} placeholder="—" />
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant={dirty ? "hero" : "outline"}
                    disabled={!dirty || savingId === it.id}
                    onClick={() => savePrices(it)}
                  >
                    {savingId === it.id ? "Saving…" : dirty ? "Save" : "Saved"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => toggleAvail(it.id, !it.is_available)}
                    title={it.is_available ? "Mark sold out" : "Mark available"}
                  >
                    {it.is_available ? "Hide" : "Show"}
                  </Button>
                  <Button size="icon" variant="ghost" onClick={() => remove(it.id, it.name)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

const PriceInput = ({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <label className="flex flex-col">
    <span className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
    <div className="relative">
      <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">₹</span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-24 rounded-xl border border-border bg-background pl-5 pr-2 text-sm font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
      />
    </div>
  </label>
);

const AddDishCard = ({ onAdded }: { onAdded: () => void }) => {
  const [name, setName] = useState("");
  const [isVeg, setIsVeg] = useState(false);
  const [regular, setRegular] = useState("");
  const [large, setLarge] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [categories, setCategories] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from("categories").select("*").order("sort_order").order("name")
      .then(({ data }) => setCategories(data || []));
  }, []);

  const normalizedPreview = imageUrl ? normalizeImageUrl(imageUrl) : "";

  const submit = async () => {
    const reg = Number(regular);
    const hasLarge = large.trim() !== "";
    const lg = Number(large);
    if (!name.trim()) { toast.error("Dish name is required"); return; }
    const normalized = normalizeImageUrl(imageUrl);
    if (!isValidHttpUrl(normalized)) { toast.error("Please paste a valid image URL"); return; }
    if (!reg || reg <= 0) { toast.error("Enter a Regular price"); return; }
    if (hasLarge && (!lg || lg <= 0)) { toast.error("Large price must be > 0 (or leave blank)"); return; }
    setBusy(true);
    try {
      const variants = hasLarge
        ? [{ label: "Regular", price: reg }, { label: "Large", price: lg }]
        : [];
      const { error } = await supabase.from("menu_items").insert({
        name: name.trim(),
        price: reg,
        is_veg: isVeg,
        is_available: true,
        image_url: normalized,
        category_id: categoryId || null,
        variants: variants as any,
      });
      if (error) throw error;
      toast.success("Dish added");
      setName(""); setRegular(""); setLarge(""); setIsVeg(false);
      setImageUrl(""); setCategoryId("");
      onAdded();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add dish");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl bg-card p-4 shadow-soft">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Add a new dish</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:flex-wrap">
        <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl border-2 border-dashed border-border bg-secondary">
          {normalizedPreview ? (
            <img src={normalizedPreview} alt="preview" className="h-full w-full object-cover" />
          ) : (
            <div className="flex flex-col items-center gap-1 text-muted-foreground">
              <ImageIcon className="h-5 w-5" />
              <span className="text-[9px] font-bold uppercase tracking-wider">URL*</span>
            </div>
          )}
        </div>
        <label className="flex flex-1 min-w-[160px] flex-col">
          <span className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Name</span>
          <input
            value={name} onChange={(e) => setName(e.target.value)}
            placeholder="Chicken Popcorn"
            className="h-10 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </label>
        <label className="flex flex-1 min-w-[200px] flex-col">
          <span className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Image URL</span>
          <input
            value={imageUrl} onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://… (Drive, Imgur, any)"
            className="h-10 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </label>
        <label className="flex min-w-[150px] flex-col">
          <span className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Category</span>
          <select
            value={categoryId} onChange={(e) => setCategoryId(e.target.value)}
            className="h-10 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          >
            <option value="">— None —</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <PriceInput label="Regular" value={regular} onChange={setRegular} />
        <PriceInput label="Large (optional)" value={large} onChange={setLarge} placeholder="—" />
        <label className="flex items-center gap-2 px-1 text-sm">
          <input type="checkbox" checked={isVeg} onChange={(e) => setIsVeg(e.target.checked)} className="h-4 w-4 accent-primary" />
          Veg
        </label>
        <Button variant="hero" onClick={submit} disabled={busy}>
          <Plus className="h-4 w-4" /> {busy ? "Adding…" : "Add"}
        </Button>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">Paste any public image URL — Google Drive share links are auto-converted. Manage categories from the Pro Admin panel.</p>
    </div>
  );
};

const inputCls = "h-11 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block">
    <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
    {children}
  </label>
);


/* -------- TABLES & QR -------- */
const TablesManager = () => {
  const [tables, setTables] = useState<any[]>([]);
  const [num, setNum] = useState("");
  const [label, setLabel] = useState("");
  const [qrFor, setQrFor] = useState<any | null>(null);

  const load = async () => {
    const { data } = await supabase.from("restaurant_tables").select("*").order("table_number");
    setTables(data || []);
  };
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!num) return;
    const { error } = await supabase.from("restaurant_tables").insert({
      table_number: Number(num), label: label || null,
    });
    if (error) toast.error(error.message); else { setNum(""); setLabel(""); load(); }
  };

  const remove = async (id: string) => {
    if (!confirm("Remove table?")) return;
    const { error } = await supabase.from("restaurant_tables").delete().eq("id", id);
    if (error) toast.error(error.message); else load();
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl bg-card p-4 shadow-soft">
        <Field label="Number"><input type="number" className={inputCls + " w-28"} value={num} onChange={(e) => setNum(e.target.value)} /></Field>
        <Field label="Label (optional)"><input className={inputCls + " w-48"} value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <Button variant="hero" onClick={add}><Plus /> Add Table</Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tables.map((t) => (
          <article key={t.id} className="rounded-2xl bg-card p-4 shadow-soft hover-lift">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-display text-2xl font-bold">Table {t.table_number}</p>
                {t.label && <p className="text-xs text-muted-foreground">{t.label}</p>}
              </div>
              <Button variant="ghost" size="icon" onClick={() => remove(t.id)}><Trash2 className="h-4 w-4" /></Button>
            </div>
            <Button variant="gold" size="sm" className="mt-3 w-full" onClick={() => setQrFor(t)}>
              <QrIcon className="h-4 w-4" /> Show QR
            </Button>
          </article>
        ))}
      </div>

      <Dialog open={!!qrFor} onOpenChange={(v) => !v && setQrFor(null)}>
        {qrFor && <QrDialog table={qrFor} />}
      </Dialog>
    </div>
  );
};

const QrDialog = ({ table }: { table: any }) => {
  const url = `${window.location.origin}/menu?table=${table.table_number}`;
  const downloadPng = () => {
    const svg = document.getElementById("qr-svg") as unknown as SVGSVGElement;
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([xml], { type: "image/svg+xml" });
    const blobUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 800; canvas.height = 800;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 800, 800);
      ctx.drawImage(img, 50, 50, 700, 700);
      canvas.toBlob((b) => {
        if (!b) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(b);
        a.download = `table-${table.table_number}-qr.png`;
        a.click();
      });
      URL.revokeObjectURL(blobUrl);
    };
    img.src = blobUrl;
  };

  return (
    <DialogContent className="max-w-sm">
      <DialogHeader><DialogTitle>Table {table.table_number} QR</DialogTitle></DialogHeader>
      <div className="flex flex-col items-center gap-4">
        <div className="rounded-2xl bg-card p-5 shadow-elegant">
          <QRCodeSVG id="qr-svg" value={url} size={220} fgColor="#a31c1c" level="H" includeMargin />
        </div>
        <p className="break-all rounded-lg bg-secondary p-2 text-center text-xs text-muted-foreground">{url}</p>
        <Button variant="hero" onClick={downloadPng}><Download /> Download PNG</Button>
      </div>
    </DialogContent>
  );
};

/* -------- ORDERS OVERVIEW -------- */
const OrdersOverview = () => {
  const [orders, setOrders] = useState<any[]>([]);
  const [monthOrders, setMonthOrders] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [openReport, setOpenReport] = useState<any | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = async () => {
    const { data: recent } = await supabase
      .from("orders").select("*")
      .order("created_at", { ascending: false }).limit(50);
    setOrders(recent || []);

    const start = new Date();
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    const { data: month } = await supabase
      .from("orders")
      .select("id,total,is_paid,status,created_at")
      .gte("created_at", start.toISOString())
      .neq("status", "cancelled");
    setMonthOrders(month || []);

    const { data: rpts } = await supabase
      .from("monthly_reports").select("*").order("period_start", { ascending: false });
    setReports(rpts || []);
  };

  useEffect(() => {
    load();
    const ch = supabase.channel("admin-orders")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  const earnings = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(startOfDay);
    const day = (startOfDay.getDay() + 6) % 7;
    startOfWeek.setDate(startOfDay.getDate() - day);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const paid = monthOrders.filter((o) => o.is_paid);
    const sum = (list: any[]) => list.reduce((s, o) => s + Number(o.total || 0), 0);
    const inRange = (from: Date) => paid.filter((o) => new Date(o.created_at) >= from);

    return {
      today: { count: inRange(startOfDay).length, revenue: sum(inRange(startOfDay)) },
      week:  { count: inRange(startOfWeek).length, revenue: sum(inRange(startOfWeek)) },
      month: { count: inRange(startOfMonth).length, revenue: sum(inRange(startOfMonth)) },
      activeNow: orders.filter((o) => ["pending", "preparing", "ready"].includes(o.status)).length,
    };
  }, [monthOrders, orders]);

  /** Build the previous-month report: aggregate orders + items, save snapshot, download xlsx. */
  const exportLastMonth = async () => {
    setExporting(true);
    try {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 1);
      const label = start.toLocaleString("en-IN", { month: "long", year: "numeric" });

      const { data: ordersRange, error: oErr } = await supabase
        .from("orders").select("*")
        .gte("created_at", start.toISOString())
        .lt("created_at", end.toISOString())
        .neq("status", "cancelled")
        .order("created_at", { ascending: true });
      if (oErr) throw oErr;

      const ids = (ordersRange || []).map((o) => o.id);
      let items: any[] = [];
      if (ids.length) {
        const { data: it, error: iErr } = await supabase
          .from("order_items").select("*").in("order_id", ids);
        if (iErr) throw iErr;
        items = it || [];
      }

      const paidOrders = (ordersRange || []).filter((o) => o.is_paid);
      const totalRevenue = paidOrders.reduce((s, o) => s + Number(o.total || 0), 0);
      const totalOrders = (ordersRange || []).length;
      const paidCount = paidOrders.length;
      const totalItems = items.reduce((s, i) => s + Number(i.quantity || 0), 0);
      const aov = paidCount ? totalRevenue / paidCount : 0;

      // Per-item analysis
      const itemMap = new Map<string, { name: string; qty: number; revenue: number; orders: Set<string> }>();
      items.forEach((i) => {
        const key = `${i.name}${i.variant_label ? ` (${i.variant_label})` : ""}`;
        const cur = itemMap.get(key) || { name: key, qty: 0, revenue: 0, orders: new Set() };
        cur.qty += Number(i.quantity || 0);
        cur.revenue += Number(i.unit_price || 0) * Number(i.quantity || 0);
        cur.orders.add(i.order_id);
        itemMap.set(key, cur);
      });
      const itemBreakdown = Array.from(itemMap.values())
        .map((v) => ({ item: v.name, quantity: v.qty, revenue: v.revenue, orders: v.orders.size }))
        .sort((a, b) => b.revenue - a.revenue);

      const overall = {
        revenue: totalRevenue,
        orders: totalOrders,
        paid_orders: paidCount,
        unpaid_orders: totalOrders - paidCount,
        items_sold: totalItems,
        avg_order_value: aov,
      };

      // Persist snapshot (so admin can revisit later)
      const periodStart = start.toISOString().slice(0, 10);
      const periodEnd = new Date(end.getTime() - 1).toISOString().slice(0, 10);
      const { data: auth } = await supabase.auth.getUser();
      await supabase.from("monthly_reports").upsert({
        period_start: periodStart, period_end: periodEnd, label,
        total_revenue: totalRevenue, total_orders: totalOrders, total_items: totalItems,
        avg_order_value: aov, overall, item_breakdown: itemBreakdown,
        created_by: auth?.user?.id ?? null,
      }, { onConflict: "period_start,period_end" });

      // Build workbook
      const wb = XLSX.utils.book_new();
      const summary = [
        ["Period", label],
        ["From", periodStart],
        ["To", periodEnd],
        [],
        ["Total revenue (paid)", totalRevenue],
        ["Total orders", totalOrders],
        ["Paid orders", paidCount],
        ["Unpaid orders", totalOrders - paidCount],
        ["Items sold", totalItems],
        ["Avg order value", Number(aov.toFixed(2))],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "Summary");

      const ordersSheet = (ordersRange || []).map((o) => ({
        OrderId: o.id, Table: o.table_number, Customer: o.customer_name || "",
        Status: o.status, Paid: o.is_paid ? "Yes" : "No",
        Payment: o.payment_method || "", Total: Number(o.total || 0),
        CreatedAt: new Date(o.created_at).toLocaleString(),
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ordersSheet), "Orders");

      const itemsSheet = items.map((i) => ({
        OrderId: i.order_id, Item: i.name, Variant: i.variant_label || "",
        UnitPrice: Number(i.unit_price), Qty: i.quantity,
        Subtotal: Number(i.unit_price) * Number(i.quantity),
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(itemsSheet), "Items");

      XLSX.utils.book_append_sheet(
        wb, XLSX.utils.json_to_sheet(itemBreakdown), "Item Analysis"
      );

      XLSX.writeFile(wb, `report-${periodStart}_to_${periodEnd}.xlsx`);
      toast.success(`Exported & saved: ${label}`);
      load();
    } catch (e: any) {
      toast.error(e.message || "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const deleteReport = async (id: string) => {
    if (!confirm("Delete this saved report?")) return;
    const { error } = await supabase.from("monthly_reports").delete().eq("id", id);
    if (error) toast.error(error.message); else { toast.success("Deleted"); load(); }
  };

  return (
    <div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <EarningCard label="Today" revenue={earnings.today.revenue} count={earnings.today.count} accent />
        <EarningCard label="This week" revenue={earnings.week.revenue} count={earnings.week.count} />
        <EarningCard label="This month" revenue={earnings.month.revenue} count={earnings.month.count} />
        <Stat label="Active now" value={earnings.activeNow} />
      </div>
      <p className="mb-3 text-[11px] text-muted-foreground">
        Earnings include paid orders only · cancelled orders excluded
      </p>

      {/* Monthly export + saved reports */}
      <div className="mb-4 rounded-2xl bg-card p-4 shadow-soft">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-primary text-primary-foreground">
              <BarChart3 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold">Monthly analysis</h3>
              <p className="text-[11px] text-muted-foreground">Export last month to Excel and keep a saved snapshot.</p>
            </div>
          </div>
          <Button variant="hero" size="sm" disabled={exporting} onClick={exportLastMonth}>
            <FileSpreadsheet className="h-4 w-4" />
            {exporting ? "Exporting…" : "Export last month"}
          </Button>
        </div>

        {reports.length === 0 ? (
          <p className="rounded-xl bg-secondary/40 p-3 text-xs text-muted-foreground">
            No saved reports yet. Click "Export last month" to create the first one.
          </p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-xl bg-secondary/30">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="font-semibold">{r.label}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {r.total_orders} orders · {formatINR(Number(r.total_revenue))} · {r.total_items} items
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setOpenReport(r)}>
                    <Archive className="h-4 w-4" /> View
                  </Button>
                  <Button size="icon" variant="ghost" onClick={() => deleteReport(r.id)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl bg-card shadow-soft">
        <table className="w-full text-sm">
          <thead className="bg-secondary text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr><th className="p-3">Order</th><th className="p-3">Table</th><th className="p-3">Status</th><th className="p-3">Total</th><th className="p-3">Paid</th><th className="p-3">Time</th></tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="border-t border-border/60">
                <td className="p-3 font-mono text-xs">{o.id.slice(0, 8)}</td>
                <td className="p-3 font-semibold">T{o.table_number}</td>
                <td className="p-3"><StatusPill s={o.status} /></td>
                <td className="p-3 font-semibold">{formatINR(Number(o.total))}</td>
                <td className="p-3">{o.is_paid ? "✓" : "—"}</td>
                <td className="p-3 text-muted-foreground">{new Date(o.created_at).toLocaleTimeString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog open={!!openReport} onOpenChange={(v) => !v && setOpenReport(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{openReport?.label} — analysis</DialogTitle></DialogHeader>
          {openReport && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="Revenue" value={formatINR(Number(openReport.total_revenue))} />
                <Stat label="Orders" value={openReport.total_orders} />
                <Stat label="Items" value={openReport.total_items} />
                <Stat label="AOV" value={formatINR(Number(openReport.avg_order_value))} />
              </div>
              <div>
                <h4 className="mb-2 font-display text-sm font-bold">Top items</h4>
                <div className="max-h-72 overflow-auto rounded-xl bg-secondary/30">
                  <table className="w-full text-xs">
                    <thead className="bg-secondary text-left uppercase tracking-wider text-muted-foreground">
                      <tr><th className="p-2">Item</th><th className="p-2">Qty</th><th className="p-2">Orders</th><th className="p-2">Revenue</th></tr>
                    </thead>
                    <tbody>
                      {(openReport.item_breakdown || []).map((it: any, i: number) => (
                        <tr key={i} className="border-t border-border/60">
                          <td className="p-2 font-semibold">{it.item}</td>
                          <td className="p-2">{it.quantity}</td>
                          <td className="p-2">{it.orders}</td>
                          <td className="p-2">{formatINR(Number(it.revenue))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

const EarningCard = ({ label, revenue, count, accent }: { label: string; revenue: number; count: number; accent?: boolean }) => (
  <div className={`rounded-2xl p-4 shadow-soft ${accent ? "bg-gradient-primary text-primary-foreground" : "bg-card"}`}>
    <p className={`text-[11px] uppercase tracking-wider ${accent ? "opacity-80" : "text-muted-foreground"}`}>{label}</p>
    <p className="mt-1 font-display text-2xl font-bold">{formatINR(revenue)}</p>
    <p className={`mt-0.5 text-xs ${accent ? "opacity-80" : "text-muted-foreground"}`}>
      {count} {count === 1 ? "order" : "orders"}
    </p>
  </div>
);

const Stat = ({ label, value }: any) => (
  <div className="rounded-2xl bg-card p-4 shadow-soft">
    <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
    <p className="mt-1 font-display text-2xl font-bold">{value}</p>
  </div>
);

const StatusPill = ({ s }: { s: string }) => {
  const map: Record<string, string> = {
    pending: "bg-secondary text-foreground",
    preparing: "bg-gold/20 text-gold-foreground",
    ready: "bg-primary/15 text-primary",
    served: "bg-secondary text-muted-foreground",
    cancelled: "bg-destructive/15 text-destructive",
  };
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${map[s] || "bg-secondary"}`}>{s}</span>;
};

/* -------- COUNTER BILLS — clear cash payments & unpaid orders --------
   Shows unpaid orders so admin can confirm "bill cleared" once cash is collected.
   Cash-at-counter orders arrive flagged payment_method='cash_pending' and
   bubble to the top with a red highlight. */
const CounterBills = () => {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    const { data } = await supabase
      .from("orders")
      .select("*")
      .eq("is_paid", false)
      .order("created_at", { ascending: false });
    setOrders(data || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
    const ch = supabase.channel("admin-bills")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  const clearBill = async (o: any) => {
    setBusyId(o.id);
    const { error } = await supabase
      .from("orders")
      .update({ is_paid: true, payment_method: o.payment_method === "cash_pending" ? "cash" : (o.payment_method || "cash") })
      .eq("id", o.id);
    setBusyId(null);
    if (error) toast.error(error.message);
    else toast.success(`Bill #${o.id.slice(0, 8)} cleared`);
  };

  // Group by table for easier collection
  const byTable = useMemo(() => {
    const map = new Map<number, any[]>();
    orders.forEach((o) => {
      const list = map.get(o.table_number) || [];
      list.push(o);
      map.set(o.table_number, list);
    });
    // Sort tables: those with cash_pending first
    return Array.from(map.entries()).sort(([, a], [, b]) => {
      const aPending = a.some((o) => o.payment_method === "cash_pending") ? 0 : 1;
      const bPending = b.some((o) => o.payment_method === "cash_pending") ? 0 : 1;
      return aPending - bPending;
    });
  }, [orders]);

  const totalDue = orders.reduce((s, o) => s + Number(o.total), 0);
  const cashPendingCount = orders.filter((o) => o.payment_method === "cash_pending").length;

  if (loading) {
    return <div className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />)}</div>;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Cash to collect" value={cashPendingCount} />
        <Stat label="Unpaid orders" value={orders.length} />
        <Stat label="Total due" value={formatINR(totalDue)} />
      </div>

      {orders.length === 0 ? (
        <div className="rounded-2xl bg-card p-10 text-center shadow-soft">
          <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
          <p className="mt-2 font-display text-lg font-bold">All bills cleared 🎉</p>
          <p className="text-sm text-muted-foreground">No outstanding payments right now.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {byTable.map(([tableNum, list]) => {
            const tableTotal = list.reduce((s, o) => s + Number(o.total), 0);
            const hasPending = list.some((o) => o.payment_method === "cash_pending");
            return (
              <article
                key={tableNum}
                className={`rounded-2xl bg-card p-4 shadow-soft ${hasPending ? "ring-2 ring-primary" : ""}`}
              >
                <header className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-xl font-bold">Table {tableNum}</span>
                    {hasPending && (
                      <span className="rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary-foreground">
                        💵 Cash awaited
                      </span>
                    )}
                  </div>
                  <span className="font-display text-lg font-bold text-primary">{formatINR(tableTotal)}</span>
                </header>
                <div className="space-y-2">
                  {list.map((o) => (
                    <div key={o.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-secondary/40 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs text-muted-foreground">#{o.id.slice(0, 8).toUpperCase()}</p>
                        <p className="text-sm font-semibold">
                          {o.customer_name || "Guest"} • {formatINR(Number(o.total))}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {new Date(o.created_at).toLocaleTimeString()} •{" "}
                          {o.payment_method === "cash_pending" ? "Cash at counter" : (o.payment_method || "Not chosen")}
                        </p>
                      </div>
                      <Button
                        variant="hero"
                        size="sm"
                        disabled={busyId === o.id}
                        onClick={() => clearBill(o)}
                      >
                        <Wallet className="h-4 w-4" />
                        {busyId === o.id ? "Clearing…" : "Bill cleared"}
                      </Button>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* -------- SETTINGS — admin-controlled feature flags --------
   Currently exposes the "Require Order OTP" toggle. When ON, every newly
   placed order is held until staff types the customer's 4-digit code on the
   Kitchen screen. When OFF, orders flow straight through. */
const SettingsPanel = () => {
  const [requireOtp, setRequireOtp] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from("app_settings").select("require_order_otp").eq("id", true).maybeSingle()
      .then(({ data }) => setRequireOtp(!!data?.require_order_otp));
  }, []);

  const toggle = async (next: boolean) => {
    setSaving(true);
    const prev = requireOtp;
    setRequireOtp(next);
    const { error } = await supabase
      .from("app_settings")
      .update({ require_order_otp: next, updated_at: new Date().toISOString() })
      .eq("id", true);
    setSaving(false);
    if (error) {
      setRequireOtp(prev);
      toast.error(error.message);
    } else {
      toast.success(next ? "OTP verification enabled" : "OTP verification disabled");
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-card p-5 shadow-soft">
        <div className="flex items-start gap-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-primary text-primary-foreground shadow-soft">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold">Require Order OTP</h3>
                <p className="text-xs text-muted-foreground">
                  Customers see a 4-digit code after placing an order.
                  Staff must enter the code on the Kitchen screen to release the order.
                </p>
              </div>
              <Switch
                checked={!!requireOtp}
                onCheckedChange={toggle}
                disabled={requireOtp === null || saving}
              />
            </div>
            <div className="mt-3 rounded-xl bg-secondary/50 p-3 text-xs">
              <p className="font-semibold">
                Current state:{" "}
                <span className={requireOtp ? "text-primary" : "text-muted-foreground"}>
                  {requireOtp === null ? "Loading…" : requireOtp ? "ON — staff verifies every order" : "OFF — orders go straight to the kitchen"}
                </span>
              </p>
            </div>
          </div>
        </div>
      </div>

      <AdminCategoriesPanel />
    </div>
  );
};

/* -------- Categories CRUD inside Admin Settings -------- */
const AdminCategoriesPanel = () => {
  const [list, setList] = useState<any[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data } = await supabase.from("categories").select("*").order("sort_order").order("name");
    setList(data || []);
  };
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const { error } = await supabase.from("categories").insert({ name: name.trim(), sort_order: list.length });
    setBusy(false);
    if (error) toast.error(error.message);
    else { setName(""); toast.success("Category added"); load(); }
  };

  const rename = async (id: string, current: string) => {
    const next = prompt("Rename category", current);
    if (!next || next.trim() === current) return;
    const { error } = await supabase.from("categories").update({ name: next.trim() }).eq("id", id);
    if (error) toast.error(error.message); else { toast.success("Renamed"); load(); }
  };

  const remove = async (id: string, n: string) => {
    if (!confirm(`Delete category "${n}"? Items will become uncategorised.`)) return;
    const { error } = await supabase.from("categories").delete().eq("id", id);
    if (error) toast.error(error.message); else { toast.success("Deleted"); load(); }
  };

  return (
    <div className="rounded-2xl bg-card p-5 shadow-soft">
      <div className="mb-4 flex items-start gap-4">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-primary text-primary-foreground shadow-soft">
          <Tags className="h-5 w-5" />
        </div>
        <div>
          <h3 className="font-display text-lg font-bold">Menu Categories</h3>
          <p className="text-xs text-muted-foreground">Used in the "Add dish" dropdown and on the customer menu.</p>
        </div>
      </div>

      <div className="mb-3 flex gap-2">
        <input
          value={name} onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Starters, Beverages…"
          className="h-10 flex-1 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <Button variant="hero" onClick={add} disabled={busy || !name.trim()}>
          <Plus className="h-4 w-4" /> Add
        </Button>
      </div>

      {list.length === 0 ? (
        <p className="rounded-xl bg-secondary/40 p-3 text-sm text-muted-foreground">No categories yet.</p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-xl bg-secondary/30">
          {list.map((c) => (
            <li key={c.id} className="flex items-center justify-between p-3">
              <span className="font-semibold">{c.name}</span>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => rename(c.id, c.name)}>Rename</Button>
                <Button size="icon" variant="ghost" onClick={() => remove(c.id, c.name)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default AdminDashboard;
