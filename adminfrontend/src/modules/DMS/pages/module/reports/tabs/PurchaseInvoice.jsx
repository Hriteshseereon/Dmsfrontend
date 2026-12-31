import React, { useState, useEffect, useCallback } from "react";
import { DatePicker, Button, Select, Spin, Tag, message } from "antd";
import dayjs from "dayjs";
import {
  FilterOutlined,
  SearchOutlined,
  ReloadOutlined,
  DownloadOutlined,
  PrinterOutlined,
  FileExcelOutlined,
} from "@ant-design/icons";
import { getAveragePendingContractReport } from "../../../../../../api/reports";
import { getFYDateRange, getCurrentFinancialYear } from "../../../../../../utils/financialYear";
import { useSelectedFinancialYear } from "../../../../../../utils/financialYearValidation";
import ItemContractDetailsModal from "../ItemContractDetailsModal";

/* ---------------- EMPTY REPORT (shown only until the first answer of the API comes) ---------------- */
const EMPTY_REPORT = {
  company_name: "AUM AGRO ASSOCIATES PRIVATE LIMITED",
  report_title: "AVERAGE PENDING CONTRACT REPORT",
  filter_options: { company_groups: [], vendors: [], flavours: [], depots: [] },
  groups: [],
  grand_total: null,
};

// "All" is a real choice of the four filter lists. Nothing chosen (placeholder "Select") means all as well.
const ALL = "all";
const pickFilter = (value) => (!value || value === ALL ? undefined : value);

// "From dt." always starts on the first day of the financial year (1 April) of the year chosen at the top of the app
const fyStartDate = (fy) =>
  dayjs(getFYDateRange(fy || getCurrentFinancialYear()).start).format("YYYY-MM-DD");

// Item Master status of the items listed: always "active" until another one is chosen
const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "all", label: "All" },
];

const defaultFilters = (fy) => ({
  from_date: fyStartDate(fy),
  as_on_date: dayjs().format("YYYY-MM-DD"),
  company_group: "",
  vendor_id: "",
  flavour: "",
  depot: "",
  status: "active",
});

const DATE_FORMAT = "DD-MM-YYYY"; // as shown everywhere else in the app (the filters are sent as YYYY-MM-DD)

// The "Empty Carton" group (also written "Empty Cartoon") is always the last group, after Group A, B, C, D ...
// The backend sends it last too; this keeps it there when an older backend answers (the other groups keep their order).
const EMPTY_CARTON_RE = /empty\s*cart/i;
const emptyCartonLast = (groups) => {
  const list = Array.isArray(groups) ? groups : [];
  const isCarton = (g) => EMPTY_CARTON_RE.test(g?.group_name || "");
  return [...list.filter((g) => !isCarton(g)), ...list.filter(isCarton)];
};

