import React, { useEffect, useMemo, useState } from "react";
import { Table, Input, Select, InputNumber, Button, Tooltip, message } from "antd";
import {
  SearchOutlined,
  InfoCircleOutlined,
  HistoryOutlined,
} from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useProductPrice } from "@/queries/useProductPrice";
import { getPriceAuditLogs } from "@/api/product";
import PriceHistoryModal, { fmtPrice } from "./PriceHistoryModal";

const PRICE_AUDIT_QUERY_KEY = "price-audit-logs";

const toNumber = (v) =>
  v === null || v === undefined || v === "" ? null : Number(v);

/* ================= PREVIOUS / CURRENT PRICE ================= */
/**
 * Price history of one item (newest first) -> Previous Price, Current Price and the difference.
 *  - Current  = the latest price change (its price + date/time)
 *  - Previous = the price before it, with the date/time it was set. When the price was changed several
 *    times in one day, the previous one is the change just before the latest (not the first of the day).
 *  - Diff     = Previous Price - Current Price
 */
const buildPriceSummary = (logs) => {
  const list = (logs || []).filter((l) => l.action !== "DELETED");
  const latest = list[0];
  if (!latest) return { current: null, previous: null, diff: null };

  const current = { price: toNumber(latest.new_final_price), at: latest.changed_at };
  const prevPrice = toNumber(latest.old_final_price);
  const previous =
    prevPrice === null
      ? null
      : { price: prevPrice, at: list[1]?.changed_at || null };
  const diff =
    previous && current.price !== null ? previous.price - current.price : null;
  return { current, previous, diff };
};

function PriceWithDate({ price, at }) {
  if (price === null || price === undefined) {
    return <span className="text-gray-400">-</span>;
  }
  return (
    <div className="leading-tight">
      <div className="font-semibold">{fmtPrice(price)}</div>
      <div className="text-xs text-gray-500">{at || "-"}</div>
    </div>
  );
}

// Current price comes from the product's saved price (same cached query the Update box uses)
function CurrentPriceCell({ item, current }) {
  const { priceData } = useProductPrice(item.id);
  const saved = toNumber(priceData?.rate);
  return <PriceWithDate price={saved ?? current?.price ?? null} at={current?.at} />;
}

function DiffCell({ diff }) {
  if (diff === null || diff === undefined) {
    return <span className="text-gray-400">-</span>;
  }
  const n = Number(diff);
  // Previous - Current: positive = the price came down, negative = it went up
  const color = n > 0 ? "text-green-600" : n < 0 ? "text-red-600" : "text-gray-500";
  const sign = n > 0 ? "+" : n < 0 ? "-" : "";
  return (
    <span className={`font-semibold ${color}`}>
      {sign}
      {fmtPrice(Math.abs(n))}
    </span>
  );
}

/* ================= PRICE EDITOR (one per row) ================= */
/**
 * Price input + Update button for a single product row.
 * Uses the same per-product price API / hook as before — only the layout changed.
 * React-query caches each product's price, so rows don't refetch needlessly.
 */
function PriceRowEditor({ item, onHistory, onUpdated }) {
  const { priceData, isLoading, updatePrice, isUpdating } = useProductPrice(
    item.id,
  );

  const [price, setPrice] = useState(null);

  /* ================= SYNC PRICE ================= */
  useEffect(() => {
    if (!priceData) return;
    setPrice(toNumber(priceData.rate));
  }, [priceData]);

  const savedPrice = toNumber(priceData?.rate);
  const isDirty = price !== savedPrice;
  const unitPrices = priceData?.uom_prices || [];

  /* ================= UPDATE PRICE ================= */
  const handlePriceSubmit = () => {
    if (!price) {
      message.error("Please enter price");
      return;
    }

    updatePrice(
      {
        product: item.id,
        rate: price,
      },
      {
        onSuccess: () => {
          message.success(`Price updated for ${item.name} ✅`);
          onUpdated?.(); // refresh "last updated" info
        },
        onError: () => {
          message.error(`Failed to update price for ${item.name}`);
        },
      },
    );
  };

  return (
    <div className="flex items-center gap-2">
      <InputNumber
        prefix="₹"
        style={{ width: 150 }}
        placeholder="Base Unit Price"
        value={price}
        min={0}
        disabled={isLoading}
        onChange={setPrice}
        onPressEnter={() => isDirty && handlePriceSubmit()}
      />

      <Button
        className="amber-primary-btn"
        type="primary"
        size="small"
        loading={isUpdating}
        disabled={!isDirty}
        onClick={handlePriceSubmit}
      >
        Update
      </Button>

      <Tooltip title="Price History">
        <HistoryOutlined
          className="text-green-600 cursor-pointer hover:text-green-800"
          onClick={() => onHistory?.(item)}
        />
      </Tooltip>

      {unitPrices.length > 0 && (
        <Tooltip
          title={
            <div>
              {unitPrices.map((u, i) => (
                <div key={`${u.unit_name}-${i}`}>
                  {u.unit_name}
                  {u.uom_id === null ? " (Base)" : ""}: ₹ {Number(u.price)}
                </div>
              ))}
            </div>
          }
        >
          <InfoCircleOutlined className="text-amber-600 cursor-pointer" />
        </Tooltip>
      )}
    </div>
  );
}

