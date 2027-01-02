/**
 * Reusable SEO & Schema.org helpers for Therustiva and future subdomains
 * (e.g. play.therustiva.com, games.therustiva.com, notes.therustiva.com, blog.therustiva.com).
 *
 * Works in browsers, Cloudflare Pages Functions / Workers, and Node scripts
 * with zero external dependencies.
 */

export const SITE_NAME = "Therustiva";
export const PRIMARY_ORIGIN = "https://therustiva.com";
export const ORGANIZATION_ID = `${PRIMARY_ORIGIN}/#organization`;
export const WEBSITE_ID = `${PRIMARY_ORIGIN}/#website`;
export const DEFAULT_FAVICON_ICO_PATH = "/assets/therustiva-favicon.ico";
export const DEFAULT_FAVICON_PNG_PATH = "/assets/therustiva-favicon-512.png";
export const DEFAULT_LOGO_URL = `${PRIMARY_ORIGIN}${DEFAULT_FAVICON_PNG_PATH}`;
export const DEFAULT_SOCIAL_IMAGE = Object.freeze({
  url: `${PRIMARY_ORIGIN}/assets/therustiva-social-preview-1200x630.png`,
  width: 1200,
  height: 630,
  alt: "Therustiva brand banner featuring the green leaf T logo and Create, Play, Learn, Grow tagline"
});

const HTML_ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

/**
 * Escapes text for safe inclusion inside HTML attributes and XML elements.
 *
 * @param {string} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

/**
 * Serializes JSON-LD safely for embedding inside <script type="application/ld+json">.
 *
 * @param {unknown} data
 * @returns {string}
 */
export function serializeJsonLd(data) {
  return JSON.stringify(data, null, 2).replace(/</g, "\\u003c");
}

/**
 * Normalizes a canonical URL to HTTPS, removes hash fragments, rejects preview
 * domains, and strips a leading `www.` on therustiva.com.
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeCanonicalUrl(rawUrl) {
  const url = new URL(String(rawUrl || "").trim());
  if (url.protocol !== "https:") {
    throw new Error(`Canonical URL must use https: ${rawUrl}`);
  }
  if (url.hostname.endsWith(".pages.dev")) {
    throw new Error(`Canonical URL must not point to a preview deployment: ${rawUrl}`);
  }
  if (url.hostname === "www.therustiva.com") {
    url.hostname = "therustiva.com";
  }
  url.hash = "";
  return url.toString();
}

/**
 * Validates that each page defines its own explicit SEO metadata rather than
 * falling back to copied homepage strings.
 *
 * @param {object} config
 * @returns {object}
 */