/* ---------------- COMPONENT ---------------- */
const PurchaseInvoice = () => {
  const selectedFY = useSelectedFinancialYear();
  const [reportData, setReportData] = useState(EMPTY_REPORT);
  const [loading, setLoading] = useState(false);
  const [filterOptions, setFilterOptions] = useState(EMPTY_REPORT.filter_options);

  const [filters, setFilters] = useState(() => defaultFilters(selectedFY));

  // Double click on an item: the purchase / sale contracts of that item. The zoom uses the filters of the report
  // that is on the screen, so it adds up to the number that was clicked.
  const [zoomItem, setZoomItem] = useState(null);
  const [zoomFilters, setZoomFilters] = useState({});

  // The report lists, per item, the quantity of the purchase / sale contracts that is still pending (not yet used in
  // an invoice) as on the selected date - see reports/services/average_pending_contract.py in the backend.
  const fetchReport = useCallback(
    async (appliedFilters = filters) => {
      if (
        appliedFilters.from_date &&
        appliedFilters.as_on_date &&
        appliedFilters.from_date > appliedFilters.as_on_date
      ) {
        message.warning("From date cannot be after the As on date.");
        return;
      }
      setLoading(true);
      try {
        const reportParams = {
          from_date: appliedFilters.from_date || undefined,
          as_on_date: appliedFilters.as_on_date || dayjs().format("YYYY-MM-DD"),
          company_group: pickFilter(appliedFilters.company_group),
          vendor_id: pickFilter(appliedFilters.vendor_id),
          flavour: pickFilter(appliedFilters.flavour),
          depot: pickFilter(appliedFilters.depot),
          status: appliedFilters.status || "active",
        };
        const res = await getAveragePendingContractReport(reportParams);

        // the item zoom has no flavour / status of its own: it is about one item
        const { flavour: _flavour, status: _status, ...zoomParams } = reportParams;
        setZoomFilters(zoomParams);
        setReportData({ ...EMPTY_REPORT, ...res, groups: emptyCartonLast(res?.groups) });
        if (res?.filter_options) {
          setFilterOptions((prev) => ({ ...prev, ...res.filter_options }));
        }
      } catch (err) {
        console.error("Average pending contract report failed:", err);
        message.error(
          err?.response?.data?.detail || err?.response?.data?.message || "Could not load the report. Please try again."
        );
        // never show made-up numbers: an empty report is the honest answer when the API fails
        setReportData((prev) => ({ ...EMPTY_REPORT, company_name: prev.company_name, report_title: prev.report_title }));
      } finally {
        setLoading(false);
      }
    },
    [filters]
  );

  // First load, and again when the financial year at the top is changed: "From dt." = first day of that year
  useEffect(() => {
    const next = { ...filters, from_date: fyStartDate(selectedFY) };
    setFilters(next);
    fetchReport(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFY]);

  const handleReset = () => {
    const defaultState = defaultFilters(selectedFY);
    setFilters(defaultState);
    fetchReport(defaultState);
  };

  /* Helper to format numbers cleanly */
  const formatCell = (val, isTotal = false) => {
    if (val === null || val === undefined || val === "") {
      return isTotal ? "0.000" : "-";
    }
    const num = typeof val === "string" ? parseFloat(val) : val;
    if (isNaN(num)) return val;
    if (num === 0) return isTotal ? "0.000" : "-";
    return typeof val === "string" ? val : num.toFixed(3);
  };

  /* Export Table to CSV */
  const exportToCSV = () => {
    if (!reportData || !reportData.groups) {
      message.info("No report data available to export.");
      return;
    }

    const rows = [];
    rows.push([`"${reportData.company_name || "AUM AGRO ASSOCIATES PRIVATE LIMITED"}"`]);
    rows.push([`"${reportData.report_title || "AVERAGE PENDING CONTRACT REPORT"}"`]);
    const showDate = (value) => (value ? dayjs(value).format(DATE_FORMAT) : "");
    rows.push([`"FROM DT: ${showDate(filters.from_date || reportData.from_date)}"`]);
    rows.push([`"AS ON DT: ${showDate(filters.as_on_date || reportData.as_on_date)}"`]);
    rows.push([`"STATUS: ${(STATUS_OPTIONS.find((o) => o.value === (filters.status || "active")) || {}).label}"`]);
    rows.push([]);

    rows.push([
      "ITEM NAME / FLAVOUR",
      "UNIT",
      "PURCHASE QTY",
      "PURCHASE Wt (Ton)",
      "PURCHASE RATE",
      "SALE QTY",
      "SALE Wt (Ton)",
      "SALE RATE",
      "BALANCE QTY",
      "BALANCE Wt (Ton)",
    ]);

    reportData.groups.forEach((group) => {
      rows.push([`"--- ${group.group_name} ---"`, "", "", "", "", "", "", "", "", ""]);

      (group.items || []).forEach((item) => {
        rows.push([
          `"${item.item_name || ""}"`,
          `"${item.unit || ""}"`,
          item.purchase_souda?.qty || "",
          item.purchase_souda?.wt_ton || "",
          item.purchase_souda?.rate || "",
          item.sale_souda?.qty || "",
          item.sale_souda?.wt_ton || "",
          item.sale_souda?.rate || "",
          item.balance?.qty || "",
          item.balance?.wt_ton || "",
        ]);
      });

      if (group.totals) {
        rows.push([
          `"TOTAL (${group.group_name})"`,
          "",
          group.totals.purchase_souda?.total_qty || "",
          group.totals.purchase_souda?.total_wt_ton || "",
          group.totals.purchase_souda?.rate || "",
          group.totals.sale_souda?.total_qty || "",
          group.totals.sale_souda?.total_wt_ton || "",
          group.totals.sale_souda?.rate || "",
          group.totals.balance?.total_qty || "",
          group.totals.balance?.total_wt_ton || "",
        ]);
      }
    });

    if (reportData.grand_total) {
      rows.push([
        `"GRAND TOTAL"`,
        "",
        reportData.grand_total.purchase_souda?.total_qty || "",
        reportData.grand_total.purchase_souda?.total_wt_ton || "",
        reportData.grand_total.purchase_souda?.rate || "",
        reportData.grand_total.sale_souda?.total_qty || "",
        reportData.grand_total.sale_souda?.total_wt_ton || "",
        reportData.grand_total.sale_souda?.rate || "",
        reportData.grand_total.balance?.total_qty || "",
        reportData.grand_total.balance?.total_wt_ton || "",
      ]);
    }

    const csvContent =
      "data:text/csv;charset=utf-8," + rows.map((e) => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `Average_Pending_Contract_Report_${filters.as_on_date || "today"}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="w-full space-y-4">
      {/* ---------------- TOP BANNER (COMPANY & REPORT TITLE) ---------------- */}
      <div className="bg-amber-100 border border-amber-300 rounded-lg p-3 text-center shadow-sm">
        <h2 className="text-xl sm:text-2xl font-extrabold text-amber-950 tracking-wider uppercase">
          {reportData?.company_name || "AUM AGRO ASSOCIATES PRIVATE LIMITED"}
        </h2>
        <h3 className="text-sm sm:text-base font-bold text-amber-900 tracking-wide uppercase mt-1">
          {reportData?.report_title || "AVERAGE PENDING CONTRACT REPORT"}
        </h3>
      </div>

      {/* ---------------- FILTER BAR ---------------- */}
      <div className="border border-amber-300 rounded-lg p-4 shadow-sm bg-white">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 items-end">
          {/* COMPANY GROUP */}
          <div>
            <label className="block text-xs font-bold text-amber-900 mb-1">
              COMPANY GROUP:
            </label>
            <Select
              value={filters.company_group || undefined}
              onChange={(val) => setFilters({ ...filters, company_group: val || "" })}
              placeholder="Select"
              allowClear
              frequentFirst={false}
              className="w-full border-amber-300 text-sm"
              options={[
                { value: ALL, label: "All" },
                ...(filterOptions?.company_groups || []).map((g) => ({
                  value: g.id || g.name,
                  label: g.name,
                })),
              ]}
            />
          </div>

          {/* COMPANY NAME (SUPPLIER) */}
          <div>
            <label className="block text-xs font-bold text-amber-900 mb-1">
              COMPANY NAME:
            </label>
            <Select
              value={filters.vendor_id || undefined}
              onChange={(val) => setFilters({ ...filters, vendor_id: val || "" })}
              placeholder="Select"
              allowClear
              frequentFirst={false}
              className="w-full border-amber-300 text-sm"
              options={[
                { value: ALL, label: "All" },
                ...(filterOptions?.vendors || []).map((v) => ({
                  value: v.id || v.name,
                  label: v.name,
                })),
              ]}
            />
          </div>

          {/* FLAVOUR */}
          <div>
            <label className="block text-xs font-bold text-amber-900 mb-1">
              FLAVOUR:
            </label>
            <Select
              value={filters.flavour || undefined}
              onChange={(val) => setFilters({ ...filters, flavour: val || "" })}
              placeholder="Select"
              allowClear
              frequentFirst={false}
              className="w-full border-amber-300 text-sm"
              options={[
                { value: ALL, label: "All" },
                ...(filterOptions?.flavours || []).map((f) => ({
                  value: f.name || f.id,
                  label: f.name,
                })),
              ]}
            />
          </div>

          {/* DEPOT */}
          <div>
            <label className="block text-xs font-bold text-amber-900 mb-1">
              DEPOT:
            </label>
            <Select
              value={filters.depot || undefined}
              onChange={(val) => setFilters({ ...filters, depot: val || "" })}
              placeholder="Select"
              allowClear
              frequentFirst={false}
              className="w-full border-amber-300 text-sm"
              options={[
                { value: ALL, label: "All" },
                ...(filterOptions?.depots || []).map((d) => ({
                  value: d.id || d.name,
                  label: d.name,
                })),
              ]}
            />
          </div>

          {/* STATUS (Item Master status of the items) */}
          <div>
            <label className="block text-xs font-bold text-amber-900 mb-1">
              STATUS:
            </label>
            <Select
              value={filters.status || "active"}
              onChange={(val) => setFilters({ ...filters, status: val || "active" })}
              frequentFirst={false}
              className="w-full border-amber-300 text-sm"
              options={STATUS_OPTIONS}
            />
          </div>

          {/* FROM DT. (starts on the first day of the financial year) */}
          <div>
            <label className="block text-xs font-bold text-amber-900 mb-1">
              FROM DT.:
            </label>
            <DatePicker
              value={filters.from_date ? dayjs(filters.from_date) : null}
              onChange={(date) =>
                setFilters({ ...filters, from_date: date ? date.format("YYYY-MM-DD") : "" })
              }
              disabledDate={(d) =>
                !!d && !!filters.as_on_date && d.isAfter(dayjs(filters.as_on_date), "day")
              }
              format={DATE_FORMAT}
              allowClear={false}
              className="w-full border-amber-400 text-sm"
            />
          </div>

          {/* AS ON DT. */}
          <div>
            <label className="block text-xs font-bold text-amber-900 mb-1">
              AS ON DT.:
            </label>
            <DatePicker
              value={filters.as_on_date ? dayjs(filters.as_on_date) : null}
              onChange={(date) =>
                setFilters({ ...filters, as_on_date: date ? date.format("YYYY-MM-DD") : "" })
              }
              disabledDate={(d) =>
                !!d && !!filters.from_date && d.isBefore(dayjs(filters.from_date), "day")
              }
              format={DATE_FORMAT}
              allowClear={false}
              className="w-full border-amber-400 text-sm"
            />
          </div>
        </div>

        {/* Buttons Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-amber-100">
          <div className="flex items-center gap-2">
            <Button
              type="primary"
              icon={<SearchOutlined />}
              onClick={() => fetchReport()}
              loading={loading}
              className="bg-amber-600! hover:bg-amber-500! active:bg-amber-700! text-white! font-medium rounded-md shadow-sm"
            >
              Apply Filters
            </Button>
            <Button
              icon={<ReloadOutlined />}
              onClick={handleReset}
              className="border-amber-400! text-amber-800! hover:bg-amber-50! rounded-md"
            >
              Reset
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              icon={<FileExcelOutlined />}
              onClick={exportToCSV}
              className="border-amber-400! text-amber-800! hover:bg-amber-50! rounded-md"
            >
              Export CSV
            </Button>
            <Button
              icon={<PrinterOutlined />}
              onClick={() => window.print()}
              className="border-amber-400! text-amber-800! hover:bg-amber-50! rounded-md"
            >
              Print
            </Button>
          </div>
        </div>
      </div>

      {/* ---------------- REPORT TABLE ---------------- */}
      <Spin spinning={loading} tip="Loading report data...">
        <div className="border border-amber-300 rounded-lg shadow-sm bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs sm:text-sm min-w-[1050px]">
              {/* Table Header */}
              <thead>
                <tr className="bg-amber-200 text-amber-950 font-bold border-b border-amber-300">
                  <th
                    rowSpan={2}
                    className="border border-amber-300 p-2.5 text-left uppercase whitespace-nowrap min-w-[280px]"
                  >
                    ITEM NAME / FLAVOUR
                  </th>
                  <th
                    rowSpan={2}
                    className="border border-amber-300 p-2.5 text-center uppercase whitespace-nowrap min-w-[70px]"
                  >
                    UNIT
                  </th>
                  <th
                    colSpan={3}
                    className="border border-amber-300 p-2 text-center uppercase whitespace-nowrap bg-amber-100 text-amber-900"
                  >
                    AVERAGE PURCHASE SOUDA
                  </th>
                  <th
                    colSpan={3}
                    className="border border-amber-300 p-2 text-center uppercase whitespace-nowrap bg-amber-100 text-amber-900"
                  >
                    AVERAGE SALE SOUDA
                  </th>
                  <th
                    colSpan={2}
                    className="border border-amber-300 p-2 text-center uppercase whitespace-nowrap bg-amber-200 text-amber-950"
                  >
                    BALANCE
                  </th>
                </tr>
                <tr className="bg-amber-100/70 text-amber-900 font-semibold border-b border-amber-300 text-xs">
                  <th className="border border-amber-300 p-1.5 text-right whitespace-nowrap min-w-[85px]">
                    QTY
                  </th>
                  <th className="border border-amber-300 p-1.5 text-right whitespace-nowrap min-w-[85px]">
                    Wt (Ton)
                  </th>
                  <th className="border border-amber-300 p-1.5 text-right whitespace-nowrap min-w-[80px]">
                    RATE
                  </th>
                  <th className="border border-amber-300 p-1.5 text-right whitespace-nowrap min-w-[85px]">
                    QTY
                  </th>
                  <th className="border border-amber-300 p-1.5 text-right whitespace-nowrap min-w-[85px]">
                    Wt (Ton)
                  </th>
                  <th className="border border-amber-300 p-1.5 text-right whitespace-nowrap min-w-[80px]">
                    RATE
                  </th>
                  <th className="border border-amber-300 p-1.5 text-right whitespace-nowrap min-w-[85px] bg-amber-100 text-amber-950 font-bold">
                    QTY
                  </th>
                  <th className="border border-amber-300 p-1.5 text-right whitespace-nowrap min-w-[85px] bg-amber-100 text-amber-950 font-bold">
                    Wt (Ton)
                  </th>
                </tr>
              </thead>

              {/* Table Body */}
              <tbody>
                {reportData?.groups && reportData.groups.length > 0 ? (
                  reportData.groups.map((group, gIdx) => (
                    <React.Fragment key={group.group_name || gIdx}>
                      {/* Flavour / Group Header Row (Styled cleanly like the template) */}
                      <tr className="bg-[#d5ebd0] font-bold text-center border-t border-b border-amber-300">
                        <td
                          colSpan={10}
                          className="border border-amber-300 py-1.5 px-3 text-[#22543d] font-extrabold uppercase tracking-wider text-xs sm:text-sm text-center"
                        >
                          {group.group_name}
                        </td>
                      </tr>

                      {/* Items Under This Group */}
                      {(group.items || []).map((item, itemIdx) => (
                        <tr
                          key={item.row_key || `${item.product_id || gIdx}-${item.unit || ""}-${itemIdx}`}
                          className="hover:bg-amber-50/70 transition-colors cursor-pointer select-none"
                          title="Double click to see the purchase / sale contracts of this item"
                          onDoubleClick={() => item.product_id && setZoomItem(item)}
                        >
                          <td className="border border-amber-200/80 p-1.5 px-2.5 text-left text-gray-800 font-medium">
                            {item.item_name}
                            {item.is_active === false && (
                              <Tag color="default" className="ml-2 align-middle">
                                Inactive
                              </Tag>
                            )}
                          </td>
                          <td className="border border-amber-200/80 p-1.5 text-center text-gray-600 font-medium">
                            {item.unit}
                          </td>
                          <td className="border border-amber-200/80 p-1.5 text-right text-gray-800 font-mono">
                            {formatCell(item.purchase_souda?.qty)}
                          </td>
                          <td className="border border-amber-200/80 p-1.5 text-right text-gray-800 font-mono">
                            {formatCell(item.purchase_souda?.wt_ton)}
                          </td>
                          <td className="border border-amber-200/80 p-1.5 text-right text-gray-800 font-mono">
                            {formatCell(item.purchase_souda?.rate)}
                          </td>
                          <td className="border border-amber-200/80 p-1.5 text-right text-gray-800 font-mono">
                            {formatCell(item.sale_souda?.qty)}
                          </td>
                          <td className="border border-amber-200/80 p-1.5 text-right text-gray-800 font-mono">
                            {formatCell(item.sale_souda?.wt_ton)}
                          </td>
                          <td className="border border-amber-200/80 p-1.5 text-right text-gray-800 font-mono">
                            {formatCell(item.sale_souda?.rate)}
                          </td>
                          <td className="border border-amber-200/80 p-1.5 text-right font-bold text-amber-950 font-mono bg-amber-50/30">
                            {formatCell(item.balance?.qty)}
                          </td>
                          <td className="border border-amber-200/80 p-1.5 text-right font-bold text-amber-950 font-mono bg-amber-50/30">
                            {formatCell(item.balance?.wt_ton)}
                          </td>
                        </tr>
                      ))}

                      {/* Group Total Row */}
                      {group.totals && (
                        <tr className="bg-[#fde2cb] font-bold border-t border-b border-amber-300">
                          <td
                            colSpan={2}
                            className="border border-amber-300 p-1.5 text-center text-amber-950 font-extrabold uppercase"
                          >
                            TOTAL
                          </td>
                          <td className="border border-amber-300 p-1.5 text-right text-amber-950 font-mono font-bold">
                            {formatCell(group.totals.purchase_souda?.total_qty, true)}
                          </td>
                          <td className="border border-amber-300 p-1.5 text-right text-amber-950 font-mono font-bold">
                            {formatCell(group.totals.purchase_souda?.total_wt_ton, true)}
                          </td>
                          <td className="border border-amber-300 p-1.5 text-right text-amber-950 font-mono font-bold">
                            {formatCell(group.totals.purchase_souda?.rate, true)}
                          </td>
                          <td className="border border-amber-300 p-1.5 text-right text-amber-950 font-mono font-bold">
                            {formatCell(group.totals.sale_souda?.total_qty, true)}
                          </td>
                          <td className="border border-amber-300 p-1.5 text-right text-amber-950 font-mono font-bold">
                            {formatCell(group.totals.sale_souda?.total_wt_ton, true)}
                          </td>
                          <td className="border border-amber-300 p-1.5 text-right text-amber-950 font-mono font-bold">
                            {formatCell(group.totals.sale_souda?.rate, true)}
                          </td>
                          <td className="border border-amber-300 p-1.5 text-right text-amber-950 font-mono font-extrabold bg-amber-100/50">
                            {formatCell(group.totals.balance?.total_qty, true)}
                          </td>
                          <td className="border border-amber-300 p-1.5 text-right text-amber-950 font-mono font-extrabold bg-amber-100/50">
                            {formatCell(group.totals.balance?.total_wt_ton, true)}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={10}
                      className="text-center py-8 text-amber-800 font-medium"
                    >
                      No pending contract quantity for the selected filters.
                    </td>
                  </tr>
                )}

                {/* Grand Total Row */}
                {reportData?.grand_total && (
                  <tr className="bg-amber-200 text-amber-950 font-extrabold border-t-2 border-b-2 border-amber-400 text-xs sm:text-sm">
                    <td
                      colSpan={2}
                      className="border border-amber-400 p-2 text-center uppercase font-black tracking-wide"
                    >
                      GRAND TOTAL
                    </td>
                    <td className="border border-amber-400 p-2 text-right font-mono font-bold">
                      {formatCell(reportData.grand_total.purchase_souda?.total_qty, true)}
                    </td>
                    <td className="border border-amber-400 p-2 text-right font-mono font-bold">
                      {formatCell(reportData.grand_total.purchase_souda?.total_wt_ton, true)}
                    </td>
                    <td className="border border-amber-400 p-2 text-right font-mono font-bold">
                      {formatCell(reportData.grand_total.purchase_souda?.rate, true)}
                    </td>
                    <td className="border border-amber-400 p-2 text-right font-mono font-bold">
                      {formatCell(reportData.grand_total.sale_souda?.total_qty, true)}
                    </td>
                    <td className="border border-amber-400 p-2 text-right font-mono font-bold">
                      {formatCell(reportData.grand_total.sale_souda?.total_wt_ton, true)}
                    </td>
                    <td className="border border-amber-400 p-2 text-right font-mono font-bold">
                      {formatCell(reportData.grand_total.sale_souda?.rate, true)}
                    </td>
                    <td className="border border-amber-400 p-2 text-right font-mono font-black bg-amber-300/40">
                      {formatCell(reportData.grand_total.balance?.total_qty, true)}
                    </td>
                    <td className="border border-amber-400 p-2 text-right font-mono font-black bg-amber-300/40">
                      {formatCell(reportData.grand_total.balance?.total_wt_ton, true)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Spin>

      <ItemContractDetailsModal
        open={!!zoomItem}
        item={zoomItem}
        filters={zoomFilters}
        onClose={() => setZoomItem(null)}
      />
    </div>
  );
};

export default PurchaseInvoice;
