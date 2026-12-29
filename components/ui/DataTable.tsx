"use client";

import { useMemo, useState } from "react";
import Pagination from "./Pagination";

export interface Column<T> {
  key: string;
  label: string;
  sortable?: boolean;
  render?: (row: T) => React.ReactNode;
  className?: string;
}

/** All text in a row, also of the visitor, resident or room inside it. */
function textOf(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return Object.values(value).map(textOf).join("\n");
  return String(value);
}

export default function DataTable<T extends { id: string }>({
  columns,
  data,
  pageSize = 10,
  search,
  onRowClick,
  emptyMessage = "No records found.",
}: {
  columns: Column<T>[];
  data: T[];
  pageSize?: number;
  search?: string;
  onRowClick?: (row: T) => void;
  emptyMessage?: string;
}) {
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const filtered = useMemo(() => {
    if (!search) return data;
    const q = search.toLowerCase();
    return data.filter((row) => textOf(row).toLowerCase().includes(q));
  }, [data, search]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    return [...filtered].sort((a, b) => {
      const aVal = a[sortKey as keyof T] ?? "";
      const bVal = b[sortKey as keyof T] ?? "";
      const cmp = String(aVal).localeCompare(String(bVal));
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [filtered, sortKey, sortDir]);

  const totalPages = Math.ceil(sorted.length / pageSize);
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  function handleSort(key: string) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  return (
    <div className="overflow-hidden rounded-card border border-ink/15">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-ink/15 bg-paper-dim font-mono text-[11px] uppercase tracking-widest text-ink/65">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-3 font-medium ${col.className ?? ""}`}
                  aria-sort={sortKey === col.key ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
                >
                  {col.sortable ? (
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className="focus-ring inline-flex items-center gap-1 rounded-sm uppercase hover:text-ink"
                    >
                      {col.label}
                      <span aria-hidden="true">{sortKey !== col.key ? "↕" : sortDir === "asc" ? "↑" : "↓"}</span>
                    </button>
                  ) : (
                    col.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12 text-center text-sm text-ink/65">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paged.map((row) => (
                <tr
                  key={row.id}
                  className={`border-b border-ink/10 transition-colors last:border-b-0 ${
                    onRowClick
                      ? "focus-ring cursor-pointer hover:bg-paper-dim/60"
                      : "hover:bg-paper-dim/40"
                  }`}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          // Not for a button or link inside the row.
                          if (e.key === "Enter" && e.target === e.currentTarget) onRowClick(row);
                        }
                      : undefined
                  }
                >
                  {columns.map((col) => (
                    <td key={col.key} className={`px-4 py-3 text-[15px] ${col.className ?? ""}`}>
                      {col.render
                        ? col.render(row)
                        : String((row[col.key as keyof T] as React.ReactNode) ?? "—")}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <div className="border-t border-ink/10 bg-paper-dim px-4 py-3">
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}
