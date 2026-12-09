/**
 * The shop's catalog, as data.
 *
 * `scripts/seed-shop.mts` writes this into the `shop_*` tables (idempotent: products
 * by slug, colorways by name, variants by SKU). It lives under `server/` rather than
 * `scripts/` so CI type-checks it and `shopCatalog.test.ts` can hold it to the rules
 * the database also enforces — unique slugs and SKUs, sale below list, real sport ids —
 * before a seed ever runs.
 *
 * Everything here is FUN's own: house brands, original names and copy. Nothing is
 * borrowed from a real sportswear brand, so the store can be shown publicly.
 *
 * Money is integer cents. `stock` is generated deterministically from the SKU so a
 * re-seed is reproducible, with roughly one size in ten sold out so the "out of stock"
 * states are always on show.
 */

export type ColorFamily =
  | "black" | "white" | "grey" | "blue" | "cyan" | "green" | "red"
  | "orange" | "yellow" | "purple" | "pink" | "brown" | "multi";

export type Gender = "men" | "women" | "unisex" | "kids";

export type SizeDef = { size: string; sort: number };

export type CatalogColorway = {
  /** Stable key: part of the SKU and of the image file name. */
  key: string;
  name: string;
  family: ColorFamily;
  hex: string;
  /** Sale price for every size of this colorway, in cents. */
  saleCents?: number;
  /** How this colorway looks, for the product photo prompt. */
  look: string;
};

export type CatalogProduct = {
  slug: string;
  sku: string;
  name: string;
  subtitle: string;
  description: string;
  details: string[];
  category: string;
  brand: "fun" | "fun-lab";
  gender: Gender;
  /** SportDef ids from src/lib/sportsCatalog.ts. */
  sports: string[];
  featured?: boolean;
  /** Fixed so "New arrivals" is stable across re-seeds. */
  createdAt: string;
  priceCents: number;
  /** When price depends on size (kettlebell weights, bottle volumes). */
  sizePriceCents?: Record<string, number>;
  sizes: SizeDef[];
  /** What the product is, for the photo prompt. */
  photo: string;
  colorways: CatalogColorway[];
};

export type CatalogCategory = { id: string; name: string; parent?: string; sort: number };
export type CatalogBrand = { id: "fun" | "fun-lab"; name: string; tagline: string };

export const SHOP_BRANDS: CatalogBrand[] = [
  { id: "fun", name: "FUN", tagline: "Made to play." },
  { id: "fun-lab", name: "FUN Lab", tagline: "Gear tested where the games happen." },
];

export const SHOP_CATEGORIES: CatalogCategory[] = [
  { id: "footwear", name: "Footwear", sort: 10 },
  { id: "court-shoes", name: "Court Shoes", parent: "footwear", sort: 11 },
  { id: "running-shoes", name: "Running Shoes", parent: "footwear", sort: 12 },
  { id: "cleats", name: "Cleats", parent: "footwear", sort: 13 },
  { id: "slides", name: "Slides", parent: "footwear", sort: 14 },
  { id: "apparel", name: "Apparel", sort: 20 },
  { id: "tops", name: "Tops & Tees", parent: "apparel", sort: 21 },
  { id: "hoodies-jackets", name: "Hoodies & Jackets", parent: "apparel", sort: 22 },
  { id: "bottoms", name: "Shorts & Bottoms", parent: "apparel", sort: 23 },
  { id: "jerseys", name: "Jerseys", parent: "apparel", sort: 24 },
  { id: "socks", name: "Socks", parent: "apparel", sort: 25 },
  { id: "equipment", name: "Equipment", sort: 30 },
  { id: "balls", name: "Balls", parent: "equipment", sort: 31 },
  { id: "rackets-paddles", name: "Rackets & Paddles", parent: "equipment", sort: 32 },
  { id: "training", name: "Training", parent: "equipment", sort: 33 },
  { id: "mats", name: "Mats", parent: "equipment", sort: 34 },
  { id: "accessories", name: "Accessories", sort: 40 },
  { id: "bags", name: "Bags", parent: "accessories", sort: 41 },
  { id: "bottles", name: "Bottles", parent: "accessories", sort: 42 },
  { id: "headwear", name: "Headwear", parent: "accessories", sort: 43 },
];