export function validateSeoConfig(config) {
  if (!config || typeof config !== "object") {
    throw new Error("SEO configuration object is required.");
  }
  const title = typeof config.title === "string" ? config.title.trim() : "";
  const description = typeof config.description === "string" ? config.description.trim() : "";
  const canonicalRaw = typeof config.canonicalUrl === "string" ? config.canonicalUrl.trim() : "";

  if (!title) {
    throw new Error("Page-specific SEO `title` is required.");
  }
  if (!description) {
    throw new Error("Page-specific SEO `description` is required.");
  }
  if (!canonicalRaw) {
    throw new Error("Page-specific SEO `canonicalUrl` is required.");
  }

  const canonicalUrl = normalizeCanonicalUrl(canonicalRaw);
  const hasExplicitNoImage = config.image === null || config.image === false;
  const rawImage = hasExplicitNoImage
    ? undefined
    : typeof config.image === "string" && config.image.trim()
      ? config.image
      : DEFAULT_SOCIAL_IMAGE.url;
  const image = rawImage ? normalizeCanonicalUrl(rawImage) : undefined;
  const usingDefaultImage = Boolean(image && image === DEFAULT_SOCIAL_IMAGE.url);
  const imageWidth = image
    ? Number.isFinite(Number(config.imageWidth)) && Number(config.imageWidth) > 0
      ? Math.round(Number(config.imageWidth))
      : usingDefaultImage
        ? DEFAULT_SOCIAL_IMAGE.width
        : undefined
    : undefined;
  const imageHeight = image
    ? Number.isFinite(Number(config.imageHeight)) && Number(config.imageHeight) > 0
      ? Math.round(Number(config.imageHeight))
      : usingDefaultImage
        ? DEFAULT_SOCIAL_IMAGE.height
        : undefined
    : undefined;
  const imageAlt = image
    ? typeof config.imageAlt === "string" && config.imageAlt.trim()
      ? config.imageAlt.trim()
      : usingDefaultImage
        ? DEFAULT_SOCIAL_IMAGE.alt
        : undefined
    : undefined;

  return {
    title,
    description,
    canonicalUrl,
    siteName: typeof config.siteName === "string" && config.siteName.trim() ? config.siteName.trim() : SITE_NAME,
    ogType: typeof config.ogType === "string" && config.ogType.trim() ? config.ogType.trim() : "website",
    ogLocale: typeof config.ogLocale === "string" && config.ogLocale.trim() ? config.ogLocale.trim() : "en_IN",
    twitterCard:
      typeof config.twitterCard === "string" && config.twitterCard.trim()
        ? config.twitterCard.trim()
        : image
          ? "summary_large_image"
          : "summary",
    image,
    imageWidth,
    imageHeight,
    imageAlt,
    robots: typeof config.robots === "string" && config.robots.trim() ? config.robots.trim() : undefined,
    structuredData: config.structuredData
  };
}

/**
 * Builds the canonical Therustiva Organization Schema.org node.
 *
 * @param {object} [options]
 * @returns {Record<string, unknown>}
 */
export function buildOrganizationSchema({
  id = ORGANIZATION_ID,
  name = SITE_NAME,
  url = `${PRIMARY_ORIGIN}/`,
  logo = DEFAULT_LOGO_URL,
  email = "hello@therustiva.com",
  areaServed = "India"
} = {}) {
  const node = {
    "@type": "Organization",
    "@id": id,
    name,
    url
  };
  if (logo) node.logo = normalizeCanonicalUrl(logo);
  if (email) node.email = email;
  if (areaServed) {
    node.areaServed = {
      "@type": "Country",
      name: areaServed
    };
  }
  return node;
}

/**
 * Builds a WebSite Schema.org node for therustiva.com or a dedicated subdomain app.
 *
 * @param {object} [options]
 * @returns {Record<string, unknown>}
 */
export function buildWebSiteSchema({
  id = WEBSITE_ID,
  name = SITE_NAME,
  url = `${PRIMARY_ORIGIN}/`,
  description,
  inLanguage = "en",
  publisherId = ORGANIZATION_ID
} = {}) {
  const node = {
    "@type": "WebSite",
    "@id": id,
    name,
    url,
    inLanguage,
    publisher: { "@id": publisherId }
  };
  if (description) node.description = description;
  return node;
}

/**
 * Builds a WebPage Schema.org node for an individual page.
 *
 * @param {object} options
 * @returns {Record<string, unknown>}
 */
export function buildWebPageSchema({
  id,
  url,
  title,
  description,
  inLanguage = "en",
  websiteId = WEBSITE_ID,
  aboutId,
  mainEntityId,
  breadcrumbId
}) {
  const canonicalUrl = normalizeCanonicalUrl(url);
  const node = {
    "@type": "WebPage",
    "@id": id || `${canonicalUrl}#webpage`,
    url: canonicalUrl,
    name: title,
    description,
    inLanguage,
    isPartOf: { "@id": websiteId }
  };
  if (aboutId) node.about = { "@id": aboutId };
  if (mainEntityId) node.mainEntity = { "@id": mainEntityId };
  if (breadcrumbId) node.breadcrumb = { "@id": breadcrumbId };
  return node;
}

/**
 * Builds a SoftwareApplication Schema.org node for interactive web apps/games/tools.
 *
 * @param {object} options
 * @returns {Record<string, unknown>}
 */
