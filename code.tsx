import React, { useEffect, useMemo, useRef, useState } from "react";

declare global {
  namespace JSX {
    interface IntrinsicElements {
      [elemName: string]: any;
    }
  }
}

/**
 * Personal Book Library (single-file React app)
 * - Mobile-first UI
 * - Add / Edit / Delete books
 * - Search, filter, sort
 * - Reading status, rating, tags, notes
 * - Stats dashboard
 * - Local persistence (localStorage)
 * - Import/Export JSON (backup/restore)
 * - Optional ISBN lookup via Open Library (best-effort)
 *
 * Drop this into a Vite+React project as App.jsx.
 */

const STORAGE_KEY = "personal_book_library_v1";

const STATUS_OPTIONS = [
  "To Read",
  "Reading",
  "Read",
  "Paused",
  "DNF",
] as const;

type Status = (typeof STATUS_OPTIONS)[number];

type Book = {
  id: string;
  title: string;
  author: string;
  series?: string;
  isbn?: string;
  format?: "Print" | "eBook" | "Audio" | "PDF" | "Other";
  pages?: number;
  publishedYear?: number;
  genre?: string;
  tags: string[];
  status: Status;
  startedAt?: string; // YYYY-MM-DD
  finishedAt?: string; // YYYY-MM-DD
  rating?: number; // 0-5
  favorite?: boolean;
  notes?: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO
};

type SortKey =
  | "updatedAt"
  | "createdAt"
  | "title"
  | "author"
  | "status"
  | "rating"
  | "publishedYear";

type SortDir = "asc" | "desc";

function uid() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function todayYMD() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function safeParseJSON<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeTag(s: string) {
  return s
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^#/, "")
    .toLowerCase();
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function compare(a: any, b: any) {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { sensitivity: "base" });
}

