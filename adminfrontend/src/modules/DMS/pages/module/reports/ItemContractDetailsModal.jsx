import React, { useEffect, useMemo, useState } from "react";
import { Modal, Spin, Segmented, Tag } from "antd";
import dayjs from "dayjs";
import { getItemContractDetails } from "../../../../../api/reports";

/**
 * Zoom of one item (opened with a double click on an item of the Average Pending Contract report and of the
 * Summary Stock Statement): the Purchase Contracts and the Sale Contracts that carry the item - contract qty, qty
 * already invoiced and the PENDING qty of each (the number the report adds up).
 *
 *   item     { product_id, item_name, unit }
 *   filters  extra query params of the report the item was opened from (as_on_date, from_date, company_group,
 *            vendor_id, depot ...), so the zoom adds up to the number that was clicked
 */
const fmtDate = (value) => (value ? dayjs(value).format("DD-MM-YYYY") : "-");
const toNum = (value) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
};
const show = (value) => (toNum(value) === 0 ? "-" : value);
const fix3 = (n) => n.toFixed(3);

const sumRows = (rows) => {
  let qty = 0;
  let used = 0;
  let pending = 0;
  let wt = 0;
  let amount = 0;
  rows.forEach((r) => {
    qty += toNum(r.contract_qty);
    used += toNum(r.used_qty);
    pending += toNum(r.pending_qty);
    wt += toNum(r.pending_wt_ton);
    amount += toNum(r.pending_qty) * toNum(r.rate);
  });
  return {
    qty: fix3(qty),
    used: fix3(used),
    pending: fix3(pending),
    wt: fix3(wt),
    rate: pending > 0 ? (amount / pending).toFixed(2) : "0.00",
  };
};

// The quantity cells of the purchase side and of the sale side have a blue background
const BLUE_HEAD = "bg-blue-600 text-white";
const BLUE_CELL = "bg-blue-50 text-blue-900";

function SummaryCard({ label, qty, wt, unit, blue }) {
  return (
    <div
      className={`rounded-lg border p-3 text-center ${
        blue ? "bg-blue-100 border-blue-300 text-blue-900" : "bg-amber-50 border-amber-300 text-amber-950"
      }`}
    >
      <div className="text-[11px] font-bold uppercase tracking-wide">{label}</div>
      <div className="text-2xl font-extrabold font-mono leading-tight">
        {qty} <span className="text-xs font-semibold">{unit}</span>
      </div>
      <div className="text-xs font-semibold">Wt: {wt} Ton</div>
    </div>
  );
}