export function buildSoftwareApplicationSchema({
  id,
  name,
  url,
  description,
  applicationCategory = "WebApplication",
  operatingSystem = "Web Browser",
  browserRequirements,
  isAccessibleForFree = true,
  featureList,
  publisherId = ORGANIZATION_ID
}) {
  const canonicalUrl = normalizeCanonicalUrl(url);
  const node = {
    "@type": "SoftwareApplication",
    "@id": id || `${canonicalUrl}#app`,
    name,
    url: canonicalUrl,
    description,
    applicationCategory,
    operatingSystem,
    isAccessibleForFree,
    publisher: { "@id": publisherId }
  };
  if (browserRequirements) node.browserRequirements = browserRequirements;
  if (Array.isArray(featureList) && featureList.length > 0) {
    node.featureList = featureList;
  }
  return node;
}

/**
 * Builds a BreadcrumbList Schema.org node when genuine visible breadcrumbs exist.
 *
 * @param {Array<{ name: string, url: string }>} items
 * @param {object} [options]
 * @returns {Record<string, unknown>}
 */
export function buildBreadcrumbSchema(items, { id } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("BreadcrumbList requires at least one item.");
  }
  return {
    "@type": "BreadcrumbList",
    ...(id ? { "@id": id } : {}),
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: normalizeCanonicalUrl(item.url)
    }))
  };
}

/**
 * Builds an FAQPage Schema.org node matching visible Q&A pairs.
 *
 * @param {Array<{ question: string, answer: string }>} items
 * @param {object} [options]
 * @returns {Record<string, unknown>}
 */
export function buildFaqSchema(items, { id } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("FAQPage requires at least one question and answer.");
  }
  return {
    "@type": "FAQPage",
    ...(id ? { "@id": id } : {}),
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer
      }
    }))
  };
}

/**
 * Wraps Schema.org nodes in a single JSON-LD @graph envelope.
 *
 * @param {Array<Record<string, unknown>>} nodes
 * @returns {Record<string, unknown>}
 */
export function buildSeoGraph(nodes) {
  return {
    "@context": "https://schema.org",
    "@graph": nodes.filter(Boolean)
  };
}

/**
 * Renders Therustiva favicon and Apple touch icon `<link>` tags.
 * Use `baseUrl: PRIMARY_ORIGIN` on subdomains that do not mirror `/assets/`.
 *
 * @param {object} [options]
 * @returns {string}
 */
export function renderFaviconTags({ baseUrl = "" } = {}) {
  const prefix = baseUrl ? normalizeCanonicalUrl(baseUrl).replace(/\/+$/, "") : "";
  const icoHref = `${prefix}${DEFAULT_FAVICON_ICO_PATH}`;
  const pngHref = `${prefix}${DEFAULT_FAVICON_PNG_PATH}`;
  return [
    `<link rel="icon" href="${escapeHtml(icoHref)}" sizes="16x16 32x32 48x48 64x64 128x128 256x256">`,
    `<link rel="icon" type="image/png" sizes="512x512" href="${escapeHtml(pngHref)}">`,
    `<link rel="apple-touch-icon" sizes="512x512" href="${escapeHtml(pngHref)}">`
  ].join("\n");
}

/**
 * Renders complete `<head>` SEO HTML tags for SSR / Worker / static generators.
 *
 * @param {object} rawConfig
 * @param {{ includeFavicons?: boolean, faviconBaseUrl?: string }} [options]
 * @returns {string}
 */
