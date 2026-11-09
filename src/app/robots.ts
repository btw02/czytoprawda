import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/research", "/settings", "/notifications", "/bookmarks", "/review", "/admin", "/api/", "/ask", "/login", "/register"] }],
  };
}
