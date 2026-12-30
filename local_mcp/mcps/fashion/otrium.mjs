// Otrium: its pages are made on the server (Next.js) and carry the products
// as JSON in __NEXT_DATA__. Its own search runs in the browser through a
// search service, so this MCP reads the brand pages (/merken/<brand>/<gender>,
// 72 products a page) and filters them itself. Its robots.txt allows this.
import { getPage } from "../autoparts/http.mjs";

const BASE = "https://www.otrium.nl";
export const GENDERS = { women: "dames", men: "heren", kids: "kids" };

function nextData(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>([^]*?)<\/script>/.exec(html);
  if (!m) throw new Error("Otrium's page has no product data");
  try { return JSON.parse(m[1]); } catch { throw new Error("Otrium's page has unreadable product data"); }
}

/** Every brand on Otrium → [{ name, slug }]. */
export async function brands() {
  return getPage(`${BASE}/merken`, ({ status, html }) => {
    if (status === 404) throw new Error("Otrium's list of brands is not there");
    const list = nextData(html).props?.pageProps?.brands;
    if (!Array.isArray(list) || !list.length) throw new Error("Otrium's list of brands is empty");
    return list.map((b) => ({ name: String(b.name ?? "").trim().slice(0, 80), slug: String(b.slug ?? "") })).filter((b) => b.name && /^[a-z0-9-]+$/.test(b.slug));
  });
}

// "int-m" → "M", "eu-42" → "EU 42", "waist/length-w32l32" → "W32 L32".
const SYSTEM = { int: "", eu: "EU ", us: "US ", uk: "UK ", "waist/length": "" };
function sizes(given) {
  const out = (Array.isArray(given) ? given : []).map((s) => /^([a-z/]+)-(.+)$/.exec(String(s))).filter(Boolean)
    .map(([, system, value]) => {
      const jeans = /^w(\d+)l(\d+)$/i.exec(value);
      if (jeans) return `W${jeans[1]} L${jeans[2]}`;
      return `${SYSTEM[system] ?? `${system.toUpperCase()} `}${system === "int" ? value.toUpperCase() : value}`;
    });
  // Shoes come in EU, US and UK sizes: EU is enough.
  const eu = out.filter((x) => x.startsWith("EU "));
  const list = [...new Set(eu.length ? eu : out)];
  const ORDER = ["XXXS", "XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "4XL", "5XL"];
  const rank = (x) => { const j = /^W(\d+) L(\d+)$/.exec(x); return j ? 1000 + Number(j[1]) * 100 + Number(j[2]) : ORDER.includes(x) ? ORDER.indexOf(x) : 100 + (parseFloat(x.replace(/^[A-Z]+ /, "")) || 0); };
  return list.length ? list.sort((a, b) => rank(a) - rank(b)).slice(0, 40) : null;
}

const money = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };

/** One page (1, 2, ...) of a brand → { total, pages, products } or null when the page isn't there. */
export async function brandPage(slug, gender, page) {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error("not a brand of Otrium");
  const path = `/merken/${slug}${gender ? `/${GENDERS[gender]}` : ""}`;
  return getPage(`${BASE}${path}${page > 1 ? `?page=${page}` : ""}`, ({ status, html }) => {
    if (status === 404) return null;
    const data = nextData(html);
    // An unknown brand leads to the list of brands.
    if (data.page === "/404" || data.page === "/brands") return null;
    const list = data.props?.pageProps?.initialListingState;
    if (!list) throw new Error("Otrium's page has no product list");
    return {
      total: Number(list.totalResults) || 0, pages: Number(list.totalPages) || 0,
      products: (list.products ?? []).map((p) => {
        const price = money(p.price);
        const was = money(p.regular_price);
        return {
          name: String(p.name ?? "").slice(0, 200), brand: p.brand?.name ?? null, price, ...(was && price && was > price ? { was, discount_pct: Math.round((1 - price / was) * 100) } : {}),
          sizes: sizes(p.available_sizes),
          categories: [...new Set((p.translated_category_names ?? []).map(String))].slice(0, 8),
          for: (p.product_shop_type ?? []).map(String),
          labels: (p.labels ?? []).map((l) => String(l.value ?? "")).filter(Boolean).slice(0, 4),
          url: `${BASE}/product/${encodeURIComponent(p.slug)}`,
        };
      }).filter((p) => p.name && p.price),
    };
  });
}