function ContractTable({ title, partyLabel, rows }) {
  const totals = useMemo(() => sumRows(rows), [rows]);
  const th = "border border-amber-300 p-1.5 whitespace-nowrap";
  return (
    <div className="border border-amber-300 rounded-lg overflow-hidden bg-white">
      <div className="bg-amber-200 text-amber-950 font-extrabold uppercase text-xs tracking-wider px-3 py-1.5 text-center">
        {title}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs min-w-[820px]">
          <thead>
            <tr className="bg-amber-100 text-amber-900 font-bold">
              <th className={`${th} text-left`}>CONTRACT NO.</th>
              <th className={`${th} text-center`}>DATE</th>
              <th className={`${th} text-left`}>{partyLabel}</th>
              <th className={`${th} text-left`}>PLANT</th>
              <th className={`${th} text-center`}>STATUS</th>
              <th className={`${th} text-right`}>CONTRACT QTY</th>
              <th className={`${th} text-right`}>INVOICED QTY</th>
              <th className={`${th} text-right ${BLUE_HEAD}`}>PENDING QTY</th>
              <th className={`${th} text-right`}>RATE</th>
              <th className={`${th} text-right`}>PENDING Wt (Ton)</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="text-center py-4 text-amber-800 font-medium">
                  No contract.
                </td>
              </tr>
            ) : (
              rows.map((r, i) => (
                <tr key={`${r.contract_id}-${i}`} className="hover:bg-amber-50/70">
                  <td className="border border-amber-200 p-1.5 font-semibold text-gray-800 whitespace-nowrap">
                    {r.contract_no || "-"}
                  </td>
                  <td className="border border-amber-200 p-1.5 text-center whitespace-nowrap">
                    {fmtDate(r.contract_date)}
                  </td>
                  <td className="border border-amber-200 p-1.5 text-gray-800">{r.party || "-"}</td>
                  <td className="border border-amber-200 p-1.5 text-gray-700">{r.plant || "-"}</td>
                  <td className="border border-amber-200 p-1.5 text-center">{r.status || "-"}</td>
                  <td className="border border-amber-200 p-1.5 text-right font-mono">{show(r.contract_qty)}</td>
                  <td className="border border-amber-200 p-1.5 text-right font-mono">{show(r.used_qty)}</td>
                  <td className={`border border-amber-200 p-1.5 text-right font-mono font-bold ${BLUE_CELL}`}>
                    {show(r.pending_qty)}
                  </td>
                  <td className="border border-amber-200 p-1.5 text-right font-mono">{show(r.rate)}</td>
                  <td className="border border-amber-200 p-1.5 text-right font-mono">{show(r.pending_wt_ton)}</td>
                </tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="bg-[#fde2cb] font-bold text-amber-950">
                <td colSpan={5} className="border border-amber-300 p-1.5 text-center uppercase">
                  TOTAL ({rows.length})
                </td>
                <td className="border border-amber-300 p-1.5 text-right font-mono">{totals.qty}</td>
                <td className="border border-amber-300 p-1.5 text-right font-mono">{totals.used}</td>
                <td className={`border border-amber-300 p-1.5 text-right font-mono font-extrabold ${BLUE_CELL}`}>
                  {totals.pending}
                </td>
                <td className="border border-amber-300 p-1.5 text-right font-mono">{totals.rate}</td>
                <td className="border border-amber-300 p-1.5 text-right font-mono">{totals.wt}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

export default function ItemContractDetailsModal({ open, onClose, item, filters }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState("pending"); // "pending" | "all"

  const filtersKey = JSON.stringify(filters || {});

  useEffect(() => {
    if (!open || !item?.product_id) return undefined;
    let cancelled = false;
    setData(null);
    setError("");
    setView("pending");
    setLoading(true);
    getItemContractDetails({
      ...(filters || {}),
      product_id: item.product_id,
      unit: item.unit || undefined,
    })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Item contract details failed:", err);
        setError(
          err?.response?.data?.detail ||
            err?.response?.data?.product_id ||
            "Could not load the contracts of this item. Please try again.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.product_id, item?.unit, filtersKey]);

  const rowsOf = (side) => {
    const all = data?.[side]?.contracts || [];
    return view === "all" ? all : all.filter((r) => toNum(r.pending_qty) > 0);
  };
  const purchaseRows = rowsOf("purchase");
  const saleRows = rowsOf("sale");
  const pTotals = useMemo(() => sumRows(purchaseRows), [purchaseRows]);
  const sTotals = useMemo(() => sumRows(saleRows), [saleRows]);
  const balanceQty = fix3(toNum(pTotals.pending) - toNum(sTotals.pending));
  const balanceWt = fix3(toNum(pTotals.wt) - toNum(sTotals.wt));
  const unit = item?.unit || "";

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={1100}
      destroyOnHidden
      title={
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-amber-800 font-bold">{item?.item_name}</span>
          {unit && <Tag color="gold">{unit}</Tag>}
          {data && (
            <Tag color={data.is_active ? "success" : "default"}>{data.item_status}</Tag>
          )}
          {data?.as_on_date && (
            <span className="text-xs font-medium text-gray-500">
              as on {fmtDate(data.as_on_date)}
            </span>
          )}
        </div>
      }
      styles={{ body: { maxHeight: "75vh", overflowY: "auto" } }}
    >
      <Spin spinning={loading}>
        {error ? (
          <div className="text-center text-red-600 py-6">{String(error)}</div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <SummaryCard
                blue
                label="Purchase Souda - Pending Qty"
                qty={pTotals.pending}
                wt={pTotals.wt}
                unit={unit}
              />
              <SummaryCard
                blue
                label="Sale Souda - Pending Qty"
                qty={sTotals.pending}
                wt={sTotals.wt}
                unit={unit}
              />
              <SummaryCard label="Balance (Purchase - Sale)" qty={balanceQty} wt={balanceWt} unit={unit} />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-500">
                Contracts that carry this item. Pending qty = contract qty - qty already invoiced.
              </span>
              <Segmented
                size="small"
                value={view}
                onChange={setView}
                options={[
                  { label: "Pending only", value: "pending" },
                  { label: "All contracts", value: "all" },
                ]}
              />
            </div>

            <ContractTable title="Purchase Souda (Purchase Contracts)" partyLabel="SUPPLIER" rows={purchaseRows} />
            <ContractTable title="Sale Souda (Sale Contracts)" partyLabel="CUSTOMER" rows={saleRows} />
          </div>
        )}
      </Spin>
    </Modal>
  );
}
