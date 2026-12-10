import { SHOP_PRODUCTS, artPathFor } from "../../../../server/lib/shopCatalog";
import { ProductArt } from "../../components/shop/ProductVisuals";

/**
 * /shop/_art — development only (registered in main.tsx when import.meta.env.DEV).
 * Every product's illustration in every colorway, for reviewing the drawings in one
 * place. Production builds never include this page or the catalog it imports.
 */
export default function ArtContactSheet() {
  return (
    <main className="min-h-screen bg-[#050505] p-6 text-slate-200">
      <h1 className="mb-6 text-xl font-bold">Product art — {SHOP_PRODUCTS.reduce((n, p) => n + p.colorways.length, 0)} colorways</h1>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
        {SHOP_PRODUCTS.flatMap((p) =>
          p.colorways.map((c) => (
            <li key={`${p.slug}-${c.key}`} data-art={`${p.slug}/${c.key}`} className="rounded-2xl bg-white/[0.03] p-2">
              <div className="aspect-square overflow-hidden rounded-xl">
                <ProductArt imagePath={artPathFor(p, c)} alt={`${p.name} in ${c.name}`} hex={c.hex} categoryId={p.category} />
              </div>
              <p className="mt-2 truncate text-xs font-semibold">{p.name}</p>
              <p className="truncate text-[11px] text-slate-400">
                {c.name} · {p.art}
              </p>
            </li>
          )),
        )}
      </ul>
    </main>
  );
}
