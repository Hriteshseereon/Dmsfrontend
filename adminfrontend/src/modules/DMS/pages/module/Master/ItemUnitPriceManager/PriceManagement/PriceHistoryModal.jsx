import React, { useEffect, useState } from "react";
import { Modal, Table, Tag, Spin, Empty, Alert } from "antd";
import { ArrowRightOutlined } from "@ant-design/icons";
import { getProductPriceAuditLog } from "@/api/product";

const ACTION_COLORS = { CREATED: "green", UPDATED: "blue", DELETED: "red" };
const SOURCE_LABELS = {
  PRODUCT_PRICE: "Product Price",
  PRICE_UPDATE_MASTER: "Price Update",
};

export const fmtPrice = (v) =>
  v === null || v === undefined || v === ""
    ? "-"
    : `₹${Number(v).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;

const fmtGst = (v) =>
  v === null || v === undefined || v === "" ? "-" : `${Number(v)}%`;

// old -> new ; highlights only when the value really changed
function Change({ oldVal, newVal, format }) {
  const changed = String(oldVal ?? "") !== String(newVal ?? "");
  if (!changed) return <span>{format(newVal ?? oldVal)}</span>;
  return (
    <span className="whitespace-nowrap">
      <span className="text-gray-500">{format(oldVal)}</span>
      <ArrowRightOutlined className="mx-1 text-amber-600 text-xs" />
      <span className="font-semibold text-amber-900">{format(newVal)}</span>
    </span>
  );
}

/**
 * Price change history of one item.
 * Data: GET /product/products/<id>/price-audit-log/ (newest first)
 */
export default function PriceHistoryModal({ open, product, onClose }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open || !product?.id) return;
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError(false);
        const data = await getProductPriceAuditLog(product.id);
        if (!cancelled) setLogs(data);
      } catch {
        if (!cancelled) {
          setLogs([]);
          setError(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, product?.id]);

  const latest = logs[0];

  const columns = [
    {
      title: "Date & Time",
      dataIndex: "changed_at",
      width: 160,
      render: (v) => <span className="whitespace-nowrap">{v || "-"}</span>,
    },
    {
      title: "Source",
      dataIndex: "source",
      width: 120,
      render: (v) => SOURCE_LABELS[v] || v || "-",
    },
    {
      title: "Action",
      dataIndex: "action",
      width: 95,
      render: (v) => <Tag color={ACTION_COLORS[v] || "default"}>{v}</Tag>,
    },
    {
      title: "Packaging / Unit",
      render: (_, r) =>
        [r.packaging_name, r.unit_name].filter(Boolean).join(" / ") || "-",
    },
    {
      title: "Entered Price",
      render: (_, r) => (
        <Change
          oldVal={r.old_entered_price}
          newVal={r.new_entered_price}
          format={fmtPrice}
        />
      ),
    },
    {
      title: "Final Price",
      render: (_, r) => (
        <Change
          oldVal={r.old_final_price}
          newVal={r.new_final_price}
          format={fmtPrice}
        />
      ),
    },
    {
      title: "GST %",
      render: (_, r) => (
        <Change
          oldVal={r.old_gst_percentage}
          newVal={r.new_gst_percentage}
          format={fmtGst}
        />
      ),
    },
    {
      title: "Changed By",
      dataIndex: "changed_by_name",
      render: (v) => v || "-",
    },
  ];

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={1050}
      title={
        <span className="text-amber-800">
          Price History{product?.name ? ` - ${product.name}` : ""}
        </span>
      }
      destroyOnHidden
    >
      {error && (
        <Alert
          type="error"
          showIcon
          className="mb-3"
          message="Could not load the price history."
        />
      )}

      {latest && (
        <div className="mb-3 grid grid-cols-3 gap-3">
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
            <div className="text-xs text-amber-700">Last Changed Price</div>
            <div className="text-lg font-bold text-amber-900">
              {latest.action === "DELETED"
                ? "-"
                : fmtPrice(latest.new_final_price)}
            </div>
          </div>
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
            <div className="text-xs text-amber-700">Last Updated</div>
            <div className="text-lg font-bold text-amber-900">
              {latest.changed_at || "-"}
            </div>
          </div>
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
            <div className="text-xs text-amber-700">Last Updated By</div>
            <div className="text-lg font-bold text-amber-900">
              {latest.changed_by_name || "-"}
            </div>
          </div>
        </div>
      )}

      <Spin spinning={loading}>
        <Table
          size="small"
          bordered
          rowKey="id"
          columns={columns}
          dataSource={logs}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 900 }}
          locale={{
            emptyText: loading ? (
              " "
            ) : (
              <Empty description="No price changes recorded yet" />
            ),
          }}
        />
      </Spin>
    </Modal>
  );
}
