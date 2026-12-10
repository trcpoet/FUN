/**
 * Local ops tool — write the shop catalog (server/lib/shopCatalog.ts) into Supabase.
 *
 * Writes DIRECTLY with the service-role key from .env, like backfill-venues.mts.
 * Idempotent: brands and categories by id, products by slug, colorways by
 * (product, name), variants by SKU, images by (product, path). Run it again after
 * editing the catalog and only the differences land.
 *
 * Stock is written only for NEW variants. An existing SKU keeps whatever stock it has
 * — real orders decrement it — unless you pass --reset-stock.
 *
 * Photos: put one file per colorway at
 *   scripts/shop-images/<product-slug>/<colorway-key>.{webp,png,jpg}
 * (e.g. scripts/shop-images/courtline-1/mid.webp). Each one found is uploaded to the
 * public `shop` bucket and linked; a colorway without one shows the app's placeholder.
 * The folder is gitignored — the bucket is the source of truth for images.
 *
 * Usage:
 *   npx tsx scripts/seed-shop.mts              # upsert catalog + any local photos
 *   npx tsx scripts/seed-shop.mts --dry-run    # print what would be written
 *   npx tsx scripts/seed-shop.mts --reset-stock
 *   npx tsx scripts/seed-shop.mts --prune      # also delete colorways/sizes no longer in the catalog
 *
 * Requires: supabase/migrations/20261209120000_shop_schema.sql applied.
 */
import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  SHOP_BRANDS,
  SHOP_CATEGORIES,
  SHOP_PRODUCTS,
  artPathFor,
  imagePathFor,
  variantsFor,
} from "../server/lib/shopCatalog";

const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry-run");
const RESET_STOCK = args.has("--reset-stock");
const PRUNE = args.has("--prune");

// --- env from .env ---
const env = Object.fromEntries(
  readFileSync(new URL("../.env", import.meta.url), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    }),
);
const SUPABASE_URL = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").trim();
const SERVICE_KEY = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env");
  process.exit(1);
}

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

function fail(what: string, error: { message: string } | null): never {
  console.error(`✗ ${what}: ${error?.message ?? "unknown error"}`);
  process.exit(1);
}

const IMAGE_TYPES: Record<string, string> = { webp: "image/webp", png: "image/png", jpg: "image/jpeg" };
function localImage(slug: string, key: string): { file: string; ext: string } | null {
  for (const ext of Object.keys(IMAGE_TYPES)) {
    const file = new URL(`./shop-images/${slug}/${key.toLowerCase()}.${ext}`, import.meta.url);
    if (existsSync(file)) return { file: file.pathname, ext };
  }
  return null;
}

const variantCount = SHOP_PRODUCTS.reduce((n, p) => n + p.colorways.length * p.sizes.length, 0);
const colorwayCount = SHOP_PRODUCTS.reduce((n, p) => n + p.colorways.length, 0);
console.log(
  `Catalog: ${SHOP_PRODUCTS.length} products, ${colorwayCount} colorways, ${variantCount} variants → ${new URL(SUPABASE_URL).host}`,
);
if (DRY) {
  const missing = SHOP_PRODUCTS.flatMap((p) => p.colorways.filter((c) => !localImage(p.slug, c.key)).map((c) => `${p.slug}/${c.key.toLowerCase()}`));
  console.log(`Local photos found: ${colorwayCount - missing.length}/${colorwayCount}`);
  console.log("--dry-run: nothing written.");
  process.exit(0);
}

// Brands, then categories parents-first (children reference them).
{
  const { error } = await db.from("shop_brands").upsert(
    SHOP_BRANDS.map((b) => ({ id: b.id, name: b.name, tagline: b.tagline })),
    { onConflict: "id" },
  );
  if (error) fail("brands", error);
  const ordered = [...SHOP_CATEGORIES].sort((a, b) => Number(Boolean(a.parent)) - Number(Boolean(b.parent)));
  for (const c of ordered) {
    const { error: e } = await db
      .from("shop_categories")
      .upsert({ id: c.id, name: c.name, parent_id: c.parent ?? null, sort: c.sort }, { onConflict: "id" });
    if (e) fail(`category ${c.id}`, e);
  }
}

const { data: existingRows, error: existingError } = await db.from("shop_variants").select("sku");
if (existingError) fail("read variants", existingError);
const existingSkus = new Set((existingRows ?? []).map((r: { sku: string }) => r.sku));

let created = 0;
let updated = 0;
let uploaded = 0;
let drawn = 0;
let pruned = 0;
const missingPhotos: string[] = [];

