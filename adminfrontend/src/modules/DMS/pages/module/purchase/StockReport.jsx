import React, { useState, useEffect, useMemo } from "react";
import {
  Table,
  Button,
  Select,
  Row,
  Col,
  Card,
  Typography,
  Tag,
  Space,
  Spin,
  Empty,
  message,
  Tabs,
} from "antd";
import {
  SearchOutlined,
  DownloadOutlined,
  PrinterOutlined,
  ReloadOutlined,
  FileTextOutlined,
  CalendarOutlined,
  ApartmentOutlined,
  ShopOutlined,
  CarOutlined,
  InboxOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { exportToExcel } from "../../../../../utils/exportToExcel";
import {
  getStockStatusSuppliers,
  getStockStatusReport,
  getSummaryStockStatementReport,
  getTransitLossReport,
} from "../../../../../api/sales";
import { getCurrentFinancialYear } from "../../../../../utils/financialYear";
// The same depot / branch list the Receive form of the In-Transit screen uses
import { getDepoDetails } from "../../../../../api/purchase";
import AppDatePicker from "../../../../../components/AppDatePicker";
import useSessionStore from "../../../../../store/sessionStore";
import { useSelectedFinancialYear } from "../../../../../utils/financialYearValidation";
// Double click on an item of the Summary Stock Statement: the purchase / sale contracts of that item
import ItemContractDetailsModal from "../reports/ItemContractDetailsModal";

const { Option } = Select;
const { Text, Title } = Typography;

const extractArray = (res) => {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data)) return res.data;
  if (Array.isArray(res?.results)) return res.results;
  if (Array.isArray(res?.data?.results)) return res.data.results;
  if (Array.isArray(res?.data?.data)) return res.data.data;
  return [];
};

// Supplier filter value that means "every supplier" (no supplier is sent to the API)
const ALL_SUPPLIERS = "ALL";

// Location filter of the Physical Stock and Summary Stock Statement tabs: All, Direct Transit Sale or one branch
const LOC_ALL = "all";
const LOC_DIRECT = "direct";
const DIRECT_LABEL = "Direct Transit Sale";

// 0 -> A, 1 -> B ... 25 -> Z, 26 -> AA
const groupLetter = (index) => {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
};

// Depots / branches as the Receive form lists them: { id, name, short_name }
const normalizeDepots = (res) =>
  extractArray(res)
    .map((d, index) => {
      if (typeof d === "string") return { id: d, name: d, short_name: "" };
      const name =
        d.name ||
        d.depot_name ||
        d.branch_name ||
        d.depo_name ||
        d.title ||
        d.depot?.name ||
        d.branch?.name ||
        "";
      const short_name =
        d.short_name ||
        d.branch_short_name ||
        d.depot_short_name ||
        d.code ||
        d.depot?.short_name ||
        d.branch?.short_name ||
        "";
      const id =
        d.id || d.branch_id || d.depot_id || d.depo_id || d.pk || name || `depo_${index}`;
      return { id, name, short_name };
    })
    .filter((d) => Boolean(d.name));