export function renderSeoHeadTags(
  rawConfig,
  { includeFavicons = false, faviconBaseUrl = "" } = {}
) {
  const cfg = validateSeoConfig(rawConfig);
  const lines = [
    `<title>${escapeHtml(cfg.title)}</title>`,
    `<meta name="description" content="${escapeHtml(cfg.description)}">`,
    `<link rel="canonical" href="${escapeHtml(cfg.canonicalUrl)}">`
  ];

  if (includeFavicons) {
    lines.push(renderFaviconTags({ baseUrl: faviconBaseUrl }));
  }

  if (cfg.robots) {
    lines.push(`<meta name="robots" content="${escapeHtml(cfg.robots)}">`);
  }

  lines.push(
    `<meta property="og:title" content="${escapeHtml(cfg.title)}">`,
    `<meta property="og:description" content="${escapeHtml(cfg.description)}">`,
    `<meta property="og:url" content="${escapeHtml(cfg.canonicalUrl)}">`,
    `<meta property="og:type" content="${escapeHtml(cfg.ogType)}">`,
    `<meta property="og:site_name" content="${escapeHtml(cfg.siteName)}">`,
    `<meta property="og:locale" content="${escapeHtml(cfg.ogLocale)}">`
  );

  if (cfg.image) {
    lines.push(`<meta property="og:image" content="${escapeHtml(cfg.image)}">`);
    if (cfg.imageWidth) {
      lines.push(`<meta property="og:image:width" content="${escapeHtml(String(cfg.imageWidth))}">`);
    }
    if (cfg.imageHeight) {
      lines.push(`<meta property="og:image:height" content="${escapeHtml(String(cfg.imageHeight))}">`);
    }
    if (cfg.imageAlt) {
      lines.push(`<meta property="og:image:alt" content="${escapeHtml(cfg.imageAlt)}">`);
    }
  }

  lines.push(
    `<meta name="twitter:card" content="${escapeHtml(cfg.twitterCard)}">`,
    `<meta name="twitter:title" content="${escapeHtml(cfg.title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(cfg.description)}">`
  );

  if (cfg.image) {
    lines.push(`<meta name="twitter:image" content="${escapeHtml(cfg.image)}">`);
    if (cfg.imageAlt) {
      lines.push(`<meta name="twitter:image:alt" content="${escapeHtml(cfg.imageAlt)}">`);
    }
  }

  if (cfg.structuredData) {
    lines.push(
      `<script type="application/ld+json">\n${serializeJsonLd(cfg.structuredData)}\n</script>`
    );
  }

  return lines.join("\n");
}

function upsertHeadTag(doc, selector, tagName, attrs) {
  let el = doc.head.querySelector(selector);
  if (!el) {
    el = doc.createElement(tagName);
    doc.head.append(el);
  }
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  return el;
}

function removeHeadTag(doc, selector) {
  doc.head.querySelector(selector)?.remove();
}

/**
 * Applies page-specific SEO tags in the browser DOM for dynamic/SPA routes.
 *
 * @param {object} rawConfig
 * @param {{ doc?: Document }} [options]
 */
