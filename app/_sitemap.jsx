// app/_sitemap.jsx
// Overrides Expo Router's built-in /_sitemap page, which lists every route
// (admin, staff, business...) and the Expo version to anyone. It's a plain
// "Page not found" instead. Caddy also refuses /_sitemap (deploy/Caddyfile).
export { default } from "../components/NotFoundScreen";
