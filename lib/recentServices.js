// lib/recentServices.js
// Services the person opened lately, newest first (at most 6), kept on this
// device only. Written by app/service/[serviceKey].jsx, shown on Services.
import { storage } from "./storage";

const KEY = "recent_services";
const MAX = 6;

export async function recentServices() {
  try {
    const list = JSON.parse((await storage.get(KEY)) || "[]");
    return Array.isArray(list) ? list.filter((item) => item && item.service_key).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/** Remembers { service_key, name, category } at the front of the list. */
export async function rememberService(service) {
  if (!service?.service_key) return;
  const entry = { service_key: String(service.service_key), name: String(service.name ?? ""), category: service.category ?? null };
  const list = (await recentServices()).filter((item) => item.service_key !== entry.service_key);
  await storage.set(KEY, JSON.stringify([entry, ...list].slice(0, MAX)));
}
