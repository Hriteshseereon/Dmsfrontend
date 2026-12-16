import React, { useEffect, useMemo, useState } from "react";
import {
  Table,
  Input,
  Button,
  Modal,
  Select,
  Tag,
  Descriptions,
  Tooltip,
  message,
} from "antd";
import {
  SearchOutlined,
  DownloadOutlined,
  EyeOutlined,
  FilePdfOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import { getInvoices, downloadInvoice } from "../api/invoice";
import { exporttoxl } from "../utils/exporttoxl";
import {
  fmtDate,
  fmtMoney,
  fmtQty,
  parseDate,
  STATUS_COLORS,
} from "../utils/format";

const th = (text) => <span className="text-amber-700 font-semibold">{text}</span>;

const StatusTag = ({ status }) => (
  <Tag color={STATUS_COLORS[status] || "default"} className="m-0!">
    {status || "-"}
  </Tag>
);

export default function Invoices() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(undefined);
  const [selected, setSelected] = useState(null);

  const fetchData = async () => {
    setLoading(true);
    try {
      setData(await getInvoices());
    } catch (err) {
      console.error("Failed to load invoices:", err);
      message.error("Could not load invoices");
      setData([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const statusOptions = useMemo(
    () =>
      [...new Set(data.map((d) => d.current_delivery_status).filter(Boolean))].map(
        (s) => ({ value: s, label: s }),
      ),
    [data],
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data
      .filter((inv) => !statusFilter || inv.current_delivery_status === statusFilter)
      .filter(
        (inv) =>
          !q ||
          [
            inv.sale_invoice_number,
            inv.vehicle_number,
            inv.lr_no,
            inv.transport_name,
            inv.place,
            inv.ewaybill_no,
            ...(inv.items || []).map((i) => i.item_name),
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(q),
      );
  }, [data, search, statusFilter]);

  const handleDownload = async (inv) => {
    try {
      const blob = await downloadInvoice(inv.sale_invoice_id);
      const url = window.URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `invoice_${inv.sale_invoice_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Invoice download failed:", err);
      message.error("Could not download the invoice");
    }
  };

  const handleExport = () => {
    if (!rows.length) {
      message.info("No invoices to export");
      return;
    }
    exporttoxl(
      rows.map((inv) => ({
        "Invoice No": inv.sale_invoice_number,
        "Invoice Date": fmtDate(inv.invoice_date),
        "Vehicle No": inv.vehicle_number || "",
        Transport: inv.transport_name || "",
        "LR No": inv.lr_no || "",
        "LR Date": fmtDate(inv.lr_date),
        "E-Way Bill No": inv.ewaybill_no || "",
        Place: inv.place || "",
        Items: (inv.items || []).map((i) => i.item_name).filter(Boolean).join(", "),
        "Total Qty": inv.total_qty,
        "Taxable Amount": inv.total_taxable_amount,
        GST: inv.total_gst,
        "Grand Total": inv.grand_total,
        Status: inv.current_delivery_status || "",
      })),
      "My_Invoices",
      "Invoices",
    );
  };

  const columns = [
    {
      title: th("Invoice No"),
      dataIndex: "sale_invoice_number",
      width: 150,
      fixed: "left",
      render: (v) => <span className="text-amber-700 font-medium">{v}</span>,
    },
    {
      title: th("Date"),
      dataIndex: "invoice_date",
      width: 110,
      sorter: (a, b) =>
        (parseDate(a.invoice_date)?.valueOf() || 0) - (parseDate(b.invoice_date)?.valueOf() || 0),
      defaultSortOrder: "descend",
      render: fmtDate,
    },
    { title: th("Vehicle No"), dataIndex: "vehicle_number", width: 130, render: (v) => v || "-" },
    { title: th("Transport"), dataIndex: "transport_name", width: 170, render: (v) => v || "-" },
    { title: th("LR No"), dataIndex: "lr_no", width: 140, render: (v) => v || "-" },
    { title: th("Place"), dataIndex: "place", width: 140, render: (v) => v || "-" },
    {
      title: th("Items"),
      dataIndex: "items",
      width: 200,
      render: (items) =>
        (items || []).map((i) => i.item_name).filter(Boolean).join(", ") || "-",
    },
    {
      title: th("Qty"),
      dataIndex: "total_qty",
      width: 90,
      align: "right",
      render: fmtQty,
    },
    {
      title: th("Grand Total"),
      dataIndex: "grand_total",
      width: 140,
      align: "right",
      render: (v) => <span className="font-semibold text-amber-800">{fmtMoney(v)}</span>,
    },
    {
      title: th("Status"),
      dataIndex: "current_delivery_status",
      width: 140,
      render: (s) => <StatusTag status={s} />,
    },
    {
      title: th("Actions"),
      key: "actions",
      width: 100,
      fixed: "right",
      render: (_, inv) => (
        <div className="flex gap-3 text-lg">
          <Tooltip title="View">
            <EyeOutlined
              className="text-amber-600! cursor-pointer"
              onClick={() => setSelected(inv)}
            />
          </Tooltip>
          <Tooltip title="Download PDF">
            <FilePdfOutlined
              className="text-amber-600! cursor-pointer"
              onClick={() => handleDownload(inv)}
            />
          </Tooltip>
        </div>
      ),
    },
  ];

  const itemColumns = [
    { title: "Item", dataIndex: "item_name" },
    { title: "Souda No", dataIndex: "souda_no", render: (v) => v || "-" },
    { title: "Qty", dataIndex: "quantity", align: "right", render: fmtQty },
    { title: "Unit", dataIndex: "uom", render: (v) => v || "-" },
    { title: "Rate", dataIndex: "rate", align: "right", render: fmtMoney },
    { title: "GST %", dataIndex: "gst_percent", align: "right", render: (v) => (v ?? "-") },
    { title: "Amount", dataIndex: "total_amount", align: "right", render: fmtMoney },
  ];

  return (
    <div>
      <div className="mb-3">
        <h1 className="text-3xl font-bold text-amber-700">My Invoices</h1>
        <p className="text-amber-600">
          Invoices raised for you, with vehicle, LR and delivery status
        </p>
      </div>

      <div className="flex flex-wrap justify-between gap-2 mb-2">
        <div className="flex flex-wrap gap-2">
          <Input
            prefix={<SearchOutlined className="text-amber-600!" />}
            placeholder="Search invoice, vehicle, LR, item..."
            className="w-72! border-amber-300!"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
          />
          <Select
            allowClear
            placeholder="All Status"
            className="w-44!"
            value={statusFilter}
            onChange={setStatusFilter}
            options={statusOptions}
          />
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              setSearch("");
              setStatusFilter(undefined);
              fetchData();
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
          rowKey="sale_invoice_id"
          loading={loading}
          size="small"
          pagination={{ pageSize: 10, showSizeChanger: false }}
          scroll={{ x: 1400 }}
        />
      </div>

      <Modal
        open={!!selected}
        onCancel={() => setSelected(null)}
        width={900}
        title={
          <span className="text-amber-700">
            Invoice {selected?.sale_invoice_number}
          </span>
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button
              icon={<FilePdfOutlined />}
              onClick={() => selected && handleDownload(selected)}
              className="border-amber-400! text-amber-700!"
            >
              Download PDF
            </Button>
            <Button onClick={() => setSelected(null)}>Close</Button>
          </div>
        }
      >
        {selected && (
          <div className="space-y-4">
            <Descriptions size="small" bordered column={3}>
              <Descriptions.Item label="Invoice Date">{fmtDate(selected.invoice_date)}</Descriptions.Item>
              <Descriptions.Item label="Status">
                <StatusTag status={selected.current_delivery_status} />
              </Descriptions.Item>
              <Descriptions.Item label="Delivery Date">{fmtDate(selected.current_delivery_date)}</Descriptions.Item>
              <Descriptions.Item label="Vehicle No">{selected.vehicle_number || "-"}</Descriptions.Item>
              <Descriptions.Item label="Transport">{selected.transport_name || "-"}</Descriptions.Item>
              <Descriptions.Item label="Place">{selected.place || "-"}</Descriptions.Item>
              <Descriptions.Item label="LR No">{selected.lr_no || "-"}</Descriptions.Item>
              <Descriptions.Item label="LR Date">{fmtDate(selected.lr_date)}</Descriptions.Item>
              <Descriptions.Item label="E-Way Bill No">{selected.ewaybill_no || "-"}</Descriptions.Item>
              <Descriptions.Item label="Payment Due">{fmtDate(selected.payment_due_date)}</Descriptions.Item>
              <Descriptions.Item label="Total Qty">{fmtQty(selected.total_qty)}</Descriptions.Item>
              <Descriptions.Item label="Net Weight (Ton)">{fmtQty(selected.total_net_weight_ton)}</Descriptions.Item>
            </Descriptions>

            <Table
              size="small"
              rowKey="id"
              columns={itemColumns}
              dataSource={selected.items || []}
              pagination={false}
              scroll={{ x: 650 }}
            />

            <div className="flex justify-end">
              <table className="text-sm text-amber-800">
                <tbody>
                  <tr>
                    <td className="pr-6 py-0.5">Taxable Amount</td>
                    <td className="text-right">{fmtMoney(selected.total_taxable_amount)}</td>
                  </tr>
                  <tr>
                    <td className="pr-6 py-0.5">GST</td>
                    <td className="text-right">{fmtMoney(selected.total_gst)}</td>
                  </tr>
                  <tr>
                    <td className="pr-6 py-0.5">Round Off</td>
                    <td className="text-right">{fmtMoney(selected.round_off_amount)}</td>
                  </tr>
                  <tr className="font-bold text-base">
                    <td className="pr-6 pt-1">Grand Total</td>
                    <td className="text-right pt-1">{fmtMoney(selected.grand_total)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
