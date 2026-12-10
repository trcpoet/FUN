/**
 * Row shapes the shop RPCs return. Hand-written like the rest of `src/lib/supabase.ts`
 * (the client is untyped); each names the function it mirrors in
 * `supabase/migrations/20261209130000_shop_catalog_reads.sql` and after.
 */

export type ShopGender = "men" | "women" | "unisex" | "kids";

export type ColorFamily =
  | "black" | "white" | "grey" | "blue" | "cyan" | "green" | "red"
  | "orange" | "yellow" | "purple" | "pink" | "brown" | "multi";

export type Swatch = {
  name: string;
  hex: string;
  /** The colorway's first image (photo path or `art:` illustration), for switching a card. */
  image?: string | null;
};

/** One grid card — `shop_product_cards`, via search, home shelves, related, wishlist. */
export type ShopProductCard = {
  id: string;
  slug: string;
  name: string;
  subtitle: string | null;
  brand_name: string;
  category_id: string;
  gender: ShopGender;
  sports: string[];
  /** Lowest list price across sizes and colors, in cents. */
  price_cents: number;
  /** Lowest sale price, if any size of any color is on sale. */
  sale_price_cents: number | null;
  /** Lowest price a shopper can actually pay. */
  effective_min_cents: number;
  in_stock: boolean;
  colorway_count: number;
  image_path: string | null;
  image_alt: string | null;
  swatches: Swatch[];
  is_featured: boolean;
  created_at: string;
};

/** `shop_search_products` rows carry the total for paging. */
export type ShopSearchRow = ShopProductCard & { total_count: number };

export type ShopImage = { path: string; alt: string };

export type ShopVariant = {
  id: string;
  size: string;
  size_sort: number;
  sku: string;
  price_cents: number;
  sale_price_cents: number | null;
  /** Units that can be bought right now (stock minus live reservations). */
  available: number;
};

export type ShopColorway = {
  id: string;
  name: string;
  hex: string;
  color_family: ColorFamily;
  images: ShopImage[];
  variants: ShopVariant[];
};

/** `get_shop_product` */
export type ShopProduct = {
  id: string;
  slug: string;
  name: string;
  subtitle: string | null;
  description: string;
  details: string[];
  gender: ShopGender;
  sports: string[];
  brand: { id: string; name: string; tagline: string | null };
  category: { id: string; name: string; parent_id: string | null; parent_name: string | null };
  images: ShopImage[];
  colorways: ShopColorway[];
  related: ShopProductCard[];
};

export type ShopCategorySummary = { id: string; name: string; count: number; image_path: string | null };

/** `get_shop_home` */
export type ShopHome = {
  featured: ShopProductCard[];
  new_arrivals: ShopProductCard[];
  on_sale: ShopProductCard[];
  for_you: ShopProductCard[];
  categories: ShopCategorySummary[];
  sports: { id: string; count: number }[];
};

export type FacetOption = { id: string; count: number };

/** `get_shop_facets` */
export type ShopFacets = {
  categories: { id: string; name: string; parent_id: string | null; sort: number; count: number }[];
  colors: FacetOption[];
  sizes: (FacetOption & { sort: number })[];
  sports: FacetOption[];
  genders: FacetOption[];
  price: { min: number | null; max: number | null };
};

/** `get_shop_variants` / `get_my_cart` — what a cart line needs to render. */
export type ShopVariantLine = {
  variant_id: string;
  product_id: string;
  slug: string;
  product_name: string;
  colorway_id: string;
  colorway_name: string;
  swatch_hex: string;
  size: string;
  price_cents: number;
  sale_price_cents: number | null;
  available: number;
  image_path: string | null;
  image_alt: string | null;
};

export type ShopOrderStatus = "pending" | "paid" | "fulfilled" | "cancelled" | "expired" | "needs_review";

/** `get_my_orders` */
export type ShopOrderSummary = {
  id: string;
  status: ShopOrderStatus;
  created_at: string;
  paid_at: string | null;
  currency: string;
  subtotal_cents: number;
  total_cents: number;
  item_count: number;
  first_item_name: string | null;
  first_image_path: string | null;
};

export type ShopOrderItem = {
  variant_id: string | null;
  product_slug: string;
  product_name: string;
  colorway_name: string;
  size: string;
  image_path: string | null;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
};

export type ShopAddress = {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  country?: string | null;
};

/** `get_my_order` */
export type ShopOrder = {
  id: string;
  status: ShopOrderStatus;
  created_at: string;
  paid_at: string | null;
  currency: string;
  subtotal_cents: number;
  shipping_cents: number;
  tax_cents: number;
  total_cents: number;
  item_count: number;
  email: string | null;
  shipping_name: string | null;
  shipping_address: ShopAddress | null;
  shipping_method: string | null;
  items: ShopOrderItem[];
};