const APPAREL: SizeDef[] = ["XS", "S", "M", "L", "XL", "XXL"].map((size, i) => ({ size, sort: (i + 1) * 10 }));
const SHOES: SizeDef[] = [7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 13].map((n) => ({
  size: String(n),
  sort: 1000 + Math.round(n * 10),
}));
const SLIDES: SizeDef[] = [
  { size: "S (M 6–7)", sort: 20 },
  { size: "M (M 8–9)", sort: 30 },
  { size: "L (M 10–11)", sort: 40 },
  { size: "XL (M 12–13)", sort: 50 },
];
const SOCKS: SizeDef[] = [
  { size: "S/M", sort: 25 },
  { size: "L/XL", sort: 45 },
];
const ONE_SIZE: SizeDef[] = [{ size: "One Size", sort: 9000 }];
const ballSizes = (...n: number[]): SizeDef[] => n.map((s) => ({ size: `Size ${s}`, sort: 2000 + s }));

export const SHOP_PRODUCTS: CatalogProduct[] = [
  // ---------------------------------------------------------------- footwear
  {
    slug: "courtline-1",
    sku: "CL1",
    name: "Courtline 1",
    subtitle: "Basketball Shoe",
    description:
      "A high-top built for pickup runs that go one more game. A firm heel counter keeps you planted on hard cuts, and a full-length foam midsole takes the sting out of blacktop.",
    details: [
      "Herringbone outsole grips indoor and outdoor courts",
      "Padded collar with a pull tab for quick on and off",
      "Full-length responsive foam midsole",
      "Men's US sizing",
    ],
    category: "court-shoes",
    brand: "fun",
    gender: "unisex",
    sports: ["Basketball"],
    featured: true,
    createdAt: "2026-12-01T15:00:00Z",
    priceCents: 12900,
    sizes: SHOES,
    photo: "a modern high-top basketball sneaker with a sculpted midsole and a herringbone outsole",
    colorways: [
      { key: "MID", name: "Midnight / Cyan", family: "black", hex: "#0b0f1a", look: "midnight black upper with electric cyan accents and a white midsole" },
      { key: "GLC", name: "Glacier White", family: "white", hex: "#f1f4f8", look: "clean all-white upper with subtle light grey overlays" },
      { key: "BLZ", name: "Blaze Red", family: "red", hex: "#d7322b", saleCents: 9900, look: "bold red upper with black accents and a white midsole" },
    ],
  },
  {
    slug: "courtline-low",
    sku: "CLL",
    name: "Courtline Low",
    subtitle: "Indoor Court Shoe",
    description:
      "Low to the floor for quick lateral moves on volleyball, badminton and pickleball courts. A gum-rubber outsole that grips without marking the gym.",
    details: ["Non-marking gum rubber outsole", "Breathable engineered mesh", "Reinforced toe for drag-heavy play", "Men's US sizing"],
    category: "court-shoes",
    brand: "fun",
    gender: "unisex",
    sports: ["Volleyball", "Badminton", "Pickleball"],
    createdAt: "2026-11-12T15:00:00Z",
    priceCents: 10900,
    sizes: SHOES,
    photo: "a low-top indoor court sneaker with a gum rubber outsole",
    colorways: [
      { key: "BON", name: "Bone / Gum", family: "white", hex: "#ece4d6", look: "bone off-white mesh upper with a tan gum sole" },
      { key: "SLT", name: "Slate", family: "grey", hex: "#5b6573", look: "slate grey mesh upper with a darker grey sole" },
    ],
  },
  {
    slug: "tempo-runner",
    sku: "TMP",
    name: "Tempo Runner",
    subtitle: "Road Running Shoe",
    description:
      "Light, springy and made for the miles between games. A rocker-shaped foam midsole rolls you forward; a knit upper that breathes on the hottest runs.",
    details: ["Rocker-shaped foam midsole", "Engineered knit upper", "Reflective heel hits for early and late runs", "8 mm drop"],
    category: "running-shoes",
    brand: "fun",
    gender: "unisex",
    sports: ["Running", "Cardio"],
    featured: true,
    createdAt: "2026-12-05T15:00:00Z",
    priceCents: 13900,
    sizes: SHOES,
    photo: "a lightweight road running shoe with a thick rocker foam midsole and a knit upper",
    colorways: [
      { key: "VLT", name: "Volt Rush", family: "yellow", hex: "#d4f53c", look: "neon volt yellow knit upper with a white midsole and black details" },
      { key: "CRB", name: "Carbon", family: "black", hex: "#1c1f26", look: "carbon black knit upper with a black midsole and subtle reflective details" },
      { key: "OCN", name: "Ocean", family: "blue", hex: "#1f6fd1", look: "ocean blue knit upper with a white midsole" },
    ],
  },
  {
    slug: "ridge-trail",
    sku: "RDG",
    name: "Ridge Trail",
    subtitle: "Trail Running Shoe",
    description:
      "For the long way to the court. Deep lugs bite into dirt and gravel, and a rock plate under the forefoot keeps sharp stones out of the conversation.",
    details: ["5 mm multidirectional lugs", "Forefoot rock plate", "Gusseted tongue keeps trail grit out", "Men's US sizing"],
    category: "running-shoes",
    brand: "fun",
    gender: "unisex",
    sports: ["Running", "Hiking"],
    createdAt: "2026-11-20T15:00:00Z",
    priceCents: 14900,
    sizes: SHOES,
    photo: "a rugged trail running shoe with aggressive lugs and a protective toe cap",
    colorways: [
      { key: "MOS", name: "Moss", family: "green", hex: "#4f6b3a", look: "moss green upper with black overlays and an amber outsole" },
      { key: "SND", name: "Sandstone", family: "brown", hex: "#b08a5b", saleCents: 11900, look: "sandstone tan upper with brown overlays and a dark outsole" },
    ],
  },
  {
    slug: "pitch-fg",
    sku: "PFG",
    name: "Pitch FG",
    subtitle: "Firm-Ground Soccer Cleat",
    description:
      "A firm-ground cleat with a thin, grippy upper for a clean first touch. Bladed studs turn fast on natural grass and still let go when you need them to.",
    details: ["Textured upper for ball control", "Bladed and conical stud mix", "Low-profile collar", "Men's US sizing"],
    category: "cleats",
    brand: "fun",
    gender: "unisex",
    sports: ["Soccer"],
    createdAt: "2026-11-25T15:00:00Z",
    priceCents: 11900,
    sizes: SHOES,
    photo: "a sleek firm-ground soccer cleat with bladed studs",
    colorways: [
      { key: "EMB", name: "Ember Orange", family: "orange", hex: "#f2641c", look: "bright ember orange upper with black studs" },
      { key: "SHD", name: "Shadow", family: "black", hex: "#14161b", look: "matte shadow black upper with a cyan heel detail" },
    ],
  },
  {
    slug: "recovery-slide",
    sku: "RSL",
    name: "Recovery Slide",
    subtitle: "Post-Game Slides",
    description:
      "The first thing on after the last game. A soft, contoured footbed cradles tired feet, and a cushioned strap that never digs in.",
    details: ["Contoured cushioning footbed", "Water-friendly, quick to dry", "Textured outsole for wet locker-room floors"],
    category: "slides",
    brand: "fun",
    gender: "unisex",
    sports: ["Gym", "Running", "Swimming"],
    createdAt: "2026-10-28T15:00:00Z",
    priceCents: 3500,
    sizes: SLIDES,
    photo: "a pair of cushioned sport slide sandals with a wide strap",
    colorways: [
      { key: "BLK", name: "Black", family: "black", hex: "#111318", look: "all black with a tonal embossed strap" },
      { key: "CYN", name: "FUN Cyan", family: "cyan", hex: "#00d9e6", look: "bright cyan strap on a black footbed" },
    ],
  },

  // ---------------------------------------------------------------- apparel
  {
    slug: "everyday-dri-tee",
    sku: "EDT",
    name: "Everyday Dri Tee",
    subtitle: "Training T-Shirt",
    description:
      "The shirt for every kind of session. Quick-drying, soft against the skin and cut with enough room to move without flapping around.",
    details: ["Sweat-wicking recycled polyester", "Flatlock seams reduce chafing", "Relaxed athletic fit"],
    category: "tops",
    brand: "fun",
    gender: "unisex",
    sports: ["Gym", "Running", "Basketball"],
    featured: true,
    createdAt: "2026-12-03T15:00:00Z",
    priceCents: 3200,
    sizes: APPAREL,
    photo: "a crew-neck athletic t-shirt laid flat",
    colorways: [
      { key: "BLK", name: "Black", family: "black", hex: "#121417", look: "solid black with a small cyan FUN wordmark on the chest" },
      { key: "WHT", name: "White", family: "white", hex: "#f6f7f9", look: "solid white with a small black FUN wordmark on the chest" },
      { key: "CYN", name: "FUN Cyan", family: "cyan", hex: "#00d9e6", look: "bright cyan with a small black FUN wordmark on the chest" },
    ],
  },
  {
    slug: "court-short-7",
    sku: "CS7",
    name: "Court Short 7\"",
    subtitle: "Basketball Shorts",
    description:
      "A 7-inch inseam that stays out of the way on drives and closeouts. Light mesh panels vent heat, and deep pockets hold your keys between games.",
    details: ["7\" inseam", "Side mesh vents", "Zip-free deep pockets", "Elastic waistband with drawcord"],
    category: "bottoms",
    brand: "fun",
    gender: "men",
    sports: ["Basketball"],
    createdAt: "2026-11-18T15:00:00Z",
    priceCents: 4000,
    sizes: APPAREL,
    photo: "a pair of basketball shorts laid flat",
    colorways: [
      { key: "BLK", name: "Black", family: "black", hex: "#121417", look: "solid black with grey side mesh panels" },
      { key: "NVY", name: "Navy", family: "blue", hex: "#1b2a4a", look: "deep navy with lighter navy side mesh panels" },
      { key: "RED", name: "Red", family: "red", hex: "#c9282d", saleCents: 2800, look: "bright red with white piping" },
    ],
  },
  {
    slug: "flow-legging",
    sku: "FLG",
    name: "Flow Legging",
    subtitle: "High-Rise Training Tights",
    description:
      "Buttery-soft, squat-proof and high-rise so nothing shifts in a flow or a sprint. A hidden waistband pocket fits a key or a card.",
    details: ["High-rise waistband with hidden pocket", "Four-way stretch, squat-proof knit", "25\" inseam"],
    category: "bottoms",
    brand: "fun",
    gender: "women",
    sports: ["Yoga", "Running", "Gym"],
    createdAt: "2026-11-30T15:00:00Z",
    priceCents: 6800,
    sizes: APPAREL,
    photo: "a pair of high-rise training leggings laid flat",
    colorways: [
      { key: "BLK", name: "Black", family: "black", hex: "#111216", look: "solid matte black" },
      { key: "PLM", name: "Plum", family: "purple", hex: "#5b2d5e", look: "deep plum purple" },
      { key: "SGE", name: "Sage", family: "green", hex: "#9caf88", look: "soft sage green" },
    ],
  },
  {
    slug: "studio-sports-bra",
    sku: "SSB",
    name: "Studio Sports Bra",
    subtitle: "Medium Support",
    description:
      "Medium support with a smooth, wide underband that stays put through yoga, lifting and court sessions. Removable cups and a racerback.",
    details: ["Medium support", "Removable cups", "Racerback for full range of motion"],
    category: "tops",
    brand: "fun",
    gender: "women",
    sports: ["Yoga", "Gym", "Pilates"],
    createdAt: "2026-11-08T15:00:00Z",
    priceCents: 4200,
    sizes: APPAREL,
    photo: "a racerback sports bra laid flat",
    colorways: [
      { key: "BLK", name: "Black", family: "black", hex: "#111216", look: "solid black" },
      { key: "BLS", name: "Blush", family: "pink", hex: "#e8a5b5", look: "soft blush pink" },
    ],
  },
  {
    slug: "warm-up-hoodie",
    sku: "WUH",
    name: "Warm-Up Hoodie",
    subtitle: "Fleece Pullover",
    description:
      "Heavyweight brushed fleece for cold mornings at the court and long waits between games. A roomy kangaroo pocket and a hood that actually stays up.",
    details: ["Brushed-back cotton blend fleece", "Double-layer hood", "Kangaroo pocket", "Ribbed cuffs and hem"],
    category: "hoodies-jackets",
    brand: "fun",
    gender: "unisex",
    sports: ["Basketball", "Soccer", "Running", "Gym"],
    featured: true,
    createdAt: "2026-12-07T15:00:00Z",
    priceCents: 6500,
    sizes: APPAREL,
    photo: "a pullover fleece hoodie laid flat",
    colorways: [
      { key: "HGR", name: "Heather Grey", family: "grey", hex: "#a3a8b0", look: "heather grey with a small FUN wordmark on the chest" },
      { key: "BLK", name: "Black", family: "black", hex: "#121417", look: "solid black with a small cyan FUN wordmark on the chest" },
      { key: "FOR", name: "Forest", family: "green", hex: "#24442f", saleCents: 4900, look: "deep forest green with a small cream FUN wordmark" },
    ],
  },
  {
    slug: "storm-shell",
    sku: "STS",
    name: "Storm Shell",
    subtitle: "Packable Running Jacket",
    description:
      "A featherweight shell that shrugs off wind and drizzle, then packs into its own chest pocket. Reflective details for runs that start in the dark.",
    details: ["Water-resistant ripstop", "Packs into its chest pocket", "Reflective details front and back", "Adjustable hem"],
    category: "hoodies-jackets",
    brand: "fun",
    gender: "unisex",
    sports: ["Running", "Hiking", "Cycling"],
    createdAt: "2026-11-15T15:00:00Z",
    priceCents: 9500,
    sizes: APPAREL,
    photo: "a lightweight zip-up running jacket with a hood, laid flat",
    colorways: [
      { key: "CYB", name: "Cyan / Black", family: "cyan", hex: "#00c8d4", look: "cyan body with black sleeves and zipper" },
      { key: "SGO", name: "Signal Orange", family: "orange", hex: "#ff7a1a", saleCents: 7500, look: "high-visibility signal orange with black zipper" },
    ],
  },
  {
    slug: "reversible-pickup-jersey",
    sku: "RPJ",
    name: "Reversible Pickup Jersey",
    subtitle: "Basketball Jersey",
    description:
      "Shirts or skins, settled. Flip it to switch teams in a second — two colors, one jersey, no more scrambling for a pinnie.",
    details: ["Fully reversible double-knit mesh", "Wide armholes", "Tagless neck"],
    category: "jerseys",
    brand: "fun",
    gender: "unisex",
    sports: ["Basketball"],
    createdAt: "2026-11-05T15:00:00Z",
    priceCents: 3800,
    sizes: APPAREL,
    photo: "a reversible sleeveless basketball jersey laid flat",
    colorways: [
      { key: "RYL", name: "Royal / White", family: "blue", hex: "#1d4ed8", look: "royal blue with white trim, the white side peeking at the armholes" },
      { key: "CRM", name: "Crimson / White", family: "red", hex: "#b4232c", look: "crimson red with white trim, the white side peeking at the armholes" },
    ],
  },
  {
    slug: "club-kit-jersey",
    sku: "CKJ",
    name: "Club Kit Jersey",
    subtitle: "Soccer Jersey",
    description:
      "A match-weight jersey for your Sunday league or the pickup game that turns into one. Breathable, light, and built to take a few slide tackles.",
    details: ["Lightweight jacquard knit", "V-neck collar", "Raglan sleeves"],
    category: "jerseys",
    brand: "fun",
    gender: "unisex",
    sports: ["Soccer", "Futsal"],
    createdAt: "2026-10-30T15:00:00Z",
    priceCents: 5500,
    sizes: APPAREL,
    photo: "a short-sleeve soccer jersey with a V-neck, laid flat",
    colorways: [
      { key: "PGR", name: "Pitch Green", family: "green", hex: "#138a4b", look: "pitch green with thin white pinstripes" },
      { key: "SUN", name: "Sunset", family: "orange", hex: "#f38b2a", look: "sunset orange fading to coral with a navy collar" },
    ],
  },
  {
    slug: "crew-sock-3-pack",
    sku: "CSK",
    name: "Crew Sock 3-Pack",
    subtitle: "Cushioned Training Socks",
    description:
      "Cushioned where your feet land, thin where they flex. Arch support that keeps them from twisting in your shoes mid-game.",
    details: ["Three pairs", "Cushioned heel and forefoot", "Arch compression band"],
    category: "socks",
    brand: "fun",
    gender: "unisex",
    sports: ["Basketball", "Running", "Gym", "Soccer"],
    createdAt: "2026-10-25T15:00:00Z",
    priceCents: 1800,
    sizes: SOCKS,
    photo: "three pairs of crew-length athletic socks fanned out",
    colorways: [
      { key: "WHT", name: "White", family: "white", hex: "#f7f8fa", look: "white with a cyan stripe at the cuff" },
      { key: "BLK", name: "Black", family: "black", hex: "#141518", look: "black with a cyan stripe at the cuff" },
    ],
  },

  // ---------------------------------------------------------------- equipment
  {
    slug: "gameday-basketball",
    sku: "GBB",
    name: "Gameday Basketball",
    subtitle: "Indoor / Outdoor Composite",
    description:
      "Deep channels and a pebbled composite cover that grips on a gym floor and survives the blacktop. Comes in every size from youth to official.",
    details: ["Composite leather cover", "Deep channel design", "Size 7 official men's, 6 women's, 5 youth"],
    category: "balls",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Basketball"],
    featured: true,
    createdAt: "2026-12-02T15:00:00Z",
    priceCents: 3500,
    sizes: ballSizes(5, 6, 7),
    photo: "a basketball with deep channels and a pebbled cover",
    colorways: [
      { key: "ORG", name: "Classic Orange", family: "orange", hex: "#e26b1f", look: "classic orange with black channels and a small FUN Lab logo" },
    ],
  },
  {
    slug: "match-soccer-ball",
    sku: "MSB",
    name: "Match Soccer Ball",
    subtitle: "Thermo-Bonded Match Ball",
    description:
      "Thermo-bonded panels for a true flight and a consistent touch in the wet. Sized for every age from small-sided games to full pitches.",
    details: ["Thermo-bonded seamless panels", "Butyl bladder holds air longer", "Size 5 adult, 4 youth, 3 kids"],
    category: "balls",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Soccer", "Futsal"],
    createdAt: "2026-11-22T15:00:00Z",
    priceCents: 3000,
    sizes: ballSizes(3, 4, 5),
    photo: "a modern soccer ball with bold geometric panels",
    colorways: [
      { key: "WCY", name: "White / Cyan", family: "white", hex: "#f4f7fa", look: "white with cyan and black geometric graphics" },
      { key: "HVY", name: "Hi-Vis Yellow", family: "yellow", hex: "#f2e600", look: "hi-vis yellow with black geometric graphics" },
    ],
  },
  {
    slug: "rally-volleyball",
    sku: "RVB",
    name: "Rally Volleyball",
    subtitle: "Indoor & Beach",
    description:
      "A soft-touch cover that's easy on the forearms and holds its shape on sand or hardwood. Balanced for a predictable float serve.",
    details: ["Soft-touch microfiber cover", "18-panel construction", "Official size and weight"],
    category: "balls",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Volleyball", "Beach Volleyball"],
    createdAt: "2026-11-02T15:00:00Z",
    priceCents: 2800,
    sizes: ONE_SIZE,
    photo: "a volleyball with curved panels",
    colorways: [
      { key: "SNS", name: "Sun / Sky", family: "multi", hex: "#f7c948", look: "panels in sun yellow, sky blue and white" },
    ],
  },
  {
    slug: "ace-100-tennis-racket",
    sku: "ACE",
    name: "Ace 100 Tennis Racket",
    subtitle: "Graphite, 300 g",
    description:
      "A 100 sq in head and 300 g frame that forgives off-center hits without giving up control. Strung and ready for the courts down the street.",
    details: ["100 sq in head", "300 g unstrung, 16x19 pattern", "Comes strung at 55 lbs", "Choose your grip size"],
    category: "rackets-paddles",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Tennis"],
    createdAt: "2026-11-27T15:00:00Z",
    priceCents: 17900,
    sizes: [
      { size: "4 1/8", sort: 3125 },
      { size: "4 1/4", sort: 3250 },
      { size: "4 3/8", sort: 3375 },
    ],
    photo: "a graphite tennis racket",
    colorways: [
      { key: "BCY", name: "Black / Cyan", family: "black", hex: "#101317", saleCents: 14900, look: "glossy black frame with cyan accents and a white string bed" },
    ],
  },
  {
    slug: "dink-pro-paddle-set",
    sku: "DNK",
    name: "Dink Pro Paddle Set",
    subtitle: "2 Paddles + 4 Balls",
    description:
      "Everything to start a game at the court down the street: two textured composite paddles, four outdoor balls and a carry bag.",
    details: ["Two 16 mm polymer-core paddles", "Textured face for spin", "Four outdoor balls and a carry bag"],
    category: "rackets-paddles",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Pickleball"],
    featured: true,
    createdAt: "2026-12-06T15:00:00Z",
    priceCents: 8900,
    sizes: ONE_SIZE,
    photo: "two pickleball paddles crossed with pickleballs beside them",
    colorways: [
      { key: "CYW", name: "Cyan Wave", family: "cyan", hex: "#00c8d4", look: "cyan paddles with a dark wave graphic and yellow balls" },
      { key: "CRL", name: "Coral", family: "pink", hex: "#ff7f6e", look: "coral paddles with a white graphic and white balls" },
    ],
  },
  {
    slug: "championship-tennis-balls",
    sku: "CTB",
    name: "Championship Tennis Balls",
    subtitle: "3-Ball Can",
    description: "Pressurized, extra-duty felt that lasts on hard courts. One can, three balls, a whole afternoon.",
    details: ["Extra-duty felt for hard courts", "Pressurized can of three"],
    category: "balls",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Tennis"],
    createdAt: "2026-10-20T15:00:00Z",
    priceCents: 600,
    sizes: ONE_SIZE,
    photo: "a can of three tennis balls with one ball beside it",
    colorways: [
      { key: "OPT", name: "Optic Yellow", family: "yellow", hex: "#dfff4f", look: "optic yellow balls and a clear can with a black cap" },
    ],
  },
  {
    slug: "cast-iron-kettlebell",
    sku: "KTB",
    name: "Cast Iron Kettlebell",
    subtitle: "Powder-Coated",
    description:
      "One piece of cast iron with a powder-coated grip that holds chalk and doesn't tear your hands. Flat base, wide window, honest weight.",
    details: ["Single-piece cast iron", "Powder-coat finish", "Weight marked in kg and lb"],
    category: "training",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Gym", "Strength Training"],
    createdAt: "2026-11-10T15:00:00Z",
    priceCents: 3500,
    sizePriceCents: { "8 kg": 3500, "12 kg": 4500, "16 kg": 5500, "20 kg": 6500, "24 kg": 7500 },
    sizes: [8, 12, 16, 20, 24].map((kg) => ({ size: `${kg} kg`, sort: 4000 + kg })),
    photo: "a cast iron kettlebell",
    colorways: [
      { key: "MBK", name: "Matte Black", family: "black", hex: "#1a1b1e", look: "matte black powder coat with the weight printed in cyan" },
    ],
  },
  {
    slug: "grip-yoga-mat",
    sku: "GYM",
    name: "Grip Yoga Mat 5 mm",
    subtitle: "Natural Rubber",
    description:
      "Natural rubber that grips harder the more you sweat, with 5 mm of cushion for knees and wrists. Alignment lines help you set up the same way every time.",
    details: ["Natural rubber base", "5 mm thick, 183 x 68 cm", "Laser-etched alignment lines"],
    category: "mats",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Yoga", "Pilates", "Flexibility"],
    createdAt: "2026-11-28T15:00:00Z",
    priceCents: 7800,
    sizes: ONE_SIZE,
    photo: "a yoga mat partly rolled out",
    colorways: [
      { key: "SGE", name: "Sage", family: "green", hex: "#9caf88", look: "sage green with subtle alignment lines" },
      { key: "CHR", name: "Charcoal", family: "grey", hex: "#3d4148", look: "charcoal grey with subtle alignment lines" },
    ],
  },
  {
    slug: "speed-rope",
    sku: "SPR",
    name: "Speed Rope",
    subtitle: "Ball-Bearing Jump Rope",
    description: "Sealed ball bearings and a coated steel cable for fast, smooth turns. Adjusts to your height in a minute.",
    details: ["Sealed ball-bearing handles", "Adjustable coated steel cable", "Fits up to 6'6\""],
    category: "training",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Gym", "Cardio", "Boxing"],
    createdAt: "2026-10-22T15:00:00Z",
    priceCents: 2200,
    sizes: ONE_SIZE,
    photo: "a speed jump rope with slim aluminum handles, loosely coiled",
    colorways: [
      { key: "BLK", name: "Black", family: "black", hex: "#141518", look: "black handles and a black cable" },
      { key: "CYN", name: "FUN Cyan", family: "cyan", hex: "#00d9e6", look: "cyan handles and a black cable" },
    ],
  },
  {
    slug: "resistance-band-set",
    sku: "RBS",
    name: "Resistance Band Set",
    subtitle: "5 Loop Bands",
    description: "Five fabric loop bands from extra-light to extra-heavy for warm-ups, glute work and mobility. They don't roll up your legs.",
    details: ["Five resistance levels", "Non-slip fabric", "Mesh carry pouch"],
    category: "training",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Gym", "Strength Training", "Yoga"],
    createdAt: "2026-10-18T15:00:00Z",
    priceCents: 2500,
    sizes: ONE_SIZE,
    photo: "five fabric resistance loop bands stacked in a fan",
    colorways: [
      { key: "MLT", name: "Multi", family: "multi", hex: "#7c3aed", look: "bands in graduated colors from light grey to deep purple" },
    ],
  },
  {
    slug: "agility-cone-set",
    sku: "AGC",
    name: "Agility Cone Set",
    subtitle: "12 Disc Cones + Carry",
    description: "Mark a pitch, a drill or a pickup boundary in seconds. Low-profile disc cones that stack flat and survive being stepped on.",
    details: ["12 flexible disc cones", "Stack-and-carry holder", "Bright colors visible across a field"],
    category: "training",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Soccer", "Football", "Speed"],
    createdAt: "2026-10-15T15:00:00Z",
    priceCents: 1800,
    sizes: ONE_SIZE,
    photo: "a stack of flexible disc cones on a carry holder with a few laid out",
    colorways: [
      { key: "HVO", name: "Hi-Vis Orange", family: "orange", hex: "#ff6a00", look: "hi-vis orange cones" },
    ],
  },

  // ---------------------------------------------------------------- accessories
  {
    slug: "gear-duffel-40l",
    sku: "GDF",
    name: "Gear Duffel 40L",
    subtitle: "Ventilated Shoe Pocket",
    description:
      "Big enough for a ball, shoes and a change, with a vented pocket that keeps game shoes away from everything else. Carry it by hand or on your back.",
    details: ["40 L main compartment", "Vented shoe pocket", "Converts to backpack straps", "Water-resistant base"],
    category: "bags",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Basketball", "Soccer", "Gym", "Volleyball"],
    featured: true,
    createdAt: "2026-12-04T15:00:00Z",
    priceCents: 6500,
    sizes: ONE_SIZE,
    photo: "a sporty duffel bag with a side shoe pocket",
    colorways: [
      { key: "BLK", name: "Black", family: "black", hex: "#121417", look: "black with a small reflective FUN Lab logo" },
      { key: "CYB", name: "Cyan / Black", family: "cyan", hex: "#00c8d4", look: "cyan body with black base and straps" },
    ],
  },
  {
    slug: "hydro-bottle",
    sku: "HYD",
    name: "Hydro Bottle",
    subtitle: "Insulated Steel",
    description: "Double-wall steel keeps water cold through a full afternoon of games. A chug lid that never leaks into your bag.",
    details: ["Double-wall vacuum insulation", "Leak-proof chug lid", "Cold for 24 hours"],
    category: "bottles",
    brand: "fun-lab",
    gender: "unisex",
    sports: ["Running", "Gym", "Basketball", "Hiking"],
    createdAt: "2026-11-01T15:00:00Z",
    priceCents: 2800,
    sizePriceCents: { "24 oz": 2800, "32 oz": 3400 },
    sizes: [
      { size: "24 oz", sort: 5024 },
      { size: "32 oz", sort: 5032 },
    ],
    photo: "an insulated steel water bottle with a chug lid",
    colorways: [
      { key: "BLK", name: "Black", family: "black", hex: "#141518", look: "matte black with a small cyan FUN Lab logo" },
      { key: "CYN", name: "FUN Cyan", family: "cyan", hex: "#00d9e6", look: "glossy cyan with a black lid" },
    ],
  },
  {
    slug: "court-cap",
    sku: "CAP",
    name: "Court Cap",
    subtitle: "Adjustable 6-Panel",
    description: "A lightweight, breathable cap for sunny courts and long runs. Curved brim, adjustable strap, sweat-wicking band.",
    details: ["Breathable performance fabric", "Sweat-wicking band", "Adjustable back strap"],
    category: "headwear",
    brand: "fun",
    gender: "unisex",
    sports: ["Tennis", "Running", "Pickleball"],
    createdAt: "2026-10-27T15:00:00Z",
    priceCents: 2800,
    sizes: ONE_SIZE,
    photo: "a six-panel athletic cap with a curved brim",
    colorways: [
      { key: "BLK", name: "Black", family: "black", hex: "#121417", look: "black with a small cyan FUN wordmark" },
      { key: "CYN", name: "FUN Cyan", family: "cyan", hex: "#00d9e6", look: "cyan with a small black FUN wordmark" },
    ],
  },
];

