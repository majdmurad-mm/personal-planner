// ARCHIVED (Money redesign, December 2026). Not imported, not deployed, kept for reference.
// The monthly snapshot import (the exported finance file, first from Finanzguru) was retired: balances and transactions
// now come only from Claude reading the banks in the browser (push_finance) and from update_balance. Snapshots already
// stored in finance_snapshots stay and are still read (get_finance_snapshot, the Money history bars, Spending "from
// the monthly snapshot"). To bring the import back, move this block into supabase/functions/planner-mcp/index.ts.
// It used: db, OWNER, ok, fail, FIN_HINT, finImport, finImportDone, refreshGoalScores, z, tool from index.ts.

function financeProblems(snap: any): string[] {
  const e: string[] = [];
  if (!snap || typeof snap !== "object" || Array.isArray(snap)) return ["snapshot must be an object"];
  if (!FIN_VERSIONS.includes(String(snap.schema_version))) e.push("unknown schema_version " + JSON.stringify(snap.schema_version) + "; supported: " + FIN_VERSIONS[0]);
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(snap.as_of || ""))) e.push("as_of must be a date like 2026-11-10");
  for (const k of FIN_LISTS) if (snap[k] != null && !Array.isArray(snap[k])) e.push(k + " must be a list");
  if (snap.kpis != null && typeof snap.kpis !== "object") e.push("kpis must be an object");
  (Array.isArray(snap.accounts) ? snap.accounts : []).forEach((x: any, i: number) => {
    if (!["checking", "savings", "credit_card", "investment", "loan", "equity_share"].includes(x?.type)) e.push("accounts[" + i + "].type is not a known account type");
  });
  (Array.isArray(snap.actions) ? snap.actions : []).forEach((x: any, i: number) => {
    if (!["open", "waiting", "done"].includes(x?.status)) e.push("actions[" + i + "].status must be open, waiting or done");
  });
  return e;
}

tool("import_finance_snapshot", {
  description:
    "Store a finance snapshot for the Finance page. The snapshot is one object: schema_version ('1'), as_of (YYYY-MM-DD), currency, period, sources, accounts[], monthly[], balances_eom[], categories[], food[], subscriptions[], loans[], investments[], property[], income_sources[], kpis, actions[], and optionally monthly_categories[] ({month: 'YYYY-MM', category, amount}) and monthly_income[] ({month, source, amount}) so the Finance page's money river can show every stream for each month. Use null for a number that is unknown, never 0. Importing the same as_of again replaces that snapshot; other dates are kept as history.",
  inputSchema: z.object({
    snapshot: z.record(z.any()).describe("the whole snapshot object"),
  }),
  handler: async (args: { snapshot: any }) => {
    const snap = args.snapshot;
    const problems = financeProblems(snap);
    if (problems.length) return fail("snapshot rejected: " + problems.slice(0, 8).join("; "));
    const as_of = String(snap.as_of).slice(0, 10);
    const found = await db.from("finance_snapshots").select("id").eq("user_id", OWNER).eq("as_of", as_of).limit(1);
    if (found.error) return fail(found.error.message + FIN_HINT);
    const row = { schema_version: String(snap.schema_version), snapshot: snap, source: "mcp", imported_at: new Date().toISOString() };
    const existing = found.data && found.data[0];
    const w = existing
      ? await db.from("finance_snapshots").update(row).eq("id", existing.id).eq("user_id", OWNER)
      : await db.from("finance_snapshots").insert({ user_id: OWNER, as_of, ...row });
    if (w.error) return fail(w.error.message + FIN_HINT);
    // log it as an import (once per snapshot; a replaced snapshot keeps its one row)
    const sid = await db.from("finance_snapshots").select("id").eq("user_id", OWNER).eq("as_of", as_of).limit(1);
    if (!sid.error && sid.data && sid.data[0]) {
      const logged = await db.from("fin_imports").select("id").eq("user_id", OWNER).eq("snapshot_id", sid.data[0].id).limit(1);
      const meta = { as_of, period_from: snap.period && snap.period.from ? String(snap.period.from).slice(0, 10) : null, period_to: snap.period && snap.period.to ? String(snap.period.to).slice(0, 10) : null, note: "Monthly snapshot (history up to this date)" };
      if (!logged.error && !(logged.data && logged.data[0])) await finImport({ source: "snapshot", kind: "snapshot", snapshot_id: sid.data[0].id, ...meta });
      else if (!logged.error) await finImportDone(logged.data[0].id, meta);
    }
    const count = await db.from("finance_snapshots").select("id", { count: "exact", head: true }).eq("user_id", OWNER);
    await refreshGoalScores().catch(() => null);
    return ok({ ok: true, as_of, result: existing ? "replaced" : "created", snapshotsStored: count.count ?? null });
  },
});