export function applyPageSeo(rawConfig, { doc = globalThis.document } = {}) {
  if (!doc || !doc.head) {
    throw new Error("applyPageSeo requires a DOM Document with <head>.");
  }
  const cfg = validateSeoConfig(rawConfig);

  doc.title = cfg.title;
  upsertHeadTag(doc, 'meta[name="description"]', "meta", {
    name: "description",
    content: cfg.description
  });
  upsertHeadTag(doc, 'link[rel="canonical"]', "link", {
    rel: "canonical",
    href: cfg.canonicalUrl
  });

  if (cfg.robots) {
    upsertHeadTag(doc, 'meta[name="robots"]', "meta", {
      name: "robots",
      content: cfg.robots
    });
  } else {
    removeHeadTag(doc, 'meta[name="robots"]');
  }

  upsertHeadTag(doc, 'meta[property="og:title"]', "meta", { property: "og:title", content: cfg.title });
  upsertHeadTag(doc, 'meta[property="og:description"]', "meta", { property: "og:description", content: cfg.description });
  upsertHeadTag(doc, 'meta[property="og:url"]', "meta", { property: "og:url", content: cfg.canonicalUrl });
  upsertHeadTag(doc, 'meta[property="og:type"]', "meta", { property: "og:type", content: cfg.ogType });
  upsertHeadTag(doc, 'meta[property="og:site_name"]', "meta", { property: "og:site_name", content: cfg.siteName });
  upsertHeadTag(doc, 'meta[property="og:locale"]', "meta", { property: "og:locale", content: cfg.ogLocale });

  if (cfg.image) {
    upsertHeadTag(doc, 'meta[property="og:image"]', "meta", { property: "og:image", content: cfg.image });
    if (cfg.imageWidth) {
      upsertHeadTag(doc, 'meta[property="og:image:width"]', "meta", {
        property: "og:image:width",
        content: String(cfg.imageWidth)
      });
    } else {
      removeHeadTag(doc, 'meta[property="og:image:width"]');
    }
    if (cfg.imageHeight) {
      upsertHeadTag(doc, 'meta[property="og:image:height"]', "meta", {
        property: "og:image:height",
        content: String(cfg.imageHeight)
      });
    } else {
      removeHeadTag(doc, 'meta[property="og:image:height"]');
    }
    if (cfg.imageAlt) {
      upsertHeadTag(doc, 'meta[property="og:image:alt"]', "meta", { property: "og:image:alt", content: cfg.imageAlt });
    } else {
      removeHeadTag(doc, 'meta[property="og:image:alt"]');
    }
  } else {
    removeHeadTag(doc, 'meta[property="og:image"]');
    removeHeadTag(doc, 'meta[property="og:image:width"]');
    removeHeadTag(doc, 'meta[property="og:image:height"]');
    removeHeadTag(doc, 'meta[property="og:image:alt"]');
  }

  upsertHeadTag(doc, 'meta[name="twitter:card"]', "meta", { name: "twitter:card", content: cfg.twitterCard });
  upsertHeadTag(doc, 'meta[name="twitter:title"]', "meta", { name: "twitter:title", content: cfg.title });
  upsertHeadTag(doc, 'meta[name="twitter:description"]', "meta", { name: "twitter:description", content: cfg.description });

  if (cfg.image) {
    upsertHeadTag(doc, 'meta[name="twitter:image"]', "meta", { name: "twitter:image", content: cfg.image });
    if (cfg.imageAlt) {
      upsertHeadTag(doc, 'meta[name="twitter:image:alt"]', "meta", { name: "twitter:image:alt", content: cfg.imageAlt });
    } else {
      removeHeadTag(doc, 'meta[name="twitter:image:alt"]');
    }
  } else {
    removeHeadTag(doc, 'meta[name="twitter:image"]');
    removeHeadTag(doc, 'meta[name="twitter:image:alt"]');
  }

  const existingLd = doc.head.querySelector('script[type="application/ld+json"][data-seo-managed="true"]');
  if (cfg.structuredData) {
    const script = existingLd || doc.createElement("script");
    script.type = "application/ld+json";
    script.setAttribute("data-seo-managed", "true");
    script.textContent = serializeJsonLd(cfg.structuredData);
    if (!existingLd) doc.head.append(script);
  } else {
    existingLd?.remove();
  }
}

/**
 * Renders an XML sitemap string from canonical URL entries.
 *
 * @param {Array<{ loc: string, lastmod?: string }>} entries
 * @returns {string}
 */
export function renderSitemapXml(entries) {
  const urls = entries.map((entry) => {
    const loc = normalizeCanonicalUrl(entry.loc);
    const lastmodTag = entry.lastmod ? `\n    <lastmod>${escapeHtml(entry.lastmod)}</lastmod>` : "";
    return `  <url>\n    <loc>${escapeHtml(loc)}</loc>${lastmodTag}\n  </url>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    ""
  ].join("\n");
}

/**
 * Renders a robots.txt payload for a Therustiva origin or subdomain.
 *
 * @param {object} [options]
 * @returns {string}
 */
export function renderRobotsTxt({
  sitemapUrl = `${PRIMARY_ORIGIN}/sitemap.xml`,
  allow = ["/"],
  disallow = []
} = {}) {
  const lines = ["User-agent: *"];
  for (const path of allow) {
    lines.push(`Allow: ${path}`);
  }
  for (const path of disallow) {
    lines.push(`Disallow: ${path}`);
  }
  if (sitemapUrl) {
    lines.push("", `Sitemap: ${normalizeCanonicalUrl(sitemapUrl)}`);
  }
  lines.push("");
  return lines.join("\n");
}