/** FNV-1a over the SKU: the same stock every time the seed runs. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function skuFor(product: CatalogProduct, colorway: CatalogColorway, size: SizeDef): string {
  const sizeCode = size.size.toUpperCase().replace(/[^A-Z0-9]+/g, "");
  return `${product.sku}-${colorway.key}-${sizeCode}`;
}

/** Roughly one size in ten is sold out; the rest hold 2–29 units. */
export function seedStock(sku: string): number {
  const h = hash(sku);
  if (h % 10 === 0) return 0;
  return 2 + (h % 28);
}

export type SeedVariant = {
  sku: string;
  size: string;
  sizeSort: number;
  priceCents: number;
  salePriceCents: number | null;
  stock: number;
};

/** Every variant a colorway sells, priced and stocked. */
export function variantsFor(product: CatalogProduct, colorway: CatalogColorway): SeedVariant[] {
  return product.sizes.map((size) => {
    const priceCents = product.sizePriceCents?.[size.size] ?? product.priceCents;
    const sku = skuFor(product, colorway, size);
    // A sale is a discount off each size's own price, never above it.
    const salePriceCents =
      colorway.saleCents != null
        ? Math.min(priceCents - 100, Math.round(priceCents * (colorway.saleCents / product.priceCents)))
        : null;
    return {
      sku,
      size: size.size,
      sizeSort: size.sort,
      priceCents,
      salePriceCents,
      stock: seedStock(sku),
    };
  });
}

/** Object path for a colorway's photo in the `shop` bucket. */
export function imagePathFor(product: CatalogProduct, colorway: CatalogColorway, ext = "webp"): string {
  return `products/${product.slug}/${colorway.key.toLowerCase()}.${ext}`;
}

/** The studio-photo prompt for one colorway; the same house style for every product. */
export function photoPromptFor(product: CatalogProduct, colorway: CatalogColorway): string {
  return [
    `Professional e-commerce product photograph of ${product.photo}, ${colorway.look}.`,
    "Single product, centered, three-quarter view, soft studio lighting, subtle shadow,",
    "seamless light grey background, sharp focus, photorealistic, no people, no text other than what is described,",
    "no real-world brand logos.",
  ].join(" ");
}
