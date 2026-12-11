"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

type Column = { key: string; label: string; width?: string; num?: boolean };
type Row = Record<string, string | number | null> & { _href?: string };

/** Brand kits as a quiet table: search across all columns, click a header to sort, click a name to open it. */
export function BrandsTable({ columns, rows, empty }: { columns: Column[]; rows: Row[]; empty: string }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);

  const view = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = needle ? rows.filter((r) => columns.some((c) => String(r[c.key] ?? "").toLowerCase().includes(needle))) : rows;
    if (sort) {
      out = [...out].sort((a, b) => {
        const x = a[sort.key] ?? "", y = b[sort.key] ?? "";
        return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir;
      });
    }
    return out;
  }, [rows, columns, q, sort]);

  return (
    <div className="overflow-hidden rounded-[var(--panel-radius)] border border-[var(--line)] bg-[var(--surface)]">
      <div className="flex items-center gap-3 border-b border-[var(--rule)] px-4 py-3">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search…"
          aria-label="Search brand kits"
          className="h-9 w-full max-w-xs rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3 text-[14px] outline-none transition-colors placeholder:text-[#a3a3a9] hover:border-[var(--hover-line,rgba(12,12,13,.2))] focus:border-[var(--ink)] focus:ring-1 focus:ring-[var(--ink)]"
        />
        <span className="label tabular-nums">{view.length} of {rows.length}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left">
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  style={{ width: c.width }}
                  aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
                  className={`label cursor-pointer select-none whitespace-nowrap border-b border-[var(--rule)] px-4 py-2.5 hover:!text-[var(--ink)] ${c.num ? "text-right" : ""}`}
                  onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: 1 }))}
                >
                  {c.label}
                  {sort?.key === c.key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.map((r, i) => (
              <tr key={i} className="border-t border-[var(--rule)] first:border-t-0 hover:bg-[var(--surface-2)]">
                {columns.map((c, j) => (
                  <td key={c.key} className={`max-w-xs truncate px-4 py-2.5 text-[14px] leading-[22px] ${j === 0 ? "text-[var(--ink)]" : "text-[var(--ink-2,#3a3a40)]"} ${c.num ? "text-right tabular-nums" : ""}`}>
                    {j === 0 && r._href ? (
                      <Link href={r._href} className="font-medium text-[var(--ink)] underline-offset-4 hover:underline">{r[c.key]}</Link>
                    ) : (
                      r[c.key]
                    )}
                  </td>
                ))}
              </tr>
            ))}
            {view.length === 0 && (
              <tr><td colSpan={columns.length} className="px-4 py-6 text-[14px] text-[var(--muted)]">{empty}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