export default function PriceManagementTab({ items, loading = false }) {
  const [search, setSearch] = useState("");
  const [selectedGroupFilter, setSelectedGroupFilter] = useState("");
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [historyItem, setHistoryItem] = useState(null);

  /* ================= LAST PRICE CHANGE PER ITEM ================= */
  const queryClient = useQueryClient();
  const { data: auditLogs } = useQuery({
    queryKey: [PRICE_AUDIT_QUERY_KEY],
    queryFn: () => getPriceAuditLogs(),
  });
  const refreshAuditLogs = () =>
    queryClient.invalidateQueries({ queryKey: [PRICE_AUDIT_QUERY_KEY] });

  // API returns newest first. The base price is changed through the Price Update master, so only its
  // history counts here (item unit-price rows have their own prices).
  const summaryByProduct = useMemo(() => {
    const byProduct = {};
    (auditLogs || []).forEach((log) => {
      if (log.source && log.source !== "PRICE_UPDATE_MASTER") return;
      (byProduct[log.product] = byProduct[log.product] || []).push(log);
    });
    const map = {};
    Object.keys(byProduct).forEach((id) => {
      map[id] = buildPriceSummary(byProduct[id]);
    });
    return map;
  }, [auditLogs]);

  /* ================= GROUP COLLAPSE (same as Item Master) ================= */
  const toggleGroupCollapse = (groupName) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupName]: !prev[groupName],
    }));
  };

  const handleExpandAll = () => {
    setCollapsedGroups({});
  };

  const uniqueGroupNames = useMemo(() => {
    const set = new Set();
    (items || []).forEach((item) => {
      if (item.product_group_name) {
        set.add(item.product_group_name);
      }
    });
    return Array.from(set).sort();
  }, [items]);

  const handleCollapseAll = () => {
    const allCollapsed = {};
    uniqueGroupNames.forEach((name) => {
      allCollapsed[name] = true;
    });
    setCollapsedGroups(allCollapsed);
  };

  /* ================= GROUPING & FILTERING ================= */
  const filteredData = useMemo(() => {
    let result = items || [];

    if (selectedGroupFilter) {
      result = result.filter(
        (it) => it.product_group_name === selectedGroupFilter,
      );
    }

    if (search) {
      const q = search.toLowerCase();
      result = result.filter((item) =>
        Object.values(item).some((val) => {
          if (!val) return false;
          return JSON.stringify(val).toLowerCase().includes(q);
        }),
      );
    }

    return result;
  }, [items, selectedGroupFilter, search]);

  const tableData = useMemo(() => {
    const groupsMap = {};
    (filteredData || []).forEach((item) => {
      const groupName = item.product_group_name || "OTHER PRODUCTS";
      if (!groupsMap[groupName]) {
        groupsMap[groupName] = [];
      }
      groupsMap[groupName].push(item);
    });

    const rows = [];
    let slCounter = 1;

    Object.keys(groupsMap)
      .sort()
      .forEach((groupName) => {
        const groupItems = groupsMap[groupName];
        const isCollapsed = Boolean(collapsedGroups[groupName]);

        // Group Header Row
        rows.push({
          isGroupHeader: true,
          id: `group-header-${groupName}`,
          groupName,
          itemCount: groupItems.length,
        });

        // Items in this group
        if (!isCollapsed) {
          groupItems.forEach((item) => {
            rows.push({
              ...item,
              isGroupHeader: false,
              slNo: slCounter++,
            });
          });
        }
      });

    return rows;
  }, [filteredData, collapsedGroups]);

  /* ================= TABLE COLUMNS ================= */
  const COLUMN_COUNT = 9; // group-header row spans all columns
  const hideOnGroupHeader = (record) =>
    record.isGroupHeader ? { colSpan: 0 } : {};
  const headerTitle = (text) => (
    <span className="font-semibold text-amber-800">{text}</span>
  );

  const columns = [
    {
      title: headerTitle("SL No."),
      dataIndex: "slNo",
      width: 75,
      align: "center",
      onCell: (record) => {
        if (record.isGroupHeader) {
          return {
            colSpan: COLUMN_COUNT,
            className: "!p-0 cursor-pointer select-none",
            onClick: () => toggleGroupCollapse(record.groupName),
          };
        }
        return { className: "text-center" };
      },
      render: (val, record) => {
        if (record.isGroupHeader) {
          const isCollapsed = collapsedGroups[record.groupName];
          return (
            <div className="bg-[#fff3d4] hover:bg-[#ffecc0] transition-colors py-2 px-3 flex items-center justify-between border-y-2 border-amber-300">
              <div className="flex items-center gap-2.5">
                <span className="text-amber-800 text-xs font-bold transition-transform inline-block">
                  {isCollapsed ? "▶" : "▼"}
                </span>
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block shadow-xs" />
                <span className="text-xs uppercase text-amber-700 font-bold tracking-wider">
                  Product Group:
                </span>
                <span className="uppercase text-amber-950 font-black text-sm tracking-wide">
                  {record.groupName}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs bg-amber-200 text-amber-900 font-bold px-2.5 py-0.5 rounded-full border border-amber-300">
                  {record.itemCount} {record.itemCount === 1 ? "Item" : "Items"}
                </span>
                <span className="text-[11px] text-amber-700 italic">
                  {isCollapsed ? "(Click to expand)" : "(Click to collapse)"}
                </span>
              </div>
            </div>
          );
        }
        return <span className="font-semibold text-amber-800">{val}</span>;
      },
    },
    {
      title: headerTitle("Item Name"),
      dataIndex: "name",
      onCell: hideOnGroupHeader,
      render: (t) => <span className="font-medium text-amber-950">{t}</span>,
    },
    {
      title: headerTitle("Type"),
      dataIndex: "product_type",
      onCell: hideOnGroupHeader,
    },
    {
      title: headerTitle("Base Unit"),
      dataIndex: "base_unit",
      onCell: hideOnGroupHeader,
    },
    {
      title: headerTitle("Lower Unit"),
      dataIndex: "lower_unit",
      onCell: hideOnGroupHeader,
    },
    {
      title: headerTitle("Previous Price (Date)"),
      width: 190,
      onCell: hideOnGroupHeader,
      render: (_, record) =>
        record.isGroupHeader ? null : (
          <PriceWithDate
            price={summaryByProduct[record.id]?.previous?.price}
            at={summaryByProduct[record.id]?.previous?.at}
          />
        ),
    },
    {
      title: headerTitle("Current Price (Date/Time)"),
      width: 200,
      onCell: hideOnGroupHeader,
      render: (_, record) =>
        record.isGroupHeader ? null : (
          <CurrentPriceCell
            item={record}
            current={summaryByProduct[record.id]?.current}
          />
        ),
    },
    {
      title: headerTitle("Diff. from Previous Price"),
      width: 170,
      align: "right",
      onCell: hideOnGroupHeader,
      render: (_, record) =>
        record.isGroupHeader ? null : (
          <DiffCell diff={summaryByProduct[record.id]?.diff} />
        ),
    },
    {
      title: headerTitle("Update Price"),
      width: 300,
      onCell: hideOnGroupHeader,
      render: (_, record) =>
        record.isGroupHeader ? null : (
          <PriceRowEditor
            item={record}
            onHistory={setHistoryItem}
            onUpdated={refreshAuditLogs}
          />
        ),
    },
  ];

  return (
    <>
      <style>
        {`
/* header */
.amber-table .ant-table-thead > tr > th {
  background: #fffbeb;
  color: #92400e;
  font-weight: 600;
}

/* body cells */
.amber-table .ant-table-tbody > tr > td {
  border-bottom: 1px solid #fde68a;
  color: #78350f;
}

/* row hover */
.amber-table .ant-table-tbody > tr:hover > td {
  background: #fffbeb;
}

/* ===== UPDATE BUTTON ===== */
.amber-primary-btn:not(:disabled) {
  background-color: #f59e0b !important;
  border-color: #f59e0b !important;
}

.amber-primary-btn:not(:disabled):hover {
  background-color: #d97706 !important;
  border-color: #d97706 !important;
}

/* ===== PRICE INPUT FOCUS ===== */
.amber-table .ant-input-number-focused {
  border-color: #f59e0b !important;
  box-shadow: 0 0 0 2px rgba(245,158,11,0.2) !important;
}
`}
      </style>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
          marginBottom: 12,
        }}
      >
        {/* SEARCH & PRODUCT GROUP FILTER */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Input
            prefix={<SearchOutlined className="text-amber-500" />}
            placeholder="Search item..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
            style={{ width: 220 }}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          />

          <Select
            placeholder="All Product Groups"
            value={selectedGroupFilter || undefined}
            onChange={(val) => setSelectedGroupFilter(val || "")}
            allowClear
            style={{ width: 220 }}
            className="border-amber-400! text-amber-700!"
            options={[
              { value: "", label: "All Product Groups" },
              ...uniqueGroupNames.map((g) => ({ value: g, label: g })),
            ]}
          />

          <Button
            onClick={() => {
              setSearch("");
              setSelectedGroupFilter("");
            }}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Reset
          </Button>

          <Button
            onClick={handleExpandAll}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Expand All
          </Button>

          <Button
            onClick={handleCollapseAll}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Collapse All
          </Button>
        </div>
      </div>

      <Table
        className="amber-table"
        rowKey="id"
        columns={columns}
        dataSource={tableData}
        loading={loading}
        pagination={false}
        scroll={{ x: 1400 }}
        style={{ marginTop: 16 }}
      />

      <PriceHistoryModal
        open={!!historyItem}
        product={historyItem}
        onClose={() => setHistoryItem(null)}
      />
    </>
  );
}
