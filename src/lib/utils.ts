import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { format, formatDistanceToNow, isAfter, isValid, parseISO } from "date-fns";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function toJsDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return isValid(value) ? value : null;
  if (typeof value === "object" && value !== null && "toDate" in value && typeof (value as { toDate: () => Date }).toDate === "function") {
    const d = (value as { toDate: () => Date }).toDate();
    return isValid(d) ? d : null;
  }
  if (typeof value === "string") {
    const d = parseISO(value);
    if (isValid(d)) return d;
    const fallback = new Date(value);
    return isValid(fallback) ? fallback : null;
  }
  if (typeof value === "number") {
    const d = new Date(value);
    return isValid(d) ? d : null;
  }
  return null;
}

export function formatDate(value: unknown, pattern = "dd MMM yyyy"): string {
  const d = toJsDate(value);
  return d ? format(d, pattern) : "—";
}

export function formatDateTime(value: unknown): string {
  const d = toJsDate(value);
  return d ? format(d, "dd MMM yyyy, hh:mm a") : "—";
}

export function formatRelativeTime(value: unknown): string {
  const d = toJsDate(value);
  return d ? formatDistanceToNow(d, { addSuffix: true }) : "just now";
}

export function isTaskOverdue(dueDate: string | undefined, status: string): boolean {
  if (!dueDate || status === "Completed") return false;
  const due = toJsDate(dueDate);
  if (!due) return false;
  const endOfDueDay = new Date(due);
  endOfDueDay.setHours(23, 59, 59, 999);
  return isAfter(new Date(), endOfDueDay);
}

export function getInitials(name: string): string {
  if (!name) return "WG";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function generateShortCode(prefix: string): string {
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${randomPart}`;
}
