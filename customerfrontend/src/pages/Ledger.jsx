import React, { useEffect, useMemo, useState } from "react";
import { Table, Input, Button, Card, Tag, message } from "antd";
import { SearchOutlined, ReloadOutlined, DownloadOutlined } from "@ant-design/icons";
import { getInvoices } from "../api/invoice";
import { getCustomerLedger, getCustomerCreditSummary } from "../api/wallet";
import { exporttoxl } from "../utils/exporttoxl";
import { fmtDate, fmtMoney, parseDate, toNumber } from "../utils/format";

// Same rule as the admin Accounts > Customer Ledger:
// PAYMENT / CREDIT wallet entries are receipts; the other wallet entries are
// shown as memo rows that do not move the running balance.
const RECEIPT_TYPES = new Set(["PAYMENT", "CREDIT"]);

const th = (text) => <span className="text-amber-700 font-semibold">{text}</span>;
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

const buildEntries = (invoices, wallet) => {
  const entries = [];

  invoices.forEach((inv) => {
    entries.push({
      key: `inv-${inv.sale_invoice_id}`,
      date: inv.invoice_date,
      particulars: "Sales Invoice",
      vchType: "Sales",
      vchNo: inv.sale_invoice_number,
      debit: round2(toNumber(inv.grand_total)),
      credit: 0,
    });
    if (toNumber(inv.debit_adjusted_amount) > 0) {
      entries.push({
        key: `adj-${inv.sale_invoice_id}`,
        date: inv.invoice_date,
        particulars: "Wallet adjustment against invoice",
        vchType: "Adjustment",
        vchNo: inv.sale_invoice_number,
        debit: 0,
        credit: round2(toNumber(inv.debit_adjusted_amount)),
      });
    }
  });

  wallet.forEach((row, idx) => {
    const type = String(row.type || row.source_type || "").toUpperCase();
    const amount = round2(toNumber(row.amount));
    if (!amount) return;
    const isReceipt = RECEIPT_TYPES.has(type);
    entries.push({
      key: `wl-${row.id ?? idx}`,
      date: row.created_at,
      particulars: row.remarks || type || "Wallet entry",
      vchType: isReceipt ? "Receipt" : "Debit Note",
      vchNo: row.dispute_number || "-",
      debit: 0,
      credit: isReceipt ? amount : 0,
      memo: !isReceipt,
      memoAmount: isReceipt ? 0 : amount,
    });
  });

  entries.sort(
    (a, b) => (parseDate(a.date)?.valueOf() || 0) - (parseDate(b.date)?.valueOf() || 0),
  );

  let running = 0;
  const withBalance = entries.map((e) => {
    running = round2(running + e.debit - e.credit);
    return { ...e, balance: running };
  });
  return withBalance;
};

const drcr = (n) =>
  n === 0 ? fmtMoney(0) : `${fmtMoney(Math.abs(n))} ${n > 0 ? "Dr" : "Cr"}`;

export default function Ledger() {
  const [invoices, setInvoices] = useState([]);
  const [wallet, setWallet] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");

  const load = async () => {
    setLoading(true);
    const [inv, led, sum] = await Promise.allSettled([
      getInvoices(),
      getCustomerLedger(),
      getCustomerCreditSummary(),
    ]);
    setInvoices(inv.status === "fulfilled" ? inv.value : []);
    setWallet(led.status === "fulfilled" ? led.value : []);
    setSummary(sum.status === "fulfilled" ? sum.value : null);
    if (inv.status === "rejected") message.error("Could not load invoices for the ledger");
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const entries = useMemo(() => buildEntries(invoices, wallet), [invoices, wallet]);
  const totalDebit = round2(entries.reduce((s, e) => s + e.debit, 0));
  const totalCredit = round2(entries.reduce((s, e) => s + e.credit, 0));
  const closing = round2(totalDebit - totalCredit);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) =>
      [e.particulars, e.vchType, e.vchNo].join(" ").toLowerCase().includes(q),
    );
  }, [entries, search]);

  const handleExport = () => {
    if (!rows.length) {
      message.info("Nothing to export");
      return;
    }
    exporttoxl(
      rows.map((e) => ({
        Date: fmtDate(e.date),
        Particulars: e.particulars,
        "Voucher Type": e.vchType,
        "Voucher No": e.vchNo,
        Debit: e.debit || "",
        Credit: e.credit || "",
        Balance: e.memo ? "" : drcr(e.balance),
      })),
      "My_Ledger",
      "Ledger",
    );
  };

  const columns = [
    { title: th("Date"), dataIndex: "date", width: 110, render: fmtDate },
    {
      title: th("Particulars"),
      dataIndex: "particulars",
      render: (v, e) => (
        <span>
          {v} {e.memo && <Tag className="ml-1!">memo {fmtMoney(e.memoAmount)}</Tag>}
        </span>
      ),
    },
    { title: th("Voucher Type"), dataIndex: "vchType", width: 130 },
    { title: th("Voucher No"), dataIndex: "vchNo", width: 160 },
    {
      title: th("Debit"),
      dataIndex: "debit",
      width: 130,
      align: "right",
      render: (v) => (v ? fmtMoney(v) : ""),
    },
    {
      title: th("Credit"),
      dataIndex: "credit",
      width: 130,
      align: "right",
      render: (v) => (v ? fmtMoney(v) : ""),
    },
    {
      title: th("Balance"),
      dataIndex: "balance",
      width: 150,
      align: "right",
      render: (v, e) => (e.memo ? "" : drcr(v)),
    },
  ];

  const stat = (label, value, sub) => (
    <Card className="rounded-xl! border-amber-300! bg-amber-50!" size="small">
      <div className="text-xs text-amber-600">{label}</div>
      <div className="text-xl font-bold text-amber-800">{value}</div>
      {sub && <div className="text-xs text-amber-600">{sub}</div>}
    </Card>
  );

  return (
    <div>
      <div className="mb-3">
        <h1 className="text-3xl font-bold text-amber-700">Ledger</h1>
        <p className="text-amber-600">Your account statement: invoices, receipts and balance</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
        {stat("Total Invoiced (Dr)", fmtMoney(totalDebit))}
        {stat("Total Received / Adjusted (Cr)", fmtMoney(totalCredit))}
        {stat(
          "Closing Balance",
          drcr(closing),
          closing > 0 ? "Amount payable by you" : closing < 0 ? "Advance with us" : "Settled",
        )}
        {stat(
          "Wallet Credit Balance",
          summary ? fmtMoney(summary.credit_balance) : "-",
          summary ? `Debit balance ${fmtMoney(summary.debit_balance)}` : undefined,
        )}
      </div>

      <div className="flex flex-wrap justify-between gap-2 mb-2">
        <div className="flex gap-2">
          <Input
            prefix={<SearchOutlined className="text-amber-600!" />}
            placeholder="Search particulars, voucher no..."
            className="w-72! border-amber-300!"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
          />
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              setSearch("");
              load();
            }}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Reset
          </Button>
        </div>
        <Button
          icon={<DownloadOutlined />}
          onClick={handleExport}
          className="border-amber-400! text-amber-700! hover:bg-amber-100!"
        >
          Export
        </Button>
      </div>

      <div className="border border-amber-300 rounded-lg p-4">
        <Table
          dataSource={rows}
          columns={columns}
          rowKey="key"
          loading={loading}
          size="small"
          pagination={{ pageSize: 10, showSizeChanger: false }}
          scroll={{ x: 900 }}
        />
      </div>
    </div>
  );
}
