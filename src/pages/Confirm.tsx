import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { formatINR } from "@/lib/format";
import { BrandMark } from "@/components/BrandMark";

const Confirm = () => {
  const { id } = useParams();
  const [order, setOrder] = useState<any>(null);

  useEffect(() => {
    if (!id) return;
    const load = () =>
      supabase.from("orders").select("*").eq("id", id).maybeSingle()
        .then(({ data }) => setOrder(data));
    load();
    const ch = supabase.channel(`confirm-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${id}` }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id]);

  if (!order) {
    return (
      <main className="grid min-h-screen place-items-center bg-gradient-warm">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
      </main>
    );
  }

  const awaitingStaff = order.staff_otp && !order.otp_verified;

  return (
    <main className="grid min-h-screen place-items-center bg-gradient-warm px-5 py-8">
      <section className="w-full max-w-md animate-scale-in text-center">
        <div className="mb-6 flex justify-center"><BrandMark /></div>

        <div className="rounded-3xl bg-card p-8 shadow-float">
          <div className={`mx-auto grid h-20 w-20 place-items-center rounded-full text-primary-foreground shadow-elegant ${
            awaitingStaff ? "bg-gold animate-pulse-glow" : "bg-gradient-primary animate-pulse-glow"
          }`}>
            {awaitingStaff
              ? <ShieldCheck className="h-10 w-10" strokeWidth={2.5} />
              : <CheckCircle2 className="h-10 w-10" strokeWidth={2.5} />}
          </div>

          <h1 className="mt-5 font-display text-3xl font-bold">
            {awaitingStaff ? "Almost there!" : "Order Confirmed!"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {awaitingStaff
              ? "Please share this code with our staff to confirm your order."
              : "Our kitchen has received your order 🔥"}
          </p>

          {awaitingStaff && (
            <div className="mt-5 rounded-2xl border-2 border-dashed border-gold bg-gold/10 p-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
                Your confirmation code
              </p>
              <p className="mt-2 select-all font-display text-5xl font-extrabold tracking-[0.4em] text-primary">
                {order.staff_otp}
              </p>
              <p className="mt-3 text-xs text-muted-foreground">
                Tell this 4-digit code to your waiter or the counter.<br />
                Once verified, the kitchen will start preparing your order.
              </p>
            </div>
          )}

          <dl className="mt-6 space-y-3 rounded-2xl bg-secondary/50 p-4 text-left text-sm">
            <Row label="Order ID" value={`#${order.id.slice(0, 8).toUpperCase()}`} />
            <Row label="Table" value={`T${order.table_number}`} />
            {order.customer_name && <Row label="Name" value={order.customer_name} />}
            <div className="flex items-center justify-between border-t border-border/60 pt-3">
              <dt className="font-display text-base font-bold">Total</dt>
              <dd className="font-display text-2xl font-bold text-primary">
                {formatINR(Number(order.total))}
              </dd>
            </div>
          </dl>

          <div className="mt-6 space-y-2">
            {awaitingStaff ? (
              <Button variant="hero" size="lg" className="w-full" disabled>
                Waiting for staff verification…
              </Button>
            ) : (
              <Button asChild variant="hero" size="lg" className="w-full">
                <Link to={`/track/${order.id}`}>Track Order</Link>
              </Button>
            )}
            <Button asChild variant="outline" size="lg" className="w-full">
              <Link to={`/menu?table=${order.table_number}`}>Add more items</Link>
            </Button>
          </div>
        </div>

        <p className="mt-4 text-[11px] text-muted-foreground">
          Tip: stay on this device — we'll keep updating your order live.
        </p>
      </section>
    </main>
  );
};

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-center justify-between">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="font-semibold">{value}</dd>
  </div>
);

export default Confirm;