const formatNum = (val, decimals = 3) => {
  if (val === null || val === undefined || val === "") return "-";
  const n = Number(val);
  if (isNaN(n)) return val;
  return n.toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

const formatCurrency = (val) => {
  if (val === null || val === undefined || val === "") return "-";
  const n = Number(val);
  if (isNaN(n)) return val;
  return n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

// First day of a financial year ("2026-2027" -> 01-04-2026); the current one when none is selected
const fyStartOf = (fy) => {
  const startYear = parseInt(String(fy || getCurrentFinancialYear()).split("-")[0], 10);
  return dayjs(new Date(startYear, 3, 1));
};

export default function StockReport() {
  const currentOrgId = useSessionStore((state) => state.currentOrgId);
  const selectedFY = useSelectedFinancialYear();

  // Active Tab: "intransit" (goods still on the vehicle) | "physical" (received, not yet sold)
  // | "summary" (Summary Stock Statement) | "loss" (Transit Loss: disputes entered when invoices were received)
  const [activeTab, setActiveTab] = useState("intransit");
  const isStockTab = activeTab === "intransit" || activeTab === "physical";

  // Master Dropdown State
  const [suppliers, setSuppliers] = useState([]);
  const [plants, setPlants] = useState([]);
  const [loadingMasters, setLoadingMasters] = useState(false);

  // Common Filter State
  const [selectedSupplier, setSelectedSupplier] = useState(ALL_SUPPLIERS);
  // Only Physical Stock and the Summary Statement use it (In-Transit shows all the stock on the road)
  const [selectedPlant, setSelectedPlant] = useState(LOC_ALL);

  // Tab 1 (Stock Status) Filters & Data
  const [asOnDate, setAsOnDate] = useState(dayjs());
  const [statusData, setStatusData] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  // Tab 2 (Summary Statement) Filters & Data
  // The From Date starts at the first day of the financial year (01-04-2026 for FY 2026-2027)
  const [fromDate, setFromDate] = useState(() => fyStartOf(selectedFY));
  const [toDate, setToDate] = useState(dayjs());
  const [summaryData, setSummaryData] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  // Item Master status of the items listed: Active (default) / Inactive / All
  const [itemStatus, setItemStatus] = useState("active");
  const [zoomItem, setZoomItem] = useState(null);

  // Tab 4 (Transit Loss) data - uses the same From / To Date and supplier filters
  const [lossData, setLossData] = useState(null);
  const [loadingLoss, setLoadingLoss] = useState(false);
  const lossRows = lossData?.rows || [];

  // The Summary Stock Statement always starts on the first day of the financial year (01-04-2026 for FY 2026-2027);
  // only its To Date can be changed (today to begin with)
  const summaryFrom = fyStartOf(selectedFY);
  const summaryFromKey = summaryFrom.format("YYYY-MM-DD");

  // Another financial year chosen: the From Date goes to that year's first day
  const selectedFYKey = selectedFY || "";
  useEffect(() => {
    setFromDate(fyStartOf(selectedFY));
  }, [selectedFYKey]);

  /* ---------------- LOAD MASTER DROPDOWNS ---------------- */
  useEffect(() => {
    loadMasters();
  }, [currentOrgId]);

  const loadMasters = async () => {
    setLoadingMasters(true);
    try {
      const [supRes, depoRes] = await Promise.allSettled([
        getStockStatusSuppliers(),
        getDepoDetails(),
      ]);

      // Suppliers: "All" is the default (see the Select), so nothing is auto-selected here
      if (supRes.status === "fulfilled" && supRes.value) {
        setSuppliers(extractArray(supRes.value));
      }

      // All + Direct Transit Sale + the branches that the Receive form offers ("<Branch> - Godown")
      const depots =
        depoRes.status === "fulfilled" && depoRes.value ? normalizeDepots(depoRes.value) : [];
      setPlants([
        { id: LOC_ALL, name: "All", label: "All", is_all: true },
        { id: LOC_DIRECT, name: "Direct", label: DIRECT_LABEL, short_name: "Direct", is_direct: true },
        ...depots
          .filter((d) => String(d.name).toLowerCase() !== "direct")
          .map((d) => ({ ...d, label: `${d.name} - Godown` })),
      ]);
    } catch (err) {
      console.error("Error loading stock report masters:", err);
    } finally {
      setLoadingMasters(false);
    }
  };

  // Filters shared by every report: supplier (omitted for "All") and the location.
  // In-Transit has no location filter (all the stock on the road), and "All" means every location.
  const buildCommonParams = () => {
    const supplier =
      selectedSupplier && selectedSupplier !== ALL_SUPPLIERS ? { supplier_name: selectedSupplier } : {};
    if (activeTab === "intransit" || selectedPlant === LOC_ALL) {
      return { all_locations: true, ...supplier };
    }
    const isDirect =
      String(selectedPlant).toLowerCase() === LOC_DIRECT || selectedPlant === undefined;
    const plantObj = plants.find((p) => String(p.id || p.name) === String(selectedPlant));
    const params = {
      plant_name: isDirect ? "Direct" : plantObj?.name || selectedPlant || "Depo",
      is_direct: isDirect,
      ...supplier,
    };
    if (!isDirect && plantObj?.id) params.depo_id = plantObj.id;
    return params;
  };

  /* ---------------- FETCH IN-TRANSIT / PHYSICAL STOCK (as on date) ---------------- */
  const fetchStockStatus = async (stockType = activeTab) => {
    setLoadingStatus(true);
    try {
      const params = {
        ...buildCommonParams(),
        // intransit = still on the vehicle, physical = received and not yet sold
        stock_type: stockType === "physical" ? "physical" : "intransit",
        as_on_date: asOnDate ? asOnDate.format("YYYY-MM-DD") : dayjs().format("YYYY-MM-DD"),
      };

      const res = await getStockStatusReport(params);
      const data = res?.data !== undefined ? res.data : res;
      setStatusData(data);
    } catch (err) {
      console.error("Error fetching stock status:", err);
      message.error("Failed to load stock status data");
      setStatusData(null);
    } finally {
      setLoadingStatus(false);
    }
  };

  /* ---------------- FETCH SUMMARY STOCK STATEMENT (TAB 2) ---------------- */
  const fetchSummaryStatement = async () => {
    // Receipt and Issued are from the first day of the financial year to the To Date; OB is what was left before it
    if (!toDate) {
      message.warning("Please select the To Date");
      return;
    }
    if (toDate.isBefore(summaryFrom, "day")) {
      message.warning(`To Date cannot be before the From Date (${summaryFrom.format("DD-MM-YYYY")})`);
      setSummaryData(null);
      return;
    }

    setLoadingSummary(true);
    try {
      const params = {
        ...buildCommonParams(),
        from_date: summaryFromKey,
        to_date: toDate.format("YYYY-MM-DD"),
        item_status: itemStatus,
      };

      const res = await getSummaryStockStatementReport(params);
      const data = res?.data !== undefined ? res.data : res;
      setSummaryData(data);
    } catch (err) {
      console.error("Error fetching summary stock statement:", err);
      message.error("Failed to load summary stock statement");
      setSummaryData(null);
    } finally {
      setLoadingSummary(false);
    }
  };

  /* ---------------- FETCH TRANSIT LOSS (TAB 4) ---------------- */
  const fetchTransitLoss = async () => {
    if (!fromDate || !toDate) {
      message.warning("Please select From Date and To Date");
      return;
    }
    setLoadingLoss(true);
    try {
      const params = {
        from_date: fromDate.format("YYYY-MM-DD"),
        to_date: toDate.format("YYYY-MM-DD"),
      };
      if (selectedSupplier && selectedSupplier !== ALL_SUPPLIERS) {
        params.supplier_name = selectedSupplier;
      }
      const res = await getTransitLossReport(params);
      setLossData(res?.data !== undefined ? res.data : res);
    } catch (err) {
      console.error("Error fetching transit loss:", err);
      message.error("Failed to load transit loss data");
      setLossData(null);
    } finally {
      setLoadingLoss(false);
    }
  };

  // Auto-fetch when the tab or a filter changes (the date too, so the report follows the chosen date).
  // Wait for the Direct / depot list so a depot id is available for the filter.
  const asOnKey = asOnDate ? asOnDate.format("YYYY-MM-DD") : "";
  const fromKey = fromDate ? fromDate.format("YYYY-MM-DD") : "";
  const toKey = toDate ? toDate.format("YYYY-MM-DD") : "";
  useEffect(() => {
    if (plants.length === 0) return;
    if (isStockTab) {
      fetchStockStatus(activeTab);
    } else if (activeTab === "loss") {
      fetchTransitLoss();
    } else {
      fetchSummaryStatement();
    }
  }, [activeTab, selectedSupplier, selectedPlant, asOnKey, plants.length, itemStatus]);

  // The From / To Date of the Summary and Transit Loss tabs apply as soon as they are changed
  useEffect(() => {
    if (plants.length === 0 || isStockTab) return;
    if (activeTab === "loss") fetchTransitLoss();
    else fetchSummaryStatement();
  }, [fromKey, toKey, summaryFromKey]);

  // Letters A, B, C ... for the groups and one running serial number (1, 2, 3 ...) over all items
  const reportGroups = useMemo(() => {
    let serial = 0;
    return (statusData?.groups || []).map((grp, gIdx) => ({
      ...grp,
      letter: groupLetter(gIdx),
      items: (grp.items || []).map((it) => ({ ...it, display_sl: ++serial })),
    }));
  }, [statusData]);
  const summaryGroups = useMemo(() => {
    let serial = 0;
    return (summaryData?.groups || []).map((grp, gIdx) => ({
      ...grp,
      letter: groupLetter(gIdx),
      items: (grp.items || []).map((it) => ({ ...it, display_sl: ++serial })),
    }));
  }, [summaryData]);

  const stockTitle = activeTab === "physical" ? "PHYSICAL STOCK" : "IN-TRANSIT STOCK";
  const supplierLabel =
    selectedSupplier && selectedSupplier !== ALL_SUPPLIERS ? selectedSupplier : "All Suppliers";
  // All / Direct Transit Sale / "<Branch> - Godown"
  const selectedPlantObj = plants.find((p) => String(p.id || p.name) === String(selectedPlant));
  const locationLabel = selectedPlantObj?.label || selectedPlantObj?.name || "All";

  /* ---------------- EXCEL EXPORT HANDLERS ---------------- */
  const exportStockStatusExcel = () => {
    if (!statusData || !Array.isArray(statusData.groups)) {
      message.info("No data available to export");
      return;
    }

    const rows = [];
    reportGroups.forEach((grp) => {
      // Group Header row: the group letter (A, B, C ...) on the left
      rows.push({
        "SL. NO.": grp.letter,
        "ITEM NAME / FLAVOUR": grp.group_name,
        UNIT: "",
        "QTY.": "",
        AMOUNT: "",
        "NET WT PER UNIT": "",
        "TOTAL NET WT": "",
        "GROSS WT PER UNIT": "",
        "TOTAL GROSS WT": "",
      });

      (grp.items || []).forEach((it) => {
        rows.push({
          "SL. NO.": it.display_sl,
          "ITEM NAME / FLAVOUR": it.item_name,
          UNIT: it.unit,
          "QTY.": Number(it.qty || 0),
          AMOUNT: Number(it.amount || 0),
          "NET WT PER UNIT": Number(it.net_wt_per_unit || 0),
          "TOTAL NET WT": Number(it.total_net_wt || 0),
          "GROSS WT PER UNIT": Number(it.gross_wt_per_unit || 0),
          "TOTAL GROSS WT": Number(it.total_gross_wt || 0),
        });
      });

      if (grp.subtotal) {
        rows.push({
          "SL. NO.": "",
          "ITEM NAME / FLAVOUR": `SUBTOTAL (${grp.group_name})`,
          UNIT: "",
          "QTY.": Number(grp.subtotal.qty || 0),
          AMOUNT: Number(grp.subtotal.amount || 0),
          "NET WT PER UNIT": "",
          "TOTAL NET WT": Number(grp.subtotal.total_net_wt || 0),
          "GROSS WT PER UNIT": "",
          "TOTAL GROSS WT": Number(grp.subtotal.total_gross_wt || 0),
        });
      }
    });

    if (statusData.grand_total) {
      rows.push({
        "SL. NO.": "",
        "ITEM NAME / FLAVOUR": "GRAND TOTAL",
        UNIT: "",
        "QTY.": Number(statusData.grand_total.qty || 0),
        AMOUNT: Number(statusData.grand_total.amount || 0),
        "NET WT PER UNIT": "",
        "TOTAL NET WT": Number(statusData.grand_total.total_net_wt || 0),
        "GROSS WT PER UNIT": "",
        "TOTAL GROSS WT": Number(statusData.grand_total.total_gross_wt || 0),
      });
    }

    exportToExcel(
      rows,
      `${activeTab === "physical" ? "Physical" : "In_Transit"}_Stock_${asOnDate.format("DD_MM_YYYY")}`,
      activeTab === "physical" ? "PhysicalStock" : "InTransitStock"
    );
  };

  const exportTransitLossExcel = () => {
    if (!lossRows.length) {
      message.info("No data available to export");
      return;
    }
    const rows = lossRows.map((r) => ({
      "SL. NO.": r.sl_no,
      "RECEIVED ON": r.stock_received_on,
      "INVOICE NO": r.invoice_no,
      "INVOICE DATE": r.invoice_date,
      SUPPLIER: r.supplier_name,
      "LR NO": r.lr_no,
      "VEHICLE NO": r.vehicle_no,
      "ITEM NAME": r.item_name,
      UNIT: r.unit,
      "INVOICE QTY": Number(r.invoiced_qty || 0),
      "RECEIVED QTY": Number(r.received_qty || 0),
      "DISPUTE QTY": Number(r.claim_qty || 0),
      "DISPUTE UNIT": r.claim_unit,
      REASON: r.claim_reason,
      RATE: Number(r.rate || 0),
      "CLAIM AMOUNT": Number(r.claim_amount || 0),
      NARRATION: r.narration,
    }));
    rows.push({
      "SL. NO.": "",
      "RECEIVED ON": "TOTAL",
      "CLAIM AMOUNT": Number(lossData?.grand_total?.claim_amount || 0),
    });
    exportToExcel(
      rows,
      `Transit_Loss_${fromDate.format("DD_MM_YYYY")}_to_${toDate.format("DD_MM_YYYY")}`,
      "TransitLoss",
    );
  };

  const exportSummaryStatementExcel = () => {
    if (!summaryData || !Array.isArray(summaryData.groups)) {
      message.info("No data available to export");
      return;
    }

    const rows = [];
    summaryGroups.forEach((grp) => {
      rows.push({
        "SL. NO.": grp.letter,
        "ITEM NAME / FLAVOUR": grp.group_name,
        UNIT: "",
        "OB QTY": "",
        "RECEIPT QTY": "",
        "ISSUED QTY": "",
        "BALANCE QTY.": "",
        "NET WT": "",
        "GROSS WT": "",
        "STOCK VALUE": "",
      });

      (grp.items || []).forEach((it) => {
        rows.push({
          "SL. NO.": it.display_sl,
          "ITEM NAME / FLAVOUR": it.item_name,
          UNIT: it.unit,
          "OB QTY": Number(it.ob_qty || 0),
          "RECEIPT QTY": Number(it.receipt_qty || 0),
          "ISSUED QTY": Number(it.issued_qty || 0),
          "BALANCE QTY.": Number(it.balance_qty || 0),
          "NET WT": Number(it.net_wt || 0),
          "GROSS WT": Number(it.gross_wt || 0),
          "STOCK VALUE": Number(it.stock_value || 0),
        });
      });

      if (grp.subtotal) {
        rows.push({
          "SL. NO.": "",
          "ITEM NAME / FLAVOUR": `SUBTOTAL (${grp.group_name})`,
          UNIT: "",
          "OB QTY": Number(grp.subtotal.ob_qty || 0),
          "RECEIPT QTY": Number(grp.subtotal.receipt_qty || 0),
          "ISSUED QTY": Number(grp.subtotal.issued_qty || 0),
          "BALANCE QTY.": Number(grp.subtotal.balance_qty || 0),
          "NET WT": Number(grp.subtotal.net_wt || 0),
          "GROSS WT": Number(grp.subtotal.gross_wt || 0),
          "STOCK VALUE": Number(grp.subtotal.stock_value || 0),
        });
      }
    });

    if (summaryData.grand_total) {
      rows.push({
        "SL. NO.": "TOTAL",
        "ITEM NAME / FLAVOUR": "GRAND TOTAL",
        UNIT: "",
        "OB QTY": Number(summaryData.grand_total.ob_qty || 0),
        "RECEIPT QTY": Number(summaryData.grand_total.receipt_qty || 0),
        "ISSUED QTY": Number(summaryData.grand_total.issued_qty || 0),
        "BALANCE QTY.": Number(summaryData.grand_total.balance_qty || 0),
        "NET WT": Number(summaryData.grand_total.net_wt || 0),
        "GROSS WT": Number(summaryData.grand_total.gross_wt || 0),
        "STOCK VALUE": Number(summaryData.grand_total.stock_value || 0),
      });
    }

    exportToExcel(
      rows,
      `Summary_Stock_Statement_${summaryFrom.format("DD_MM_YYYY")}_to_${toDate.format("DD_MM_YYYY")}`,
      "SummaryStock"
    );
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="p-1 space-y-3">
      {/* TOP TABS NAVIGATION */}
      <Card
        size="small"
        className="border-amber-200 shadow-sm bg-gradient-to-r from-amber-50/70 via-white to-amber-50/40"
        styles={{ body: { padding: "8px 16px" } }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="font-extrabold text-amber-900 text-base flex items-center gap-2">
              <FileTextOutlined className="text-amber-600" />
              STOCK REPORTS
            </span>
            <Tag color="orange" className="font-bold text-xs uppercase px-2 py-0.5 border-amber-400">
              Live Balance
            </Tag>
          </div>
          <Tabs
            activeKey={activeTab}
            onChange={(k) => setActiveTab(k)}
            type="card"
            className="stock-report-tabs mb-[-8px]"
            items={[
              {
                key: "intransit",
                label: (
                  <span className="font-bold flex items-center gap-1.5 px-1">
                    <CarOutlined />
                    In-Transit Stock
                  </span>
                ),
              },
              {
                key: "physical",
                label: (
                  <span className="font-bold flex items-center gap-1.5 px-1">
                    <InboxOutlined />
                    Physical Stock
                  </span>
                ),
              },
              {
                key: "summary",
                label: (
                  <span className="font-bold flex items-center gap-1.5 px-1">
                    <FileTextOutlined />
                    Summary Stock Statement
                  </span>
                ),
              },
              {
                key: "loss",
                label: (
                  <span className="font-bold flex items-center gap-1.5 px-1">
                    <WarningOutlined />
                    Transit Loss
                  </span>
                ),
              },
            ]}
          />
        </div>
      </Card>

      {/* FILTER CONTROLS CARD */}
      <Card
        size="small"
        className="border-amber-300 shadow-sm bg-white"
        styles={{ body: { padding: "14px 18px" } }}
      >
        <Row gutter={[14, 14]} align="bottom">
          {/* 1. Company Name / Supplier */}
          <Col xs={24} sm={12} md={activeTab === "summary" ? 5 : 7}>
            <div>
              <label className="text-amber-900 font-bold text-xs block mb-1.5 flex items-center gap-1">
                <ShopOutlined className="text-amber-600" />
                COMPANY NAME (SUPPLIER) <span className="text-red-500">*</span>
              </label>
              <Select
                placeholder="-- Select Company / Supplier --"
                showSearch
                optionFilterProp="children"
                className="w-full font-semibold"
                style={{ height: "38px" }}
                value={selectedSupplier}
                onChange={(val) => setSelectedSupplier(val)}
                loading={loadingMasters}
              >
                <Option key="__all__" value={ALL_SUPPLIERS}>
                  All
                </Option>
                {suppliers.map((s, idx) => {
                  const sName =
                    s.supplier_name ||
                    s.name ||
                    s.business_name ||
                    s.company_name ||
                    `Supplier #${idx + 1}`;
                  const sId = s.id || s.vendor_id || sName || idx;
                  return (
                    <Option key={String(sId)} value={sName}>
                      {sName}
                    </Option>
                  );
                })}
              </Select>
            </div>
          </Col>

          {/* 2. Depo / Direct: only Physical Stock and the Summary Statement have it.
              In-Transit shows all the stock on the road and Transit Loss lists every location. */}
          {(activeTab === "physical" || activeTab === "summary") && (
          <Col xs={24} sm={12} md={activeTab === "summary" ? 4 : 5}>
            <div>
              <label className="text-amber-900 font-bold text-xs block mb-1.5 flex items-center gap-1">
                <ApartmentOutlined className="text-amber-600" />
                DEPO / DIRECT <span className="text-red-500">*</span>
              </label>
              <Select
                placeholder="Select Depo / Direct"
                showSearch
                optionFilterProp="children"
                className="w-full font-semibold"
                style={{ height: "38px" }}
                value={selectedPlant}
                onChange={(val) => setSelectedPlant(val)}
              >
                {plants.map((p, idx) => {
                  const pId = p.id || p.plant_id || p.pk || idx;
                  const pName =
                    p.label ||
                    p.name ||
                    p.plant_name ||
                    p.short_name ||
                    (p.is_direct ? DIRECT_LABEL : `Plant #${pId}`);
                  return (
                    <Option key={String(pId)} value={String(pId)}>
                      {pName}
                    </Option>
                  );
                })}
              </Select>
            </div>
          </Col>
          )}

          {/* 3. Date Selection (Single date for Tab 1 vs Date Range for Tab 2) */}
          {isStockTab ? (
            <Col xs={24} sm={12} md={5}>
              <div>
                <label className="text-amber-900 font-bold text-xs block mb-1.5 flex items-center gap-1">
                  <CalendarOutlined className="text-amber-600" />
                  AS ON DT. (DATE)
                </label>
                <AppDatePicker
                  className="w-full font-semibold"
                  style={{ height: "38px", fontSize: "13px" }}
                  value={asOnDate}
                  onChange={(d) => setAsOnDate(d || dayjs())}
                  allowClear={false}
                />
              </div>
            </Col>
          ) : (
            <>
              {/* The Summary Stock Statement always starts on the first day of the financial year (locked);
                  Transit Loss has a From Date that can be changed */}
              <Col xs={24} sm={12} md={3}>
                <div>
                  <label className="text-amber-900 font-bold text-xs block mb-1.5 flex items-center gap-1">
                    <CalendarOutlined className="text-amber-600" />
                    FROM DATE
                  </label>
                  <AppDatePicker
                    className="w-full font-semibold"
                    style={{ height: "38px", fontSize: "13px" }}
                    value={activeTab === "summary" ? summaryFrom : fromDate}
                    disabled={activeTab === "summary"}
                    onChange={(d) => setFromDate(d || fyStartOf(selectedFY))}
                    allowClear={false}
                  />
                </div>
              </Col>
              <Col xs={24} sm={12} md={3}>
                <div>
                  <label className="text-amber-900 font-bold text-xs block mb-1.5 flex items-center gap-1">
                    <CalendarOutlined className="text-amber-600" />
                    TO DATE
                  </label>
                  <AppDatePicker
                    className="w-full font-semibold"
                    style={{ height: "38px", fontSize: "13px" }}
                    value={toDate}
                    // Summary: the To Date cannot be before the From Date (the financial year's first day)
                    disabledDate={
                      activeTab === "summary"
                        ? (current) => !!current && current.isBefore(summaryFrom, "day")
                        : undefined
                    }
                    onChange={(d) => setToDate(d || dayjs())}
                    allowClear={false}
                  />
                </div>
              </Col>
            </>
          )}

          {/* Item Master status of the items (Summary Stock Statement) */}
          {activeTab === "summary" && (
            <Col xs={24} sm={12} md={3}>
              <div>
                <label className="text-amber-900 font-bold text-xs block mb-1.5">STATUS</label>
                <Select
                  className="w-full font-semibold"
                  style={{ height: "38px" }}
                  value={itemStatus}
                  onChange={(val) => setItemStatus(val || "active")}
                  frequentFirst={false}
                  options={[
                    { value: "active", label: "Active" },
                    { value: "inactive", label: "Inactive" },
                    { value: "all", label: "All" },
                  ]}
                />
              </div>
            </Col>
          )}

          {/* Action Buttons */}
          <Col
            xs={24}
            sm={12}
            md={isStockTab ? 7 : activeTab === "summary" ? 6 : 6}
            className="text-right"
          >
            <Space wrap>
              <Button
                type="primary"
                icon={<SearchOutlined />}
                className="bg-amber-500! hover:bg-amber-600! border-none! font-semibold"
                style={{ height: "38px" }}
                loading={isStockTab ? loadingStatus : activeTab === "loss" ? loadingLoss : loadingSummary}
                onClick={() =>
                  isStockTab
                    ? fetchStockStatus(activeTab)
                    : activeTab === "loss"
                      ? fetchTransitLoss()
                      : fetchSummaryStatement()
                }
              >
                {activeTab === "summary" ? "Generate Statement" : "Generate Report"}
              </Button>
              <Button
                icon={<DownloadOutlined />}
                className="border-amber-400! text-amber-700! hover:bg-amber-100! font-semibold"
                style={{ height: "38px" }}
                onClick={
                  isStockTab
                    ? exportStockStatusExcel
                    : activeTab === "loss"
                      ? exportTransitLossExcel
                      : exportSummaryStatementExcel
                }
              >
                Export
              </Button>
              <Button
                icon={<PrinterOutlined />}
                className="border-amber-300! text-amber-800! hover:bg-amber-50!"
                style={{ height: "38px" }}
                onClick={handlePrint}
              />
            </Space>
          </Col>
        </Row>
      </Card>

      {/* ------------------------------------------------------------- */}
      {/* TAB 1: STOCK STATUS AS ON DATE TABLE VIEW (MATCHING IMAGE 1) */}
      {/* ------------------------------------------------------------- */}
      {isStockTab && (
        <Card
          size="small"
          className="border-2 border-amber-400 shadow-md bg-white print-container overflow-hidden"
          styles={{ body: { padding: 0 } }}
        >
          {loadingStatus ? (
            <div className="py-20 text-center">
              <Spin
                size="large"
                tip={`Loading ${activeTab === "physical" ? "physical" : "in-transit"} stock...`}
              />
            </div>
          ) : reportGroups.length === 0 ? (
            <div className="py-16 text-center">
              <Empty
                description={
                  <div className="text-gray-600 font-medium">
                    {activeTab === "physical"
                      ? "No physical stock found for "
                      : "No stock in transit found for "}
                    <strong className="text-amber-800">{supplierLabel}</strong>{" "}
                    as on {asOnDate ? asOnDate.format("DD-MM-YYYY") : "selected date"}.
                  </div>
                }
              />
            </div>
          ) : (
            <div>
              {/* Top Banner (Matching Image 1: Yellow Header) */}
              <div
                style={{
                  backgroundColor: "#FEF08A",
                  textAlign: "center",
                  padding: "10px",
                  borderBottom: "2px solid #CA8A04",
                }}
              >
                <h3
                  style={{
                    margin: 0,
                    textTransform: "uppercase",
                    fontWeight: 900,
                    fontSize: "17px",
                    color: "#78350F",
                    letterSpacing: "0.5px",
                  }}
                >
                  AUM AGRO ASSOCIATES PRIVATE LIMITED
                </h3>
              </div>

              {/* Sub-Header 1: Company Name */}
              <div
                style={{
                  backgroundColor: "#FED7AA",
                  padding: "8px 14px",
                  borderBottom: "1px solid #D97706",
                  fontWeight: 800,
                  fontSize: "13px",
                  color: "#7C2D12",
                }}
              >
                COMPANY NAME :{" "}
                <span style={{ color: "#431407", fontWeight: 900 }}>
                  {selectedSupplier && selectedSupplier !== ALL_SUPPLIERS
                    ? statusData.company_name || selectedSupplier
                    : supplierLabel}
                </span>
                {activeTab === "physical" && (
                  <span className="ml-4 text-amber-900 font-bold">
                    | DEPO / DIRECT: {locationLabel}
                  </span>
                )}
              </div>

              {/* Sub-Header 2: Title & As On Date */}
              <div
                style={{
                  backgroundColor: "#FFFBEB",
                  padding: "8px 14px",
                  borderBottom: "2px solid #CA8A04",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontWeight: 800,
                  fontSize: "13px",
                  color: "#92400E",
                }}
              >
                <span>{stockTitle} AS ON DT.</span>
                <span className="font-mono font-extrabold text-amber-950">
                  DATE: {asOnDate ? asOnDate.format("DD-MM-YYYY") : statusData.as_on_date || "-"}
                </span>
              </div>

              {/* Table Grid */}
              <div className="overflow-x-auto">
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: "12.5px",
                    fontFamily: "Inter, sans-serif",
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        backgroundColor: "#FACC15",
                        borderBottom: "2px solid #A16207",
                        textAlign: "center",
                        fontWeight: 900,
                        color: "#713F12",
                      }}
                    >
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 6px", width: "55px" }}>
                        SL. NO.
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 10px", textAlign: "left" }}>
                        ITEM NAME / FLAVOUR
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 6px", width: "80px" }}>
                        UNIT
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "100px", textAlign: "right" }}>
                        QTY.
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "120px", textAlign: "right" }}>
                        AMOUNT (₹)
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "110px", textAlign: "right" }}>
                        NET WT PER UNIT
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "115px", textAlign: "right" }}>
                        TOTAL NET WT
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "115px", textAlign: "right" }}>
                        GROSS WT PER UNIT
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "120px", textAlign: "right" }}>
                        TOTAL GROSS WT
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportGroups.map((grp, gIdx) => (
                      <React.Fragment key={grp.group_name || gIdx}>
                        {/* Group Header Row: group letter (A, B, C ...) on the left, then the group name */}
                        <tr style={{ backgroundColor: "#BBF7D0", fontWeight: 900, color: "#14532D" }}>
                          <td
                            style={{
                              border: "1px solid #86EFAC",
                              padding: "6px 4px",
                              textAlign: "center",
                              fontSize: "14px",
                            }}
                          >
                            {grp.letter}
                          </td>
                          <td
                            colSpan={8}
                            style={{
                              border: "1px solid #86EFAC",
                              padding: "6px 12px",
                              textAlign: "left",
                              fontSize: "13px",
                              letterSpacing: "0.5px",
                            }}
                          >
                            {grp.group_name}
                          </td>
                        </tr>

                        {/* Group Items (running serial number 1, 2, 3 ...) */}
                        {(grp.items || []).map((it) => (
                          <tr
                            key={`${it.display_sl}-${it.item_name}`}
                            className="hover:bg-amber-50/50 transition-colors"
                          >
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 4px",
                                textAlign: "center",
                                fontWeight: 700,
                                color: "#374151",
                              }}
                            >
                              {it.display_sl}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 10px",
                                fontWeight: 600,
                                color: "#111827",
                              }}
                            >
                              {it.item_name}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px",
                                textAlign: "center",
                                fontWeight: 700,
                                color: "#4B5563",
                              }}
                            >
                              {it.unit}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 800,
                                color: "#111827",
                              }}
                            >
                              {formatNum(it.qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 800,
                                color: "#92400E",
                              }}
                            >
                              {formatCurrency(it.amount)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                color: "#4B5563",
                                fontWeight: 600,
                              }}
                            >
                              {formatNum(it.net_wt_per_unit, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 700,
                                color: "#1F2937",
                              }}
                            >
                              {formatNum(it.total_net_wt, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                color: "#4B5563",
                                fontWeight: 600,
                              }}
                            >
                              {formatNum(it.gross_wt_per_unit, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 700,
                                color: "#1F2937",
                              }}
                            >
                              {formatNum(it.total_gross_wt, 3)}
                            </td>
                          </tr>
                        ))}

                        {/* Group Subtotal Row (Matching Image 1: Light Green with Red/Bold values) */}
                        {grp.subtotal && (
                          <tr
                            style={{
                              backgroundColor: "#F0FDF4",
                              fontWeight: 900,
                              color: "#B91C1C",
                              borderTop: "1.5px solid #86EFAC",
                              borderBottom: "1.5px solid #86EFAC",
                            }}
                          >
                            <td
                              colSpan={3}
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 10px",
                                textAlign: "right",
                                fontWeight: 900,
                              }}
                            >
                              GROUP SUBTOTAL:
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 900,
                              }}
                            >
                              {formatNum(grp.subtotal.qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 900,
                              }}
                            >
                              {formatCurrency(grp.subtotal.amount)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                              }}
                            >
                              -
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 900,
                              }}
                            >
                              {formatNum(grp.subtotal.total_net_wt, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                              }}
                            >
                              -
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 900,
                              }}
                            >
                              {formatNum(grp.subtotal.total_gross_wt, 3)}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}

                    {/* GRAND TOTAL ROW of the whole report (all groups together) */}
                    {statusData?.grand_total && (
                      <tr
                        style={{
                          backgroundColor: "#FEE2E2",
                          fontWeight: 900,
                          color: "#991B1B",
                          fontSize: "13.5px",
                          borderTop: "2px solid #DC2626",
                          borderBottom: "2px solid #DC2626",
                        }}
                      >
                        <td
                          colSpan={3}
                          style={{
                            border: "1.5px solid #F87171",
                            padding: "8px 10px",
                            textAlign: "center",
                            fontWeight: 900,
                            letterSpacing: "1px",
                          }}
                        >
                          GRAND TOTAL
                        </td>
                        <td style={{ border: "1.5px solid #F87171", padding: "8px", textAlign: "right", fontWeight: 900 }}>
                          {formatNum(statusData.grand_total.qty, 3)}
                        </td>
                        <td style={{ border: "1.5px solid #F87171", padding: "8px", textAlign: "right", fontWeight: 900 }}>
                          {formatCurrency(statusData.grand_total.amount)}
                        </td>
                        <td style={{ border: "1.5px solid #F87171", padding: "8px", textAlign: "right" }}>-</td>
                        <td style={{ border: "1.5px solid #F87171", padding: "8px", textAlign: "right", fontWeight: 900 }}>
                          {formatNum(statusData.grand_total.total_net_wt, 3)}
                        </td>
                        <td style={{ border: "1.5px solid #F87171", padding: "8px", textAlign: "right" }}>-</td>
                        <td style={{ border: "1.5px solid #F87171", padding: "8px", textAlign: "right", fontWeight: 900 }}>
                          {formatNum(statusData.grand_total.total_gross_wt, 3)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* ----------------------------------------------------------------- */}
      {/* TAB 2: SUMMARY STOCK STATEMENT TABLE VIEW (MATCHING IMAGE 2)     */}
      {/* ----------------------------------------------------------------- */}
      {activeTab === "summary" && (
        <Card
          size="small"
          className="border-2 border-amber-400 shadow-md bg-white print-container overflow-hidden"
          styles={{ body: { padding: 0 } }}
        >
          {loadingSummary ? (
            <div className="py-20 text-center">
              <Spin size="large" tip="Generating summary stock statement..." />
            </div>
          ) : !summaryData || !Array.isArray(summaryData.groups) || summaryData.groups.length === 0 ? (
            <div className="py-16 text-center">
              <Empty
                description={
                  <div className="text-gray-600 font-medium">
                    No stock received or issued found for{" "}
                    <strong className="text-amber-800">{supplierLabel}</strong>{" "}
                    between {summaryFrom.format("DD-MM-YYYY")} and{" "}
                    {toDate ? toDate.format("DD-MM-YYYY") : "-"}.
                  </div>
                }
              />
            </div>
          ) : (
            <div>
              {/* Top Banner (Yellow Header) */}
              <div
                style={{
                  backgroundColor: "#FEF08A",
                  textAlign: "center",
                  padding: "10px",
                  borderBottom: "2px solid #CA8A04",
                }}
              >
                <h3
                  style={{
                    margin: 0,
                    textTransform: "uppercase",
                    fontWeight: 900,
                    fontSize: "17px",
                    color: "#78350F",
                    letterSpacing: "0.5px",
                  }}
                >
                  AUM AGRO ASSOCIATES PRIVATE LIMITED
                </h3>
              </div>

              {/* Sub-Header 1: Company Name */}
              <div
                style={{
                  backgroundColor: "#FED7AA",
                  padding: "8px 14px",
                  borderBottom: "1px solid #D97706",
                  fontWeight: 800,
                  fontSize: "13px",
                  color: "#7C2D12",
                }}
              >
                COMPANY NAME :{" "}
                <span style={{ color: "#431407", fontWeight: 900 }}>
                  {selectedSupplier && selectedSupplier !== ALL_SUPPLIERS
                    ? summaryData.company_name || selectedSupplier
                    : supplierLabel}
                </span>
                <span className="ml-4 text-amber-900 font-bold">
                  | DEPO / DIRECT: {locationLabel}
                </span>
              </div>

              {/* Sub-Header 2: Period */}
              <div
                style={{
                  backgroundColor: "#FFFBEB",
                  padding: "8px 14px",
                  borderBottom: "2px solid #CA8A04",
                  fontWeight: 800,
                  fontSize: "13px",
                  color: "#92400E",
                  textTransform: "uppercase",
                }}
              >
                SUMMARY STOCK STATEMENT FOR THE PERIOD FROM :{" "}
                <span className="font-mono font-extrabold text-amber-950">
                  {summaryData.period ||
                    `DT ${summaryFrom.format("DD/MM/YYYY")} TO DT ${
                      toDate ? toDate.format("DD/MM/YYYY") : "-"
                    }`}
                </span>
              </div>

              {/* Table Grid (10 Columns matching Image 2) */}
              <div className="overflow-x-auto">
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: "12.5px",
                    fontFamily: "Inter, sans-serif",
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        backgroundColor: "#FACC15",
                        borderBottom: "2px solid #A16207",
                        textAlign: "center",
                        fontWeight: 900,
                        color: "#713F12",
                      }}
                    >
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 6px", width: "55px" }}>
                        SL. NO.
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 10px", textAlign: "left" }}>
                        ITEM NAME / FLAVOUR
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 6px", width: "75px" }}>
                        UNIT
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "95px", textAlign: "right" }}>
                        OB QTY
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "100px", textAlign: "right" }}>
                        RECEIPT QTY
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "95px", textAlign: "right" }}>
                        ISSUED QTY
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "105px", textAlign: "right" }}>
                        BALANCE QTY.
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "100px", textAlign: "right" }}>
                        NET WT
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "100px", textAlign: "right" }}>
                        GROSS WT
                      </th>
                      <th style={{ border: "1px solid #CA8A04", padding: "7px 8px", width: "125px", textAlign: "right" }}>
                        STOCK VALUE (₹)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaryGroups.map((grp, gIdx) => (
                      <React.Fragment key={grp.group_name || gIdx}>
                        {/* Group Header Row: group letter on the left, then the group name */}
                        <tr style={{ backgroundColor: "#BBF7D0", fontWeight: 900, color: "#14532D" }}>
                          <td
                            style={{
                              border: "1px solid #86EFAC",
                              padding: "6px 4px",
                              textAlign: "center",
                              fontSize: "14px",
                            }}
                          >
                            {grp.letter}
                          </td>
                          <td
                            colSpan={9}
                            style={{
                              border: "1px solid #86EFAC",
                              padding: "6px 12px",
                              textAlign: "left",
                              fontSize: "13px",
                              letterSpacing: "0.5px",
                            }}
                          >
                            {grp.group_name}
                          </td>
                        </tr>

                        {/* Items Rows */}
                        {(grp.items || []).map((it) => (
                          <tr
                            key={`${it.display_sl}-${it.item_name}`}
                            className="hover:bg-amber-50/50 transition-colors cursor-pointer select-none"
                            title="Double click to see the purchase / sale contracts of this item"
                            onDoubleClick={() => it.product_id && setZoomItem(it)}
                          >
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 4px",
                                textAlign: "center",
                                fontWeight: 700,
                                color: "#374151",
                              }}
                            >
                              {it.display_sl}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 10px",
                                fontWeight: 600,
                                color: "#111827",
                              }}
                            >
                              {it.item_name}
                              {it.is_active === false && (
                                <Tag color="default" className="ml-2">
                                  Inactive
                                </Tag>
                              )}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px",
                                textAlign: "center",
                                fontWeight: 700,
                                color: "#4B5563",
                              }}
                            >
                              {it.unit}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                color: "#4B5563",
                              }}
                            >
                              {formatNum(it.ob_qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 700,
                                color: "#065F46",
                              }}
                            >
                              {formatNum(it.receipt_qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 700,
                                color: "#991B1B",
                              }}
                            >
                              {formatNum(it.issued_qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 900,
                                color: "#111827",
                              }}
                            >
                              {formatNum(it.balance_qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 600,
                                color: "#1F2937",
                              }}
                            >
                              {formatNum(it.net_wt, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 600,
                                color: "#1F2937",
                              }}
                            >
                              {formatNum(it.gross_wt, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #E5E7EB",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 900,
                                color: "#92400E",
                              }}
                            >
                              {formatCurrency(it.stock_value)}
                            </td>
                          </tr>
                        ))}

                        {/* Group Subtotal Row */}
                        {grp.subtotal && (
                          <tr
                            style={{
                              backgroundColor: "#F0FDF4",
                              fontWeight: 900,
                              color: "#B91C1C",
                              borderTop: "1.5px solid #86EFAC",
                              borderBottom: "1.5px solid #86EFAC",
                            }}
                          >
                            <td
                              colSpan={3}
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 10px",
                                textAlign: "right",
                                fontWeight: 900,
                              }}
                            >
                              Sub Total:
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                              }}
                            >
                              {formatNum(grp.subtotal.ob_qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                              }}
                            >
                              {formatNum(grp.subtotal.receipt_qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                              }}
                            >
                              {formatNum(grp.subtotal.issued_qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 900,
                              }}
                            >
                              {formatNum(grp.subtotal.balance_qty, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                              }}
                            >
                              {formatNum(grp.subtotal.net_wt, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                              }}
                            >
                              {formatNum(grp.subtotal.gross_wt, 3)}
                            </td>
                            <td
                              style={{
                                border: "1px solid #86EFAC",
                                padding: "6px 8px",
                                textAlign: "right",
                                fontWeight: 900,
                              }}
                            >
                              {formatCurrency(grp.subtotal.stock_value)}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}

                    {/* GRAND TOTAL ROW (Matching Image 2: Pink/Red Highlight) */}
                    {summaryData.grand_total && (
                      <tr
                        style={{
                          backgroundColor: "#FEE2E2",
                          fontWeight: 900,
                          color: "#991B1B",
                          fontSize: "13.5px",
                          borderTop: "2px solid #DC2626",
                          borderBottom: "2px solid #DC2626",
                        }}
                      >
                        <td
                          colSpan={3}
                          style={{
                            border: "1.5px solid #F87171",
                            padding: "8px 10px",
                            textAlign: "center",
                            fontWeight: 900,
                            letterSpacing: "1px",
                          }}
                        >
                          TOTAL
                        </td>
                        <td
                          style={{
                            border: "1.5px solid #F87171",
                            padding: "8px",
                            textAlign: "right",
                            fontWeight: 900,
                          }}
                        >
                          {formatNum(summaryData.grand_total.ob_qty, 3)}
                        </td>
                        <td
                          style={{
                            border: "1.5px solid #F87171",
                            padding: "8px",
                            textAlign: "right",
                            fontWeight: 900,
                          }}
                        >
                          {formatNum(summaryData.grand_total.receipt_qty, 3)}
                        </td>
                        <td
                          style={{
                            border: "1.5px solid #F87171",
                            padding: "8px",
                            textAlign: "right",
                            fontWeight: 900,
                          }}
                        >
                          {formatNum(summaryData.grand_total.issued_qty, 3)}
                        </td>
                        <td
                          style={{
                            border: "1.5px solid #F87171",
                            padding: "8px",
                            textAlign: "right",
                            fontWeight: 900,
                          }}
                        >
                          {formatNum(summaryData.grand_total.balance_qty, 3)}
                        </td>
                        <td
                          style={{
                            border: "1.5px solid #F87171",
                            padding: "8px",
                            textAlign: "right",
                            fontWeight: 900,
                          }}
                        >
                          {formatNum(summaryData.grand_total.net_wt, 3)}
                        </td>
                        <td
                          style={{
                            border: "1.5px solid #F87171",
                            padding: "8px",
                            textAlign: "right",
                            fontWeight: 900,
                          }}
                        >
                          {formatNum(summaryData.grand_total.gross_wt, 3)}
                        </td>
                        <td
                          style={{
                            border: "1.5px solid #F87171",
                            padding: "8px",
                            textAlign: "right",
                            fontWeight: 900,
                          }}
                        >
                          {formatCurrency(summaryData.grand_total.stock_value)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* ----------------------------------------------------------------- */}
      {/* TAB 4: TRANSIT LOSS - disputes entered when the invoices were received */}
      {/* ----------------------------------------------------------------- */}
      {activeTab === "loss" && (
        <Card
          size="small"
          className="border-2 border-amber-400 shadow-md bg-white print-container overflow-hidden"
          styles={{ body: { padding: 0 } }}
        >
          <div
            style={{
              backgroundColor: "#FEF08A",
              textAlign: "center",
              padding: "10px",
              borderBottom: "2px solid #CA8A04",
            }}
          >
            <h3
              style={{
                margin: 0,
                textTransform: "uppercase",
                fontWeight: 900,
                fontSize: "17px",
                color: "#78350F",
                letterSpacing: "0.5px",
              }}
            >
              AUM AGRO ASSOCIATES PRIVATE LIMITED
            </h3>
          </div>
          <div
            style={{
              backgroundColor: "#FED7AA",
              padding: "8px 14px",
              borderBottom: "1px solid #D97706",
              fontWeight: 800,
              fontSize: "13px",
              color: "#7C2D12",
              display: "flex",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <span>
              COMPANY NAME :{" "}
              <span style={{ color: "#431407", fontWeight: 900 }}>{supplierLabel}</span>
            </span>
            <span>
              TRANSIT LOSS (DISPUTES) FROM DT.{" "}
              <span className="font-mono">{fromDate ? fromDate.format("DD-MM-YYYY") : "-"}</span> TO DT.{" "}
              <span className="font-mono">{toDate ? toDate.format("DD-MM-YYYY") : "-"}</span>
            </span>
          </div>
          {loadingLoss ? (
            <div className="py-20 text-center">
              <Spin size="large" tip="Loading transit loss..." />
            </div>
          ) : lossRows.length === 0 ? (
            <div className="py-16 text-center">
              <Empty
                description={
                  <div className="text-gray-600 font-medium">
                    No disputed receipts found for{" "}
                    <strong className="text-amber-800">{supplierLabel}</strong> between{" "}
                    {fromDate ? fromDate.format("DD-MM-YYYY") : "-"} and{" "}
                    {toDate ? toDate.format("DD-MM-YYYY") : "-"}.
                  </div>
                }
              />
            </div>
          ) : (
            <Table
              size="small"
              bordered
              rowKey="id"
              pagination={false}
              dataSource={lossRows}
              scroll={{ x: 1650 }}
              columns={[
                { title: "SL.", dataIndex: "sl_no", width: 55, align: "center" },
                { title: "Received On", dataIndex: "stock_received_on", width: 105 },
                {
                  title: "Invoice No",
                  dataIndex: "invoice_no",
                  width: 130,
                  render: (v) => <span className="font-bold text-amber-900">{v || "-"}</span>,
                },
                { title: "Invoice Date", dataIndex: "invoice_date", width: 105 },
                { title: "Supplier", dataIndex: "supplier_name", width: 170 },
                { title: "LR No", dataIndex: "lr_no", width: 110 },
                { title: "Vehicle No", dataIndex: "vehicle_no", width: 110 },
                { title: "Item Name", dataIndex: "item_name", width: 190 },
                { title: "Unit", dataIndex: "unit", width: 65, align: "center" },
                { title: "Invoice Qty", dataIndex: "invoiced_qty", width: 95, align: "right", render: (v) => formatNum(v, 2) },
                { title: "Received Qty", dataIndex: "received_qty", width: 100, align: "right", render: (v) => formatNum(v, 2) },
                {
                  title: "Dispute Qty",
                  dataIndex: "claim_qty",
                  width: 120,
                  align: "right",
                  render: (v, r) => (
                    <span className="font-bold text-red-700">
                      {formatNum(v, 2)} {r.claim_unit || ""}
                    </span>
                  ),
                },
                {
                  title: "Reason",
                  dataIndex: "claim_reason",
                  width: 95,
                  render: (v) => (v ? <Tag color="red">{v}</Tag> : "-"),
                },
                { title: "Rate (₹)", dataIndex: "rate", width: 90, align: "right", render: (v) => formatCurrency(v) },
                {
                  title: "Claim Amount (₹)",
                  dataIndex: "claim_amount",
                  width: 125,
                  align: "right",
                  render: (v) => <span className="font-bold">{formatCurrency(v)}</span>,
                },
                { title: "Narration", dataIndex: "narration", width: 190, render: (v) => v || "-" },
              ]}
              summary={() => (
                <Table.Summary fixed>
                  <Table.Summary.Row style={{ backgroundColor: "#FEE2E2", fontWeight: 900, color: "#991B1B" }}>
                    <Table.Summary.Cell index={0} colSpan={12} align="center">
                      TOTAL ({lossData?.grand_total?.disputes ?? lossRows.length} disputes in{" "}
                      {lossData?.grand_total?.invoices ?? "-"} invoice(s))
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={12} colSpan={2} />
                    <Table.Summary.Cell index={14} align="right">
                      {formatCurrency(lossData?.grand_total?.claim_amount)}
                    </Table.Summary.Cell>
                    <Table.Summary.Cell index={15} />
                  </Table.Summary.Row>
                </Table.Summary>
              )}
            />
          )}
        </Card>
      )}

      <ItemContractDetailsModal
        open={!!zoomItem}
        item={zoomItem}
        filters={{
          as_on_date: toDate ? toDate.format("YYYY-MM-DD") : undefined,
          supplier_name:
            selectedSupplier && selectedSupplier !== ALL_SUPPLIERS ? selectedSupplier : undefined,
        }}
        onClose={() => setZoomItem(null)}
      />
    </div>
  );
}
