import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from "react";

export type CartItem = {
  /** Unique cart-line key: `${menuItemId}` or `${menuItemId}::${variantLabel}` */
  key: string;
  /** Original menu_items.id (used for FK) */
  menu_item_id: string;
  name: string;
  price: number;
  variant_label?: string | null;
  image_url?: string | null;
  quantity: number;
};

type CartCtx = {
  items: CartItem[];
  add: (item: Omit<CartItem, "quantity" | "key"> & { key?: string }) => void;
  remove: (key: string) => void;
  setQuantity: (key: string, qty: number) => void;
  clear: () => void;
  count: number;
  total: number;
};

const Ctx = createContext<CartCtx | null>(null);
const KEY = "fsc_cart_v2";

const makeKey = (menuItemId: string, variantLabel?: string | null) =>
  variantLabel ? `${menuItemId}::${variantLabel}` : menuItemId;

export const CartProvider = ({ children }: { children: ReactNode }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
      // Ensure shape (migrate from old v1 if present)
      return Array.isArray(raw) ? raw.filter((i) => i && i.menu_item_id && i.key) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(items));
  }, [items]);

  const value = useMemo<CartCtx>(() => ({
    items,
    add: (item) => {
      const key = item.key || makeKey(item.menu_item_id, item.variant_label);
      setItems((curr) => {
        const found = curr.find((i) => i.key === key);
        if (found) return curr.map((i) => (i.key === key ? { ...i, quantity: i.quantity + 1 } : i));
        return [...curr, { ...item, key, quantity: 1 }];
      });
    },
    remove: (key) => setItems((curr) => curr.filter((i) => i.key !== key)),
    setQuantity: (key, qty) =>
      setItems((curr) =>
        qty <= 0 ? curr.filter((i) => i.key !== key) : curr.map((i) => (i.key === key ? { ...i, quantity: qty } : i))
      ),
    clear: () => setItems([]),
    count: items.reduce((s, i) => s + i.quantity, 0),
    total: items.reduce((s, i) => s + i.quantity * i.price, 0),
  }), [items]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const useCart = () => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
};
