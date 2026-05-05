import { useEffect, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { ArrowLeft, CreditCard, Smartphone, Wallet, Clock } from "lucide-react";
import { formatINR } from "@/lib/format";
import { toast } from "sonner";
import { BrandMark } from "@/components/BrandMark";
import { useCart } from "@/contexts/CartContext";

type OrderItem = {
  id: string; name: string; quantity: number; unit_price: number; variant_label: string | null;
};

const Pay = () => {
  const { id } = useParams();
  const nav = useNavigate();
  const [order, setOrder] = useState<any>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [busy, setBusy] = useState(false);
  const cart = useCart();

  useEffect(() => {
    if (!id) return;
    (async () => {
      const [{ data: o }, { data: its }] = await Promise.all([
        supabase.from("orders").select("*").eq("id", id).maybeSingle(),
        supabase.from("order_items").select("*").eq("order_id", id),
      ]);
      setOrder(o);
      setItems((its as OrderItem[]) || []);
    })();
  }, [id]);

  const markPaid = async (method: string) => {
    setBusy(true);
    // Cash at counter is NOT paid yet — staff must clear the bill from the admin dashboard.
    const isCash = method === "cash";
    const { error } = await supabase
      .from("orders")
      .update({
        is_paid: !isCash,
        payment_method: isCash ? "cash_pending" : method,
      })
      .eq("id", id!);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    cart.clear();
    if (isCash) {
      toast.success("Please pay at the counter — staff will confirm 💁");
      nav(`/track/${id}`);
    } else {
      toast.success("Payment recorded! Thank you 🙏");
      nav(`/feedback/${id}`);
    }
  };

  const payLater = async () => {
    // Mark this order as awaiting counter payment so it shows up in admin.
    await supabase
      .from("orders")
      .update({ payment_method: "cash_pending" })
      .eq("id", id!)
      .is("payment_method", null);
    toast.info("No problem — pay at the counter when you're done.");
    nav(`/track/${id}`);
  };

  if (!order) return null;

  const subtotal = items.reduce((s, i) => s + Number(i.unit_price) * i.quantity, 0);
  const taxes = Math.round(subtotal * 0.05); // 5% GST illustrative
  const grandTotal = Number(order.total) || subtotal + taxes;

  return (
    <main className="min-h-screen bg-gradient-warm pb-10">
      <header className="glass border-b border-border/50">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3">
          <Link to={`/track/${id}`} className="grid h-10 w-10 place-items-center rounded-full bg-secondary tap-scale">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <BrandMark />
          <span className="w-10" />
        </div>
      </header>

      <section className="mx-auto max-w-md px-5 pt-6 animate-fade-in-up">
        <h1 className="font-display text-3xl font-bold">Your Bill</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Order #{order.id.slice(0, 8)} • Table {order.table_number}
          {order.customer_name && ` • ${order.customer_name}`}
        </p>

        {/* Itemised bill */}
        <div className="mt-5 rounded-3xl bg-card p-5 shadow-soft">
          <h2 className="font-display text-lg font-bold">Items</h2>
          <ul className="mt-3 divide-y divide-border/60">
            {items.map((i) => (
              <li key={i.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="flex-1 pr-3">
                  <p className="font-semibold">
                    {i.name}
                    {i.variant_label && (
                      <span className="ml-1.5 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold text-primary">
                        {i.variant_label}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {i.quantity} × {formatINR(Number(i.unit_price))}
                  </p>
                </div>
                <span className="font-semibold">{formatINR(Number(i.unit_price) * i.quantity)}</span>
              </li>
            ))}
          </ul>

          <div className="mt-3 space-y-1.5 border-t border-border/60 pt-3 text-sm">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal</span><span>{formatINR(subtotal)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Taxes & charges (5%)</span><span>{formatINR(taxes)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2">
              <span className="font-display text-lg font-bold">Total</span>
              <span className="font-display text-2xl font-bold text-primary">{formatINR(grandTotal)}</span>
            </div>
          </div>
        </div>

        {order.is_paid ? (
          <p className="mt-6 rounded-2xl bg-secondary p-4 text-center text-sm font-semibold text-foreground">
            ✓ Payment already recorded ({order.payment_method})
          </p>
        ) : (
          <>
            <h2 className="mt-7 font-display text-lg font-bold">Pay Now</h2>
            <div className="mt-3 space-y-3">
              <PayOption icon={Smartphone} label="UPI / GPay / PhonePe" sub="Scan & pay instantly" onClick={() => markPaid("upi")} disabled={busy} />
              <PayOption icon={CreditCard} label="Credit / Debit Card" sub="Visa, Mastercard, Rupay" onClick={() => markPaid("card")} disabled={busy} />
              <PayOption icon={Wallet} label="Cash at Counter" sub="Pay with cash now" onClick={() => markPaid("cash")} disabled={busy} />
            </div>

            <h2 className="mt-7 font-display text-lg font-bold">Pay Later</h2>
            <button
              onClick={payLater}
              disabled={busy}
              className="mt-3 flex w-full items-center gap-4 rounded-2xl border-2 border-dashed border-border bg-card/50 p-4 text-left transition-smooth hover-lift disabled:opacity-50"
            >
              <div className="grid h-12 w-12 place-items-center rounded-xl bg-secondary text-foreground">
                <Clock className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <p className="font-semibold">Settle at the counter</p>
                <p className="text-xs text-muted-foreground">Enjoy your meal, pay when you leave</p>
              </div>
              <span className="text-muted-foreground">→</span>
            </button>
          </>
        )}
      </section>
    </main>
  );
};

const PayOption = ({ icon: Icon, label, sub, onClick, disabled }: any) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className="flex w-full items-center gap-4 rounded-2xl bg-card p-4 text-left shadow-soft transition-smooth hover-lift disabled:opacity-50"
  >
    <div className="grid h-12 w-12 place-items-center rounded-xl bg-gradient-gold text-gold-foreground shadow-gold">
      <Icon className="h-5 w-5" />
    </div>
    <div className="flex-1">
      <p className="font-semibold">{label}</p>
      <p className="text-xs text-muted-foreground">{sub}</p>
    </div>
    <span className="text-muted-foreground">→</span>
  </button>
);

export default Pay;
