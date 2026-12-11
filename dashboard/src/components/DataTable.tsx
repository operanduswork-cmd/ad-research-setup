"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

export type Column = { key: string; label: string; width?: string };
export type Row = Record<string, string | number | null> & { _href?: string };

/** Airtable-style grid: search across all columns, click a header to sort, click a row to open it. */
export function DataTable({ columns, rows, empty }: { columns: Column[]; rows: Row[]; empty: string }) {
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
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-200 p-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search…"
          className="w-full max-w-xs rounded-md border border-slate-200 px-2 py-1 text-sm outline-none focus:border-slate-400"
        />
        <span className="ml-3 text-xs text-slate-500">{view.length} of {rows.length}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  style={{ width: c.width }}
                  className="cursor-pointer select-none whitespace-nowrap border-r border-slate-100 px-3 py-2 font-medium hover:text-slate-900"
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
              <tr key={i} className="border-t border-slate-100 hover:bg-slate-50">
                {columns.map((c, j) => (
                  <td key={c.key} className="max-w-xs truncate border-r border-slate-100 px-3 py-2">
                    {j === 0 && r._href ? (
                      <Link href={r._href} className="font-medium text-slate-900 underline-offset-2 hover:underline">{r[c.key]}</Link>
                    ) : (
                      r[c.key]
                    )}
                  </td>
                ))}
              </tr>
            ))}
            {view.length === 0 && (
              <tr><td colSpan={columns.length} className="px-3 py-6 text-center text-slate-500">{empty}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