for (const p of SHOP_PRODUCTS) {
  const { data: product, error: pe } = await db
    .from("shop_products")
    .upsert(
      {
        slug: p.slug,
        name: p.name,
        subtitle: p.subtitle,
        description: p.description,
        details: p.details,
        category_id: p.category,
        brand_id: p.brand,
        gender: p.gender,
        sports: p.sports,
        is_featured: Boolean(p.featured),
        is_published: true,
        created_at: p.createdAt,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "slug" },
    )
    .select("id")
    .single();
  if (pe || !product) fail(`product ${p.slug}`, pe);
  const productId = (product as { id: string }).id;

  const { data: colorways, error: ce } = await db
    .from("shop_colorways")
    .upsert(
      p.colorways.map((c, i) => ({
        product_id: productId,
        name: c.name,
        color_family: c.family,
        swatch_hex: c.hex,
        sort: i,
      })),
      { onConflict: "product_id,name" },
    )
    .select("id, name");
  if (ce || !colorways) fail(`colorways ${p.slug}`, ce);
  const colorwayId = new Map((colorways as { id: string; name: string }[]).map((c) => [c.name, c.id]));

  for (const c of p.colorways) {
    const cwId = colorwayId.get(c.name)!;
    const rows = variantsFor(p, c).map((v) => ({
      product_id: productId,
      colorway_id: cwId,
      size: v.size,
      size_sort: v.sizeSort,
      sku: v.sku,
      price_cents: v.priceCents,
      sale_price_cents: v.salePriceCents,
      ...(RESET_STOCK || !existingSkus.has(v.sku) ? { stock: v.stock } : {}),
    }));
    // Two batches so an existing SKU's stock column is never part of the write.
    const fresh = rows.filter((r) => "stock" in r);
    const kept = rows.filter((r) => !("stock" in r));
    for (const batch of [fresh, kept]) {
      if (batch.length === 0) continue;
      const { error: ve } = await db.from("shop_variants").upsert(batch, { onConflict: "sku" });
      if (ve) fail(`variants ${p.slug}/${c.key}`, ve);
    }
    created += rows.filter((r) => !existingSkus.has(r.sku)).length;
    updated += rows.filter((r) => existingSkus.has(r.sku)).length;

    const photo = localImage(p.slug, c.key);
    if (!photo) {
      // No photo yet: the colorway's illustration stands in (src/lib/shop/art.ts), and
      // any older art row for it (other colors, another drawing) goes.
      const art = artPathFor(p, c);
      const { error: de } = await db
        .from("shop_images")
        .delete()
        .eq("colorway_id", cwId)
        .like("path", "art:%")
        .neq("path", art);
      if (de) fail(`clear art ${p.slug}/${c.key}`, de);
      const { error: ae } = await db.from("shop_images").upsert(
        { product_id: productId, colorway_id: cwId, path: art, alt: `${p.name} in ${c.name}`, sort: 0 },
        { onConflict: "product_id,path" },
      );
      if (ae) fail(`art row ${p.slug}/${c.key}`, ae);
      drawn++;
      missingPhotos.push(`${p.slug}/${c.key.toLowerCase()}`);
      continue;
    }
    const path = imagePathFor(p, c, photo.ext);
    const { error: ue } = await db.storage
      .from("shop")
      .upload(path, readFileSync(photo.file), {
        contentType: IMAGE_TYPES[photo.ext],
        cacheControl: "31536000",
        upsert: true,
      });
    if (ue) fail(`upload ${path}`, ue);
    const { error: ie } = await db.from("shop_images").upsert(
      { product_id: productId, colorway_id: cwId, path, alt: `${p.name} in ${c.name}`, sort: 0 },
      { onConflict: "product_id,path" },
    );
    if (ie) fail(`image row ${path}`, ie);
    uploaded++;
  }

  if (PRUNE) {
    const keepNames = p.colorways.map((c) => c.name);
    const { data: gone, error: ge } = await db
      .from("shop_colorways")
      .delete()
      .eq("product_id", productId)
      .not("name", "in", `(${keepNames.map((n) => `"${n.replace(/"/g, '\\"')}"`).join(",")})`)
      .select("id");
    if (ge) fail(`prune colorways ${p.slug}`, ge);
    pruned += gone?.length ?? 0;
    const keepSkus = p.colorways.flatMap((c) => variantsFor(p, c).map((v) => v.sku));
    const { data: goneV, error: gve } = await db
      .from("shop_variants")
      .delete()
      .eq("product_id", productId)
      .not("sku", "in", `(${keepSkus.join(",")})`)
      .select("id");
    if (gve) fail(`prune variants ${p.slug}`, gve);
    pruned += goneV?.length ?? 0;
  }
  process.stdout.write(".");
}

console.log(
  `\n✓ ${SHOP_PRODUCTS.length} products · variants ${created} new, ${updated} updated${RESET_STOCK ? " (stock reset)" : ""} · ${uploaded} photos uploaded, ${drawn} illustrated${PRUNE ? ` · ${pruned} pruned` : ""}`,
);
if (missingPhotos.length > 0) {
  console.log(`  ${missingPhotos.length} colorways have no local photo yet (illustration shown): ${missingPhotos.slice(0, 6).join(", ")}${missingPhotos.length > 6 ? ", …" : ""}`);
}
