import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

/**
 * Only pages that exist. A sitemap listing a route that 404s is worse than no
 * sitemap: it is the one file a crawler treats as authoritative.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const updated = new Date();
  return ["", "/features", "/security", "/pricing", "/about", "/privacy", "/terms", "/support"].map((path) => ({
    url: `${siteUrl}${path}`,
    lastModified: updated,
    changeFrequency: "monthly" as const,
    priority: path === "" ? 1 : 0.7,
  }));
}