function downloadText(filename: string, text: string, mime = "application/json") {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function pillClass(active: boolean) {
  return active
    ? "bg-black text-white border-black"
    : "bg-white text-black border-zinc-200 hover:border-zinc-400";
}

function formatDateLabel(ymd?: string) {
  if (!ymd) return "";
  const [y, m, d] = ymd.split("-").map((x) => Number(x));
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function pickStatusColor(status: Status) {
  switch (status) {
    case "To Read":
      return "bg-zinc-100";
    case "Reading":
      return "bg-amber-100";
    case "Read":
      return "bg-emerald-100";
    case "Paused":
      return "bg-sky-100";
    case "DNF":
      return "bg-rose-100";
    default:
      return "bg-zinc-100";
  }
}

function RatingStars({ value }: { value?: number }) {
  const v = clamp(Number(value ?? 0), 0, 5);
  return (
    <div className="flex items-center gap-0.5" aria-label={`Rating ${v} out of 5`}>
      {Array.from({ length: 5 }).map((_, i) => {
        const filled = i < v;
        return (
          <span
            key={i}
            className={filled ? "text-black" : "text-zinc-300"}
            style={{ fontSize: 14, lineHeight: 1 }}
          >
            ★
          </span>
        );
      })}
    </div>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center bg-white">
      <div className="text-lg font-semibold">Your library is empty</div>
      <div className="text-sm text-zinc-600 mt-1">
        Add your first book, then use search + filters to keep it organized.
      </div>
      <button
        onClick={onAdd}
        className="mt-4 inline-flex items-center justify-center rounded-2xl bg-black px-4 py-2 text-white shadow-sm active:scale-[0.99]"
      >
        Add a book
      </button>
    </div>
  );
}

function Modal({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    if (open) window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => panelRef.current?.focus(), 50);
    return () => window.clearTimeout(t);
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute inset-0 flex items-end sm:items-center justify-center p-3">
        <div
          ref={panelRef}
          tabIndex={-1}
          className="w-full sm:max-w-2xl rounded-3xl bg-white shadow-xl outline-none max-h-[92vh] overflow-auto"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <div className="sticky top-0 bg-white border-b border-zinc-100 rounded-t-3xl px-4 py-3 flex items-center justify-between">
            <div className="font-semibold">{title}</div>
            <button
              onClick={onClose}
              className="rounded-xl border border-zinc-200 px-3 py-1.5 text-sm hover:border-zinc-400"
            >
              Close
            </button>
          </div>
          <div className="p-4">{children}</div>
        </div>
      </div>
    </div>
  );
}

function ConfirmDialog({
  open,
  title,
  body,
  confirmText,
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmText: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <div className="text-sm text-zinc-700">{body}</div>
      <div className="mt-4 flex gap-2 justify-end">
        <button
          onClick={onCancel}
          className="rounded-2xl border border-zinc-200 px-4 py-2 text-sm hover:border-zinc-400"
        >
          Cancel
        </button>
        <button
          onClick={onConfirm}
          className={
            (danger ? "bg-rose-600" : "bg-black") +
            " rounded-2xl px-4 py-2 text-sm text-white shadow-sm active:scale-[0.99]"
          }
        >
          {confirmText}
        </button>
      </div>
    </Modal>
  );
}

function BookForm({
  mode,
  initial,
  onCancel,
  onSave,
}: {
  mode: "add" | "edit";
  initial?: Partial<Book>;
  onCancel: () => void;
  onSave: (book: Omit<Book, "id" | "createdAt" | "updatedAt">) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [author, setAuthor] = useState(initial?.author ?? "");
  const [series, setSeries] = useState(initial?.series ?? "");
  const [isbn, setIsbn] = useState(initial?.isbn ?? "");
  const [format, setFormat] = useState<Book["format"]>(initial?.format ?? "Print");
  const [pages, setPages] = useState(String(initial?.pages ?? ""));
  const [publishedYear, setPublishedYear] = useState(String(initial?.publishedYear ?? ""));
  const [genre, setGenre] = useState(initial?.genre ?? "");
  const [tagsRaw, setTagsRaw] = useState((initial?.tags ?? []).join(", "));
  const [status, setStatus] = useState<Status>(initial?.status ?? "To Read");
  const [startedAt, setStartedAt] = useState(initial?.startedAt ?? "");
  const [finishedAt, setFinishedAt] = useState(initial?.finishedAt ?? "");
  const [rating, setRating] = useState(String(initial?.rating ?? ""));
  const [favorite, setFavorite] = useState(Boolean(initial?.favorite ?? false));
  const [notes, setNotes] = useState(initial?.notes ?? "");

  const [busyLookup, setBusyLookup] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  function parseTags(raw: string) {
    const parts = raw
      .split(/[,\n]/g)
      .map(normalizeTag)
      .filter(Boolean);
    return Array.from(new Set(parts));
  }

  const canSave = title.trim().length > 0;

  function applyStatusAutofill(next: Status) {
    setStatus(next);
    if (next === "Reading") {
      if (!startedAt) setStartedAt(todayYMD());
      if (finishedAt) setFinishedAt("");
    }
    if (next === "Read") {
      if (!startedAt) setStartedAt(todayYMD());
      if (!finishedAt) setFinishedAt(todayYMD());
    }
    if (next === "To Read") {
      setStartedAt("");
      setFinishedAt("");
    }
    if (next === "DNF") {
      if (!startedAt) setStartedAt(todayYMD());
      setFinishedAt("");
    }
  }

  async function lookupByISBN() {
    const cleaned = isbn.replace(/[^0-9Xx]/g, "").toUpperCase();
    if (!cleaned) return;
    setBusyLookup(true);
    setLookupError(null);
    try {
      // Best-effort lookup. If offline / blocked, it will fail gracefully.
      const url = `https://openlibrary.org/isbn/${encodeURIComponent(cleaned)}.json`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Lookup failed (${res.status})`);
      const data: any = await res.json();

      if (data?.title && !title.trim()) setTitle(String(data.title));
      if (data?.publish_date && !publishedYear.trim()) {
        const match = String(data.publish_date).match(/(19\d{2}|20\d{2})/);
        if (match) setPublishedYear(match[1]);
      }
      if (data?.number_of_pages && !pages.trim()) setPages(String(data.number_of_pages));

      // Authors require another request; keep it simple and optional.
      if (Array.isArray(data?.authors) && data.authors.length && !author.trim()) {
        const first = data.authors[0];
        if (first?.key) {
          try {
            const aRes = await fetch(`https://openlibrary.org${first.key}.json`);
            if (aRes.ok) {
              const a = await aRes.json();
              if (a?.name) setAuthor(String(a.name));
            }
          } catch {
            // ignore
          }
        }
      }
    } catch (e: any) {
      setLookupError(e?.message ?? "Could not lookup ISBN.");
    } finally {
      setBusyLookup(false);
    }
  }

  function save() {
    const tags = parseTags(tagsRaw);
    const pagesNum = pages.trim() ? Number(pages) : undefined;
    const yearNum = publishedYear.trim() ? Number(publishedYear) : undefined;
    const ratingNum = rating.trim() ? clamp(Number(rating), 0, 5) : undefined;

    onSave({
      title: title.trim(),
      author: author.trim(),
      series: series.trim() || undefined,
      isbn: isbn.trim() || undefined,
      format: format ?? "Other",
      pages: Number.isFinite(pagesNum as any) ? pagesNum : undefined,
      publishedYear: Number.isFinite(yearNum as any) ? yearNum : undefined,
      genre: genre.trim() || undefined,
      tags,
      status,
      startedAt: startedAt || undefined,
      finishedAt: finishedAt || undefined,
      rating: Number.isFinite(ratingNum as any) ? ratingNum : undefined,
      favorite,
      notes: notes.trim() || undefined,
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Title *">
          <input
            value={title}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
            placeholder="e.g., Atomic Habits"
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
          />
        </Field>
        <Field label="Author">
          <input
            value={author}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAuthor(e.target.value)}
            placeholder="e.g., James Clear"
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
          />
        </Field>

        <Field label="Series (optional)">
          <input
            value={series}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSeries(e.target.value)}
            placeholder="e.g., Harry Potter"
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
          />
        </Field>
        <Field label="Genre (optional)">
          <input
            value={genre}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGenre(e.target.value)}
            placeholder="e.g., Self-help"
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
          />
        </Field>

        <Field label="ISBN (optional)">
          <div className="flex gap-2">
            <input
              value={isbn}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setIsbn(e.target.value)}
              placeholder="978..."
              className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
            />
            <button
              type="button"
              onClick={lookupByISBN}
              disabled={busyLookup || !isbn.trim()}
              className="shrink-0 rounded-2xl border border-zinc-200 px-3 py-2 text-sm hover:border-zinc-400 disabled:opacity-50"
              title="Best-effort lookup using Open Library"
            >
              {busyLookup ? "Looking…" : "Lookup"}
            </button>
          </div>
          {lookupError ? <div className="text-xs text-rose-600 mt-1">{lookupError}</div> : null}
        </Field>

        <Field label="Format">
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as any)}
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400 bg-white"
          >
            <option value="Print">Print</option>
            <option value="eBook">eBook</option>
            <option value="Audio">Audio</option>
            <option value="PDF">PDF</option>
            <option value="Other">Other</option>
          </select>
        </Field>

        <Field label="Pages">
          <input
            inputMode="numeric"
            value={pages}
            onChange={(e) => setPages(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="e.g., 320"
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
          />
        </Field>

        <Field label="Published year">
          <input
            inputMode="numeric"
            value={publishedYear}
            onChange={(e) => setPublishedYear(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
            placeholder="e.g., 2018"
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
          />
        </Field>

        <Field label="Tags (comma-separated)">
          <input
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="e.g., habits, productivity"
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
          />
        </Field>

        <Field label="Status">
          <div className="flex flex-wrap gap-2">
            {STATUS_OPTIONS.map((s) => (
              <button
                type="button"
                key={s}
                onClick={() => applyStatusAutofill(s)}
                className={
                  "rounded-full border px-3 py-1 text-sm " +
                  pillClass(status === s)
                }
              >
                {s}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Started">
          <input
            type="date"
            value={startedAt}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setStartedAt(e.target.value)}
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
          />
        </Field>

        <Field label="Finished">
          <input
            type="date"
            value={finishedAt}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFinishedAt(e.target.value)}
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
            disabled={status !== "Read"}
            title={status !== "Read" ? "Finish date is usually for Read status" : ""}
          />
        </Field>

        <Field label="Rating (0–5)">
          <input
            inputMode="numeric"
            value={rating}
            onChange={(e) => {
              const next = e.target.value.replace(/[^0-9]/g, "");
              setRating(next ? String(clamp(Number(next), 0, 5)) : "");
            }}
            placeholder="e.g., 5"
            className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
          />
        </Field>

        <Field label="Favorite">
          <label className="inline-flex items-center gap-2 rounded-2xl border border-zinc-200 px-3 py-2 w-fit">
            <input
              type="checkbox"
              checked={favorite}
              onChange={(e) => setFavorite(e.target.checked)}
            />
            <span className="text-sm">Mark as favorite</span>
          </label>
        </Field>
      </div>

      <Field label="Notes">
        <textarea
          value={notes}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNotes(e.target.value)}
          placeholder="Quick notes, quotes, where you left off, etc."
          rows={4}
          className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
        />
      </Field>

      <div className="flex items-center justify-between gap-3">
        <button
          onClick={onCancel}
          className="rounded-2xl border border-zinc-200 px-4 py-2 text-sm hover:border-zinc-400"
        >
          Cancel
        </button>

        <button
          onClick={save}
          disabled={!canSave}
          className="rounded-2xl bg-black px-4 py-2 text-sm text-white shadow-sm disabled:opacity-50 active:scale-[0.99]"
        >
          {mode === "add" ? "Add book" : "Save changes"}
        </button>
      </div>

      <div className="text-xs text-zinc-500">
        Tip: If you set Status to <b>Reading</b> or <b>Read</b>, the form will auto-fill
        dates (you can always edit them).
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-medium text-zinc-700 mb-1">{label}</div>
      {children}
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
}) {
  return (
    <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="text-xs text-zinc-600">{label}</div>
      <div className="text-2xl font-semibold mt-1">{value}</div>
      {sub ? <div className="text-xs text-zinc-500 mt-1">{sub}</div> : null}
    </div>
  );
}

function TagPill({ tag, onClick }: { tag: string; onClick?: () => void }) {
  const ButtonOrDiv: any = onClick ? "button" : "div";
  return (
    <ButtonOrDiv
      onClick={onClick}
      className={
        "inline-flex items-center rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-xs text-zinc-700 " +
        (onClick ? "hover:border-zinc-400" : "")
      }
      title={onClick ? `Filter by tag: ${tag}` : tag}
    >
      #{tag}
    </ButtonOrDiv>
  );
}

export default function App() {
  const [books, setBooks] = useState<Book[]>(() =>
    safeParseJSON<Book[]>(localStorage.getItem(STORAGE_KEY), [])
  );

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<Status | "All">("All");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("updatedAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const importRef = useRef<HTMLInputElement | null>(null);

  // Persist
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(books));
  }, [books]);

  const countsByStatus = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of STATUS_OPTIONS) m[s] = 0;
    for (const b of books) m[b.status] = (m[b.status] ?? 0) + 1;
    return m as Record<Status, number>;
  }, [books]);

  const totalPagesRead = useMemo(() => {
    // Rough metric: sum pages of Read books.
    return books
      .filter((b) => b.status === "Read")
      .reduce((acc, b) => acc + (b.pages ?? 0), 0);
  }, [books]);

  const topTags = useMemo(() => {
    const freq = new Map<string, number>();
    for (const b of books) {
      for (const t of b.tags) freq.set(t, (freq.get(t) ?? 0) + 1);
    }
    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
  }, [books]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();

    const out = books.filter((b) => {
      if (statusFilter !== "All" && b.status !== statusFilter) return false;
      if (favoritesOnly && !b.favorite) return false;
      if (tagFilter && !b.tags.includes(tagFilter)) return false;

      if (!q) return true;
      const hay = [
        b.title,
        b.author,
        b.series ?? "",
        b.isbn ?? "",
        b.genre ?? "",
        (b.tags ?? []).join(" "),
        b.notes ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });

    out.sort((a, b) => {
      const base = compare((a as any)[sortKey], (b as any)[sortKey]);
      return sortDir === "asc" ? base : -base;
    });

    return out;
  }, [books, favoritesOnly, search, sortDir, sortKey, statusFilter, tagFilter]);

  const editing = useMemo(() => {
    if (!editId) return null;
    return books.find((b) => b.id === editId) ?? null;
  }, [books, editId]);

  function openAdd() {
    setEditId(null);
    setModalOpen(true);
  }

  function openEdit(id: string) {
    setEditId(id);
    setModalOpen(true);
  }

  function upsertBook(payload: Omit<Book, "id" | "createdAt" | "updatedAt">) {
    const now = new Date().toISOString();

    setBooks((prev) => {
      if (editId) {
        return prev.map((b) =>
          b.id === editId
            ? {
                ...b,
                ...payload,
                updatedAt: now,
              }
            : b
        );
      }

      // Basic "soft" dedupe suggestion: if exact title+author exists, still allow add,
      // but add a suffix to avoid confusion in UI. (User can edit later.)
      const exists = prev.some(
        (b) =>
          b.title.trim().toLowerCase() === payload.title.trim().toLowerCase() &&
          (b.author ?? "").trim().toLowerCase() === (payload.author ?? "").trim().toLowerCase()
      );

      const safeTitle = exists ? `${payload.title} (copy)` : payload.title;

      const book: Book = {
        id: uid(),
        ...payload,
        title: safeTitle,
        tags: payload.tags ?? [],
        createdAt: now,
        updatedAt: now,
      };

      return [book, ...prev];
    });

    setModalOpen(false);
  }

  function deleteBook(id: string) {
    setBooks((prev) => prev.filter((b) => b.id !== id));
  }

  function exportJSON() {
    const data = {
      version: 1,
      exportedAt: new Date().toISOString(),
      books,
    };
    downloadText(`book-library-backup_${todayYMD()}.json`, JSON.stringify(data, null, 2));
  }

  function exportCSV() {
    const headers = [
      "title",
      "author",
      "series",
      "isbn",
      "format",
      "pages",
      "publishedYear",
      "genre",
      "tags",
      "status",
      "startedAt",
      "finishedAt",
      "rating",
      "favorite",
      "notes",
      "createdAt",
      "updatedAt",
    ];

    const rows = books.map((b) =>
      headers
        .map((h) => {
          const v = (b as any)[h];
          const cell =
            Array.isArray(v) ? v.join("|") :
            typeof v === "boolean" ? (v ? "true" : "false") :
            v == null ? "" :
            String(v);
          // CSV escape
          const escaped = cell.replace(/"/g, '""');
          return `"${escaped}"`;
        })
        .join(",")
    );

    const csv = [headers.join(","), ...rows].join("\n");
    downloadText(`book-library_${todayYMD()}.csv`, csv, "text/csv");
  }

  function triggerImport() {
    importRef.current?.click();
  }

  async function onImportFile(file: File) {
    const text = await file.text();
    const parsed = safeParseJSON<any>(text, null);
    if (!parsed) {
      alert("Could not read that file as JSON.");
      return;
    }

    const imported: Book[] = Array.isArray(parsed) ? parsed : parsed.books;
    if (!Array.isArray(imported)) {
      alert("That file doesn't look like a book backup.");
      return;
    }

    // Normalize and merge (by id if present)
    const now = new Date().toISOString();
    const cleaned = imported
      .map((b: any) => {
        const id = typeof b.id === "string" && b.id ? b.id : uid();
        const tags = Array.isArray(b.tags)
          ? b.tags.map((t: any) => normalizeTag(String(t))).filter(Boolean)
          : [];
        const status: Status = STATUS_OPTIONS.includes(b.status) ? b.status : "To Read";
        return {
          id,
          title: String(b.title ?? "").trim(),
          author: String(b.author ?? "").trim(),
          series: b.series ? String(b.series) : undefined,
          isbn: b.isbn ? String(b.isbn) : undefined,
          format: b.format ?? "Print",
          pages: Number.isFinite(Number(b.pages)) ? Number(b.pages) : undefined,
          publishedYear: Number.isFinite(Number(b.publishedYear)) ? Number(b.publishedYear) : undefined,
          genre: b.genre ? String(b.genre) : undefined,
          tags,
          status,
          startedAt: b.startedAt ? String(b.startedAt) : undefined,
          finishedAt: b.finishedAt ? String(b.finishedAt) : undefined,
          rating: Number.isFinite(Number(b.rating)) ? clamp(Number(b.rating), 0, 5) : undefined,
          favorite: Boolean(b.favorite ?? false),
          notes: b.notes ? String(b.notes) : undefined,
          createdAt: b.createdAt ? String(b.createdAt) : now,
          updatedAt: b.updatedAt ? String(b.updatedAt) : now,
        } as Book;
      })
      .filter((b) => b.title.length > 0);

    setBooks((prev) => {
      const byId = new Map(prev.map((b) => [b.id, b] as const));
      for (const b of cleaned) {
        const existing = byId.get(b.id);
        if (!existing) {
          byId.set(b.id, b);
          continue;
        }
        // Merge with "new wins" for imported
        byId.set(b.id, { ...existing, ...b, updatedAt: now });
      }
      // Keep most recently updated at top by default
      return [...byId.values()].sort((a, b) => compare(a.updatedAt, b.updatedAt) * -1);
    });
  }

  function clearAll() {
    setBooks([]);
    setSearch("");
    setStatusFilter("All");
    setFavoritesOnly(false);
    setTagFilter(null);
  }

  const activeFilters = useMemo(() => {
    const list: { key: string; label: string; clear: () => void }[] = [];
    if (search.trim()) list.push({ key: "q", label: `Search: “${search.trim()}”`, clear: () => setSearch("") });
    if (statusFilter !== "All") list.push({ key: "s", label: `Status: ${statusFilter}`, clear: () => setStatusFilter("All") });
    if (favoritesOnly) list.push({ key: "f", label: "Favorites only", clear: () => setFavoritesOnly(false) });
    if (tagFilter) list.push({ key: "t", label: `Tag: #${tagFilter}`, clear: () => setTagFilter(null) });
    return list;
  }, [favoritesOnly, search, statusFilter, tagFilter]);

  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="sticky top-0 z-40 bg-zinc-50/80 backdrop-blur border-b border-zinc-100">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-lg font-semibold leading-tight">Savanah's Book Library</div>
            <div className="text-xs text-zinc-600">Everything is saved on this device (localStorage).</div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={openAdd}
              className="rounded-2xl bg-black px-4 py-2 text-sm text-white shadow-sm active:scale-[0.99]"
            >
              + Add
            </button>

            <div className="relative group">
              <button className="rounded-2xl border border-zinc-200 px-3 py-2 text-sm hover:border-zinc-400">
                Tools ▾
              </button>
              <div className="hidden group-hover:block group-focus-within:block absolute right-0 mt-2 w-56 rounded-2xl border border-zinc-200 bg-white shadow-lg p-2">
                <button
                  onClick={exportJSON}
                  className="w-full text-left rounded-xl px-3 py-2 text-sm hover:bg-zinc-50"
                >
                  Export backup (JSON)
                </button>
                <button
                  onClick={exportCSV}
                  className="w-full text-left rounded-xl px-3 py-2 text-sm hover:bg-zinc-50"
                >
                  Export CSV
                </button>
                <button
                  onClick={triggerImport}
                  className="w-full text-left rounded-xl px-3 py-2 text-sm hover:bg-zinc-50"
                >
                  Import backup (JSON)
                </button>
                <div className="my-1 h-px bg-zinc-100" />
                <button
                  onClick={() => setConfirmDeleteId("__ALL__")}
                  className="w-full text-left rounded-xl px-3 py-2 text-sm hover:bg-zinc-50 text-rose-700"
                >
                  Clear all books
                </button>
              </div>
            </div>

            <input
              ref={importRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) onImportFile(f);
              }}
            />
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        {/* Stats */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatCard label="Total" value={books.length} />
          <StatCard label="To Read" value={countsByStatus["To Read"]} />
          <StatCard label="Reading" value={countsByStatus["Reading"]} />
          <StatCard label="Read" value={countsByStatus["Read"]} sub={<span>~{totalPagesRead} pages</span>} />
          <StatCard label="Paused" value={countsByStatus["Paused"]} />
          <StatCard label="DNF" value={countsByStatus["DNF"]} />
        </section>

        {/* Controls */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2">
              <div className="text-xs font-medium text-zinc-700 mb-1">Search</div>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, author, tags, notes…"
                className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400"
              />
            </div>

            <div>
              <div className="text-xs font-medium text-zinc-700 mb-1">Sort</div>
              <div className="flex gap-2">
                <select
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as any)}
                  className="w-full rounded-2xl border border-zinc-200 px-3 py-2 outline-none focus:border-zinc-400 bg-white"
                >
                  <option value="updatedAt">Recently updated</option>
                  <option value="createdAt">Recently added</option>
                  <option value="title">Title</option>
                  <option value="author">Author</option>
                  <option value="status">Status</option>
                  <option value="rating">Rating</option>
                  <option value="publishedYear">Published year</option>
                </select>
                <button
                  onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                  className="shrink-0 rounded-2xl border border-zinc-200 px-3 py-2 text-sm hover:border-zinc-400"
                  title="Toggle sort direction"
                >
                  {sortDir === "asc" ? "↑" : "↓"}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="text-xs font-medium text-zinc-700 mr-1">Status:</div>
            <button
              onClick={() => setStatusFilter("All")}
              className={"rounded-full border px-3 py-1 text-sm " + pillClass(statusFilter === "All")}
            >
              All
            </button>
            {STATUS_OPTIONS.map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={"rounded-full border px-3 py-1 text-sm " + pillClass(statusFilter === s)}
              >
                {s}
              </button>
            ))}

            <label className="ml-auto inline-flex items-center gap-2 rounded-2xl border border-zinc-200 px-3 py-1.5 text-sm hover:border-zinc-400">
              <input
                type="checkbox"
                checked={favoritesOnly}
                onChange={(e) => setFavoritesOnly(e.target.checked)}
              />
              Favorites
            </label>
          </div>

          {activeFilters.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {activeFilters.map((f) => (
                <button
                  key={f.key}
                  onClick={f.clear}
                  className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs hover:border-zinc-400"
                  title="Clear filter"
                >
                  {f.label} ✕
                </button>
              ))}
              <button
                onClick={() => {
                  setSearch("");
                  setStatusFilter("All");
                  setFavoritesOnly(false);
                  setTagFilter(null);
                }}
                className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs hover:border-zinc-400"
              >
                Clear all filters
              </button>
            </div>
          ) : null}

          {topTags.length ? (
            <div className="mt-4">
              <div className="text-xs font-medium text-zinc-700 mb-2">Top tags</div>
              <div className="flex flex-wrap gap-2">
                {topTags.map(([t, n]) => (
                  <div key={t} className="flex items-center gap-1">
                    <TagPill
                      tag={t}
                      onClick={() => setTagFilter((cur) => (cur === t ? null : t))}
                    />
                    <span className="text-xs text-zinc-500">{n}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>

        {/* List */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <div className="text-sm text-zinc-700">
              Showing <b>{filtered.length}</b> of <b>{books.length}</b>
              {tagFilter ? (
                <>
                  {" "}• Tag filter: <b>#{tagFilter}</b>
                </>
              ) : null}
            </div>
            <div className="text-xs text-zinc-500">Tap a book to edit.</div>
          </div>

          {books.length === 0 ? (
            <EmptyState onAdd={openAdd} />
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm text-zinc-700">
              Nothing matches your current filters.
              <div className="mt-2">
                <button
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("All");
                    setFavoritesOnly(false);
                    setTagFilter(null);
                  }}
                  className="rounded-2xl border border-zinc-200 px-3 py-2 text-sm hover:border-zinc-400"
                >
                  Clear filters
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filtered.map((b) => (
                <button
                  key={b.id}
                  onClick={() => openEdit(b.id)}
                  className="text-left rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm hover:border-zinc-400 active:scale-[0.995]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{b.title}</div>
                      <div className="text-sm text-zinc-600 truncate">{b.author || "Unknown author"}</div>
                    </div>
                    <div className="shrink-0 flex items-center gap-2">
                      {b.favorite ? <span title="Favorite">❤️</span> : null}
                      <span
                        className={
                          "text-xs px-2 py-1 rounded-full border border-zinc-200 " +
                          pickStatusColor(b.status)
                        }
                      >
                        {b.status}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between">
                    <RatingStars value={b.rating} />
                    <div className="text-xs text-zinc-500">
                      {b.status === "Read" && b.finishedAt
                        ? `Finished ${formatDateLabel(b.finishedAt)}`
                        : b.status === "Reading" && b.startedAt
                        ? `Started ${formatDateLabel(b.startedAt)}`
                        : b.publishedYear
                        ? `Published ${b.publishedYear}`
                        : ""}
                    </div>
                  </div>

                  {(b.genre || b.series || (b.pages ?? 0) > 0) ? (
                    <div className="mt-2 text-xs text-zinc-600 flex flex-wrap gap-x-2 gap-y-1">
                      {b.genre ? <span className="rounded-full bg-zinc-100 px-2 py-0.5">{b.genre}</span> : null}
                      {b.series ? <span className="rounded-full bg-zinc-100 px-2 py-0.5">Series: {b.series}</span> : null}
                      {b.pages ? <span className="rounded-full bg-zinc-100 px-2 py-0.5">{b.pages} pages</span> : null}
                      {b.format ? <span className="rounded-full bg-zinc-100 px-2 py-0.5">{b.format}</span> : null}
                    </div>
                  ) : null}

                  {b.tags?.length ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {b.tags.slice(0, 6).map((t) => (
                        <TagPill
                          key={t}
                          tag={t}
                          onClick={(e?: any) => {
                            // prevent card click from opening editor
                            if (e?.stopPropagation) e.stopPropagation();
                            setTagFilter((cur) => (cur === t ? null : t));
                          }}
                        />
                      ))}
                      {b.tags.length > 6 ? (
                        <span className="text-xs text-zinc-500">+{b.tags.length - 6} more</span>
                      ) : null}
                    </div>
                  ) : null}

                  {b.notes ? (
                    <div className="mt-3 text-xs text-zinc-600 line-clamp-3">
                      {b.notes}
                    </div>
                  ) : null}
                </button>
              ))}
            </div>
          )}
        </section>

        <footer className="text-xs text-zinc-500 pt-4 pb-8">
          <div className="rounded-2xl border border-zinc-200 bg-white p-4">
            <div className="font-medium text-zinc-700">Quick tips</div>
            <ul className="mt-2 list-disc pl-5 space-y-1">
              <li>
                Use <b>Export backup (JSON)</b> once in a while so you don’t lose your library.
              </li>
              <li>
                Tap <b>tags</b> to filter by them (tap again to clear).
              </li>
              <li>
                If you want cloud sync later, I can convert this to Firebase/Supabase or a Google Sheets-backed app.
              </li>
            </ul>
          </div>
        </footer>
      </main>

      {/* Add/Edit modal */}
      <Modal
        open={modalOpen}
        title={editId ? "Edit book" : "Add book"}
        onClose={() => setModalOpen(false)}
      >
        <BookForm
          mode={editId ? "edit" : "add"}
          initial={editing ?? undefined}
          onCancel={() => setModalOpen(false)}
          onSave={upsertBook}
        />

        {editId ? (
          <div className="mt-4 pt-4 border-t border-zinc-100 flex items-center justify-between">
            <div className="text-xs text-zinc-500">
              Last updated: {editing?.updatedAt ? new Date(editing.updatedAt).toLocaleString() : ""}
            </div>
            <button
              onClick={() => {
                setModalOpen(false);
                setConfirmDeleteId(editId);
              }}
              className="rounded-2xl border border-rose-200 px-4 py-2 text-sm text-rose-700 hover:border-rose-300"
            >
              Delete
            </button>
          </div>
        ) : null}
      </Modal>

      {/* Delete confirm */}
      <ConfirmDialog
        open={confirmDeleteId != null}
        title={confirmDeleteId === "__ALL__" ? "Clear all books?" : "Delete this book?"}
        body={
          confirmDeleteId === "__ALL__"
            ? "This deletes your entire library from this device. Export a backup first if you might want it later."
            : "This cannot be undone."
        }
        confirmText={confirmDeleteId === "__ALL__" ? "Clear all" : "Delete"}
        danger
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          const id = confirmDeleteId;
          setConfirmDeleteId(null);
          if (id === "__ALL__") clearAll();
          else if (id) deleteBook(id);
        }}
      />
    </div>
  );
}
