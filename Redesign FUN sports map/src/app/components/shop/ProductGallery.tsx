import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ListChecks } from "lucide-react";
import { parseArtPath } from "../../../lib/shop/art";
import type { ShopColorway, ShopImage, ShopProduct } from "../../../lib/shop/types";
import { imagesFor } from "../../../lib/shop/variants";
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from "../ui/carousel";
import { cn } from "../ui/utils";
import { ProductIllustration } from "./art/ProductIllustration";
import { ProductArt } from "./ProductVisuals";
import { SHOP_FOCUS } from "./ShopChrome";

type Slide = { key: string; label: string; node: ReactNode; thumb: ReactNode };

/** Every color side by side, each in its own picture. */
function Lineup({ product }: { product: ShopProduct }) {
  const n = product.colorways.length;
  const cols = n <= 4 ? 2 : 3;
  return (
    <div
      role="img"
      aria-label={`${product.name} in every color: ${product.colorways.map((c) => c.name).join(", ")}`}
      className="grid size-full content-center gap-3 bg-[#e6ebf1] p-5 sm:p-8"
      style={{ gridTemplateColumns: `repeat(${n === 3 ? 3 : cols}, minmax(0, 1fr))` }}
    >
      {product.colorways.map((c) => (
        <div key={c.id}>
          <div className="aspect-square overflow-hidden rounded-2xl shadow-[0_8px_20px_-12px_rgba(15,23,42,0.45)]">
            <ProductArt imagePath={imagesFor(product, c)[0]?.path} alt="" hex={c.hex} categoryId={product.category.id} />
          </div>
          <p className="mt-1.5 truncate text-center text-[11px] font-semibold text-slate-700">{c.name}</p>
        </div>
      ))}
    </div>
  );
}

/** The details as a spec card, over a faint drawing of the product. */
function Specs({ product, image }: { product: ShopProduct; image: ShopImage | undefined }) {
  const art = parseArtPath(image?.path);
  return (
    <div className="relative flex size-full flex-col justify-center overflow-hidden bg-[radial-gradient(120%_100%_at_0%_0%,#14223d_0%,#0a0f1c_62%)] p-6 sm:p-10 lg:px-16">
      {art ? (
        <ProductIllustration spec={art} className="pointer-events-none absolute -bottom-[10%] -right-[14%] size-[66%] opacity-20" />
      ) : null}
      <p className="relative text-[11px] font-black uppercase tracking-[0.3em] text-primary">The specs</p>
      <p className="relative mt-1 text-2xl font-black uppercase italic leading-none tracking-tighter text-white sm:text-3xl">
        {product.name}
      </p>
      <ul className="relative mt-6 space-y-3">
        {product.details.slice(0, 5).map((d, i) => (
          <li key={d} className="flex gap-3 text-sm leading-6 text-slate-100 sm:text-base">
            <span aria-hidden className="w-6 shrink-0 font-mono text-xs leading-6 text-primary">
              {String(i + 1).padStart(2, "0")}
            </span>
            <span>{d}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The product page's pictures: the chosen color's images, then every color side by
 * side, then the spec card — swipe, arrow keys, or the thumbnails below. A new color
 * starts again from its first picture.
 */
export function ProductGallery({
  product,
  colorway,
  images,
}: {
  product: ShopProduct;
  colorway: ShopColorway;
  images: ShopImage[];
}) {
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setCurrent(api.selectedScrollSnap());
    onSelect();
    api.on("select", onSelect);
    api.on("reInit", onSelect);
    return () => {
      api.off("select", onSelect);
      api.off("reInit", onSelect);
    };
  }, [api]);

  useEffect(() => {
    api?.scrollTo(0, true);
  }, [api, colorway.id]);

  const shown = images.length > 0 ? images : [undefined];
  const slides: Slide[] = shown.map((img, i) => ({
    key: img?.path ?? "placeholder",
    label: shown.length > 1 ? `${colorway.name}, picture ${i + 1}` : colorway.name,
    node: (
      <ProductArt
        imagePath={img?.path}
        alt={img?.alt || `${product.name} in ${colorway.name}`}
        hex={colorway.hex}
        categoryId={product.category.id}
        watermark={i === 0 ? product.name : undefined}
        priority={i === 0}
        sizes="(min-width: 1024px) 600px, 100vw"
      />
    ),
    thumb: <ProductArt imagePath={img?.path} alt="" hex={colorway.hex} categoryId={product.category.id} />,
  }));
  if (product.colorways.length > 1) {
    slides.push({
      key: "lineup",
      label: "Every color",
      node: <Lineup product={product} />,
      thumb: (
        <span className="grid size-full grid-cols-2 place-content-center gap-1 bg-[#e6ebf1] p-2">
          {product.colorways.slice(0, 4).map((c) => (
            <span key={c.id} className="aspect-square w-full rounded-full border border-black/10" style={{ background: c.hex }} />
          ))}
        </span>
      ),
    });
  }
  if (product.details.length > 0) {
    slides.push({
      key: "specs",
      label: "Specs",
      node: <Specs product={product} image={images[0]} />,
      thumb: (
        <span className="flex size-full items-center justify-center bg-[#0f1830] text-primary">
          <ListChecks className="size-6" aria-hidden />
        </span>
      ),
    });
  }

  const arrow = cn(
    "absolute top-1/2 z-10 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-slate-950/60 text-white opacity-0 backdrop-blur transition group-hover/gallery:opacity-100 hover:bg-slate-950/80 focus-visible:opacity-100 disabled:pointer-events-none disabled:!opacity-0 lg:flex",
    SHOP_FOCUS,
  );

  return (
    <div>
      <Carousel setApi={setApi} aria-label={`Pictures of ${product.name}`} className="group/gallery">
        <div className="overflow-hidden rounded-[28px] border border-white/[0.08]">
          <CarouselContent className="ml-0">
            {slides.map((s, i) => (
              <CarouselItem key={s.key} className="pl-0" aria-label={`${i + 1} of ${slides.length}: ${s.label}`}>
                <div className="relative aspect-square">{s.node}</div>
              </CarouselItem>
            ))}
          </CarouselContent>
        </div>
        {slides.length > 1 ? (
          <>
            <button type="button" onClick={() => api?.scrollPrev()} disabled={current === 0} aria-label="Previous picture" className={cn(arrow, "left-3")}>
              <ChevronLeft className="size-5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => api?.scrollNext()}
              disabled={current >= slides.length - 1}
              aria-label="Next picture"
              className={cn(arrow, "right-3")}
            >
              <ChevronRight className="size-5" aria-hidden />
            </button>
          </>
        ) : null}
      </Carousel>

      {slides.length > 1 ? (
        <div role="group" aria-label="Choose a picture" className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {slides.map((s, i) => (
            <button
              key={s.key}
              type="button"
              onClick={() => api?.scrollTo(i)}
              aria-label={`Show ${s.label}`}
              aria-pressed={i === current}
              className={cn(
                "relative size-14 shrink-0 overflow-hidden rounded-xl border-2 transition sm:size-16",
                i === current ? "border-primary" : "border-white/10 opacity-75 hover:opacity-100",
                SHOP_FOCUS,
              )}
            >
              {s.thumb}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
