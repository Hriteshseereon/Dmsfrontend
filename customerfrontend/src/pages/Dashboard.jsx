import React, { useEffect, useState } from "react";
import { Card, Table, Tag } from "antd";
import {
  FileTextOutlined,
  FileDoneOutlined,
  CarOutlined,
  CheckCircleOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import {
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from "recharts";
import { useNavigate } from "react-router-dom";
import { getDashboardData } from "../api/dashboard";
import { fmtDate, fmtMoney, fmtQty, toNumber, STATUS_COLORS } from "../utils/format";

const COLORS = ["#f59e0b", "#fbbf24", "#fcd34d", "#fde68a", "#78350f", "#b45309"];

const EMPTY = {
  summary: {},
  invoice_line_chart: [],
  invoice_pie_chart: [],
  recent_invoices: [],
};

export default function Dashboard() {
  const navigate = useNavigate();
  const [data, setData] = useState(EMPTY);

  useEffect(() => {
    (async () => {
      try {
        const res = await getDashboardData();
        setData({
          summary: res?.summary ?? {},
          invoice_line_chart: res?.invoice_line_chart ?? [],
          invoice_pie_chart: res?.invoice_pie_chart ?? [],
          recent_invoices: res?.recent_invoices ?? [],
        });
      } catch (error) {
        console.error("Failed to fetch dashboard data:", error);
      }
    })();
  }, []);

  const s = data.summary;

  const cards = [
    {
      title: "Sale Contracts",
      value: s.total_contracts ?? 0,
      sub: `${s.approved_contracts ?? 0} approved · ${s.pending_contracts ?? 0} pending`,
      icon: <FileTextOutlined />,
      route: "/contract",
    },
    {
      title: "Invoices",
      value: s.total_invoices ?? 0,
      sub: `Qty ${fmtQty(s.total_invoiced_qty)}`,
      icon: <FileDoneOutlined />,
      route: "/invoices",
    },
    {
      title: "On the Way",
      value: s.in_transit_invoices ?? 0,
      sub: "Dispatched / in transit",
      icon: <CarOutlined />,
      route: "/invoices",
    },
    {
      title: "Delivered",
      value: s.delivered_invoices ?? 0,
      sub: "Invoices delivered",
      icon: <CheckCircleOutlined />,
      route: "/invoices",
    },
    {
      title: "Total Invoiced",
      value: fmtMoney(s.total_invoiced_amount),
      sub: "View ledger",
      icon: <WalletOutlined />,
      route: "/ledger",
    },
  ];

  const pieData = data.invoice_pie_chart
    .map((p) => ({ name: p.product_name, value: toNumber(p.qty) }))
    .filter((p) => p.value > 0);
  const barData = data.invoice_line_chart.map((m) => ({
    month: m.month,
    amount: toNumber(m.amount),
    count: m.count,
  }));

  const columns = [
    { title: "Invoice No", dataIndex: "sale_invoice_number" },
    { title: "Date", dataIndex: "invoice_date", render: fmtDate },
    { title: "Vehicle", dataIndex: "vehicle_number", render: (v) => v || "-" },
    { title: "LR No", dataIndex: "lr_no", render: (v) => v || "-" },
    {
      title: "Amount",
      dataIndex: "grand_total",
      align: "right",
      render: fmtMoney,
    },
    {
      title: "Status",
      dataIndex: "current_delivery_status",
      render: (st) => <Tag color={STATUS_COLORS[st] || "default"}>{st || "-"}</Tag>,
    },
  ];

  return (
    <div className="p-0 space-y-4 text-amber-800">
      <div>
        <h2 className="text-xl font-bold text-amber-700">Overview</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
          {cards.map((c) => (
            <Card
              key={c.title}
              className="shadow-sm! rounded-xl! cursor-pointer! hover:shadow-md! bg-amber-50! border! border-amber-400!"
              onClick={() => navigate(c.route)}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-amber-800">{c.title}</h3>
                  <div className="text-2xl font-bold text-amber-700 mt-1">{c.value}</div>
                  <p className="text-amber-600 text-xs mt-1">{c.sub}</p>
                </div>
                {React.cloneElement(c.icon, { className: "text-2xl! text-amber-600!" })}
              </div>
            </Card>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="rounded-xl!">
          <h3 className="font-semibold mb-2 text-amber-700">Invoice Amount by Month</h3>
          <p className="text-sm text-amber-600 mb-4">Total invoiced value per month</p>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={barData} barCategoryGap="20%">
              <XAxis dataKey="month" stroke="#b45309" />
              <YAxis stroke="#b45309" />
              <Tooltip formatter={(v) => fmtMoney(v)} />
              <Bar dataKey="amount" name="Amount" fill="#f59e0b" barSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </Card>

        <Card className="rounded-xl!">
          <h3 className="font-semibold mb-2 text-amber-700">Items Received</h3>
          <p className="text-sm text-amber-600 mb-4">Invoiced quantity by item</p>
          <ResponsiveContainer width="100%" height={280}>
            <PieChart>
              <Pie
                data={pieData}
                dataKey="value"
                cx="50%"
                cy="50%"
                outerRadius={100}
                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
              >
                {pieData.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </Card>
      </div>

      <Card className="rounded-xl!">
        <div className="flex justify-between items-center mb-2">
          <h3 className="font-semibold text-amber-700">Recent Invoices</h3>
          <a className="text-amber-600!" onClick={() => navigate("/invoices")}>
            View all
          </a>
        </div>
        <Table
          size="small"
          rowKey="sale_invoice_id"
          columns={columns}
          dataSource={data.recent_invoices}
          pagination={false}
          locale={{ emptyText: "No invoices yet" }}
        />
      </Card>
    </div>
  );
}
