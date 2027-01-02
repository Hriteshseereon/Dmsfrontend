import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Table,
  Input,
  Button,
  Modal,
  Form,
  Select,
  InputNumber,
  Row,
  Col,
  Card,
  Typography,
  Tag,
  Divider,
  Space,
  Tooltip,
  message,
  Badge,
} from "antd";
import {
  SearchOutlined,
  DownloadOutlined,
  EyeOutlined,
  CheckCircleOutlined,
  EditOutlined,
  ReloadOutlined,
  CarOutlined,
  ShopOutlined,
  InboxOutlined,
  ExclamationCircleOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";

import { exportToExcel } from "../../../../../utils/exportToExcel";
import {
  getStockInTransit,
  getVehicleInvoices,
  getDepoDetails,
  createStockInTransit,
  updateStockInTransit,
  deleteStockInTransit,
  getPurchaseInvoices,
} from "../../../../../api/purchase";
import { getInvoices as getSaleInvoicesStrict } from "../../../../../api/sales";
import { getProducts } from "../../../../../api/product";
import {
  createFinancialYearDisabledDate,
  useSelectedFinancialYear,
} from "../../../../../utils/financialYearValidation";
import AppDatePicker from "../../../../../components/AppDatePicker";

dayjs.extend(customParseFormat);

const { Option } = Select;
const { Text } = Typography;
const { TextArea } = Input;

const CLAIM_REASONS = ["None", "Shortage", "Leakage", "Damage", "Others"];

const RECEIVED_AT_OPTIONS = [
  { label: "Direct Transit Sale", value: "direct" },
  { label: "Depot (Branch)", value: "depo" },
  // { label: "Both (Split Direct & Depot)", value: "both" },
];

// What the "Direct Receiving Place" shows when no place is typed (it used to be "Direct")
const DIRECT_TRANSIT_PLACE = "Direct Transit Sale";
// "Direct" (old receipts), "Direct Transit Sale" or nothing: not the name of a real place
const isGenericPlace = (p) =>
  /^direct( transit sale)?$/i.test(String(p || "").trim()) ||
  !String(p || "").trim();

const FALLBACK_DEPOS = [
  { id: "depo-1", name: "Bhubaneswar Depo", code: "BBS-01" },
  { id: "depo-2", name: "Cuttack Depo", code: "CTC-01" },
  { id: "depo-3", name: "Sambalpur Depo", code: "SBP-01" },
  { id: "depo-4", name: "Rourkela Depo", code: "RKL-01" },
  { id: "depo-5", name: "Balasore Depo", code: "BLS-01" },
  { id: "depo-6", name: "Berhampur Depo", code: "BAM-01" },
  { id: "depo-7", name: "Jajpur Depo", code: "JJP-01" },
  { id: "depo-8", name: "Angul Depo", code: "ANG-01" },
];

const parseApiDate = (value) => {
  if (!value) return null;

  let d = dayjs(value, "DD-MM-YYYY", true);
  if (d.isValid()) return d;

  d = dayjs(value, "DD-MM-YYYY HH:mm:ss", true);
  if (d.isValid()) return d;

  d = dayjs(value, "YYYY-MM-DD", true);
  if (d.isValid()) return d;

  d = dayjs(value);
  return d.isValid() ? d : null;
};

const fmtDate = (d) => {
  const parsed = parseApiDate(d);
  return parsed ? parsed.format("DD-MM-YYYY") : "-";
};

const firstFilled = (values) =>
  values.find(
    (v) => v !== undefined && v !== null && String(v).trim() !== "",
  ) || "";

const earliest = (dates) =>
  dates.length ? dates.reduce((a, b) => (a.isBefore(b) ? a : b)) : null;
const latest = (dates) =>
  dates.length ? dates.reduce((a, b) => (a.isAfter(b) ? a : b)) : null;

// The In-Transit API sends no dispatch place / gross weight / creation date, so these come from the
// purchase invoice list (matched by invoice id) and are added to the vehicle row.
// In-transit days = days since the (earliest) Invoice Date of the purchase invoice; once every invoice of the vehicle
// is received the count stops at the last receiving date.
const addInvoiceDetailsToVehicle = (vehicle, invoiceById) => {
  const invoices = vehicle.invoices || [];
  const metas = invoices.map(
    (inv) => invoiceById.get(String(inv.purchase_invoice_id)) || {},
  );

  const startDates = invoices
    .map(
      (inv, i) =>
        parseApiDate(inv.invoice_date) ||
        parseApiDate(metas[i].invoice_date) ||
        parseApiDate(metas[i].created_at),
    )
    .filter(Boolean);
  const start = earliest(startDates);

  // Receiving date of the vehicle: the last date any of its invoices was received on
  const receivedInvoices = invoices.filter((inv) => inv.status === "Received");
  const receivedDates = receivedInvoices
    .map((inv) => parseApiDate(inv.stock_received_on))
    .filter(Boolean);
  const receivedOn = latest(receivedDates);

  let end = dayjs();
  if (vehicle.status === "Received") {
    end = receivedOn || end;
  }

  return {
    ...vehicle,
    received_on: receivedOn ? receivedOn.format("DD-MM-YYYY") : "",
    received_count: receivedInvoices.length,
    dispatch_from: firstFilled(metas.map((m) => m.dispatch_from)),
    dispatch_to: firstFilled(metas.map((m) => m.ship_to || m.dispatch_to)),
    gross_weight: metas.reduce(
      (sum, m) => sum + Number(m.total_gross_weight || 0),
      0,
    ),
    in_transit_days: start
      ? Math.max(0, end.startOf("day").diff(start.startOf("day"), "day"))
      : null,
  };
};

const normalizeVehicleNo = (v) =>
  String(v || "")
    .replace(/[^a-z0-9]/gi, "")
    .toUpperCase();

export default function StockInTransit() {
  const [rawData, setRawData] = useState([]);
  const [vehicleList, setVehicleList] = useState([]);
  const [productsList, setProductsList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState("Intransit");

  const [deposList, setDeposList] = useState([]);

  // Step 2: Vehicle Invoices Drill-down Modal State
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState(null);
  const [loadingVehicleInvoices, setLoadingVehicleInvoices] = useState(false);
  const [selectedInvoiceRowKeys, setSelectedInvoiceRowKeys] = useState([]);
  const [batchReceiving, setBatchReceiving] = useState(false);
  // Batch Receive asks for one receiving date first; every selected invoice is received on that date
  const [batchDateOpen, setBatchDateOpen] = useState(false);
  const [batchReceiveDate, setBatchReceiveDate] = useState(null);
  // Batch Receive also asks To Be Received At and the place / depot (like the single Receive form)
  const [batchReceivedAt, setBatchReceivedAt] = useState("direct");
  const [batchPlace, setBatchPlace] = useState(DIRECT_TRANSIT_PLACE);
  const [batchDepo, setBatchDepo] = useState(null);
  const [batchAtOpen, setBatchAtOpen] = useState(false);
  const [batchDepoOpen, setBatchDepoOpen] = useState(false);
  const batchDateRef = useRef(null);
  const batchAtRef = useRef(null);
  const batchPlaceRef = useRef(null);
  const batchDepoRef = useRef(null);
  const [revertingInvoiceId, setRevertingInvoiceId] = useState(null);

  // Step 3: Stock Receiving Modal State (Per Invoice)
  const [receiveModalOpen, setReceiveModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [toReceiveAtValue, setToReceiveAtValue] = useState("direct");

  // Keyboard flow of the receive form: the cursor starts on Stock Received On as soon as the form
  // opens -> To Be Received At (list opens) -> Depot / Branch (list opens, only for Depot) ->
  // "Mark Invoice as Received" button
  const receivedOnRef = useRef(null);
  const receivedAtSelectRef = useRef(null);
  const depoSelectRef = useRef(null);
  const markReceivedBtnRef = useRef(null);
  const [receivedAtOpen, setReceivedAtOpen] = useState(false);
  const [depoOpen, setDepoOpen] = useState(false);
  const focusMarkReceivedButton = () =>
    setTimeout(() => markReceivedBtnRef.current?.focus(), 80);
  const [form] = Form.useForm();

  // View Details Modal State
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [viewInvoice, setViewInvoice] = useState(null);

  const selectedFY = useSelectedFinancialYear();

  useEffect(() => {
    fetchTransitData();
    fetchProductsList();
    fetchDeposList();
  }, [selectedFY]);

  const fetchDeposList = async () => {
    try {
      const res = await getDepoDetails();
      const rawList = Array.isArray(res)
        ? res
        : Array.isArray(res?.data)
          ? res.data
          : Array.isArray(res?.results)
            ? res.results
            : Array.isArray(res?.data?.results)
              ? res.data.results
              : [];

      const normalizedList = rawList
        .map((d, index) => {
          if (typeof d === "string") {
            return { id: d, name: d, short_name: "" };
          }
          const name =
            d.name ||
            d.depot_name ||
            d.branch_name ||
            d.depo_name ||
            d.title ||
            d.depot?.name ||
            d.branch?.name ||
            "";
          const shortName =
            d.short_name ||
            d.branch_short_name ||
            d.depot_short_name ||
            d.code ||
            d.depot?.short_name ||
            d.branch?.short_name ||
            "";
          const id =
            d.id ||
            d.branch_id ||
            d.depot_id ||
            d.depo_id ||
            d.pk ||
            name ||
            `depo_${index}`;
          return {
            ...d,
            id,
            name,
            short_name: shortName,
          };
        })
        .filter((d) => Boolean(d.name));

      setDeposList(normalizedList);
    } catch (err) {
      console.warn("Could not load depo/branches list:", err);
    }
  };

  const fetchProductsList = async () => {
    try {
      const res = await getProducts();
      const list = Array.isArray(res) ? res : res?.data || res?.results || [];
      setProductsList(list);
    } catch (err) {
      console.warn("Could not load products master for unit conversions:", err);
    }
  };

  // 1. Fetch Aggregated Supplier & Vehicle Data
  const fetchTransitData = async () => {
    try {
      setLoading(true);
      const [res, invoicesRes] = await Promise.all([
        getStockInTransit(),
        // only adds extra columns, so a failure here must not break the screen
        getPurchaseInvoices({}).catch(() => []),
      ]);
      const list = Array.isArray(res) ? res : res?.data || [];
      const purchaseInvoices = Array.isArray(invoicesRes)
        ? invoicesRes
        : invoicesRes?.data || invoicesRes?.results || [];
      const invoiceById = new Map(
        purchaseInvoices.map((inv) => [String(inv.id), inv]),
      );
      setRawData(list);

      // Process hierarchical or flat response into unified Vehicle rows (grouped by vehicle_no + lr_no)
      const processedVehicles = [];

      list.forEach((supplier, sIdx) => {
        const supplierName =
          supplier.supplier_name || supplier.vendor_name || "";
        const vendorId = supplier.vendor_id;
        const place = supplier.place || "";

        if (Array.isArray(supplier.vehicles) && supplier.vehicles.length > 0) {
          // Standard hierarchical format from endpoint 1
          supplier.vehicles.forEach((veh, vIdx) => {
            const vehicleKey = `${supplierName}_${veh.vehicle_no || "V"}_${veh.lr_no || "LR"}_${sIdx}_${vIdx}`;

            // Calculate invoices and status if not given
            const invoices = (veh.invoices || []).map((inv, iIdx) => {
              const invStatus =
                inv.status || (inv.stock_received_on ? "Received" : "Pending");
              return {
                ...inv,
                status: invStatus,
                items: (inv.items || []).map((item, itIdx) => ({
                  ...item,
                  id:
                    item.purchase_invoice_item_id ||
                    item.item_id ||
                    item.id ||
                    `item_${iIdx}_${itIdx}`,
                  purchase_invoice_item_id:
                    item.purchase_invoice_item_id || item.item_id || item.id,
                  invoiced_qty: Number(item.invoiced_qty || item.qty || 0),
                  rate: Number(item.rate || 0),
                  direct_qty:
                    item.direct_qty !== "" && item.direct_qty !== undefined
                      ? Number(item.direct_qty)
                      : null,
                  depo_qty:
                    item.depo_qty !== "" && item.depo_qty !== undefined
                      ? Number(item.depo_qty)
                      : null,
                  claim_qty: Number(item.claim_qty || 0),
                  claim_amount: Number(item.claim_amount || 0),
                  claim_unit: item.claim_unit || item.unit,
                  claim_rate:
                    item.claim_rate !== undefined && item.claim_rate !== null
                      ? Number(item.claim_rate)
                      : null,
                  claim_reason: item.claim_reason || "None",
                  narration: item.narration || "",
                })),
              };
            });

            // Derive outer vehicle status from its invoices
            const allReceived =
              invoices.length > 0 &&
              invoices.every((i) => i.status === "Received");
            const anyReceived = invoices.some((i) => i.status === "Received");
            const derivedStatus =
              veh.status ||
              (allReceived
                ? "Received"
                : anyReceived
                  ? "Partially Received"
                  : "Intransit");

            processedVehicles.push({
              key: vehicleKey,
              supplier_name: supplierName,
              vendor_id: vendorId,
              place: veh.place || place,
              vehicle_no: veh.vehicle_no || "-",
              lr_no: veh.lr_no || "-",
              lr_date: veh.lr_date,
              transport_name: veh.transport_name || "-",
              total_qty: Number(veh.total_qty || 0),
              total_amount: Number(veh.total_amount || 0),
              total_amount_display: veh.total_amount_display,
              invoices_count: veh.invoices_count || invoices.length,
              status: derivedStatus,
              invoices: invoices,
            });
          });
        } else if (
          supplier.vehicle_no ||
          supplier.purchase_invoice_id ||
          supplier.invoice_no
        ) {
          // Flat invoice item fallback: group by vehicle_no + lr_no
          const vehicleNo = supplier.vehicle_no || "-";
          const lrNo = supplier.lr_no || "-";
          const vehicleKey = `${supplierName}_${vehicleNo}_${lrNo}`;

          const existing = processedVehicles.find((v) => v.key === vehicleKey);

          const invoiceObj = {
            purchase_invoice_id: supplier.purchase_invoice_id,
            invoice_no:
              supplier.invoice_no || supplier.purchase_invoice_number || "-",
            invoice_date: supplier.invoice_date,
            invoice_amount: Number(
              supplier.invoice_amount || supplier.total_amount || 0,
            ),
            total_qty: Number(supplier.total_qty || supplier.invoiced_qty || 0),
            ewaybill_no: supplier.ewaybill_no || "-",
            ewaybill_date: supplier.ewaybill_date,
            transit_days: supplier.transit_days ?? "",
            stock_received_on: supplier.stock_received_on || "",
            to_be_received_at: supplier.to_be_received_at || "",
            received_place: supplier.received_place || supplier.place || "",
            depo_id: supplier.depo_id || supplier.depo,
            depo_name: supplier.depo_name || "",
            status:
              supplier.status ||
              (supplier.stock_received_on ? "Received" : "Pending"),
            items: Array.isArray(supplier.items)
              ? supplier.items
              : [
                  {
                    id:
                      supplier.purchase_invoice_item_id ||
                      supplier.item_id ||
                      "item_0",
                    purchase_invoice_item_id:
                      supplier.purchase_invoice_item_id || supplier.item_id,
                    item_name:
                      supplier.item_name || supplier.product_name || "-",
                    item_code: supplier.item_code || "",
                    unit: supplier.unit || "TIN",
                    invoiced_qty: Number(
                      supplier.invoiced_qty || supplier.qty || 0,
                    ),
                    rate: Number(supplier.rate || 0),
                    claim_reason: supplier.claim_reason || "None",
                    claim_qty: Number(supplier.claim_qty || 0),
                    claim_amount: Number(supplier.claim_amount || 0),
                    direct_qty: supplier.direct_qty,
                    depo_qty: supplier.depo_qty,
                    narration: supplier.narration || "",
                    status: supplier.status || "Pending",
                  },
                ],
          };

          if (existing) {
            existing.invoices.push(invoiceObj);
            existing.total_qty += Number(supplier.invoiced_qty || 0);
            existing.total_amount += Number(supplier.invoice_amount || 0);
            existing.invoices_count = existing.invoices.length;

            const allRec = existing.invoices.every(
              (i) => i.status === "Received",
            );
            const anyRec = existing.invoices.some(
              (i) => i.status === "Received",
            );
            existing.status = allRec
              ? "Received"
              : anyRec
                ? "Partially Received"
                : "Intransit";
          } else {
            processedVehicles.push({
              key: vehicleKey,
              supplier_name: supplierName,
              vendor_id: vendorId,
              place: place,
              vehicle_no: vehicleNo,
              lr_no: lrNo,
              lr_date: supplier.lr_date,
              transport_name: supplier.transport_name || "-",
              total_qty: Number(
                supplier.total_qty || supplier.invoiced_qty || 0,
              ),
              total_amount: Number(
                supplier.invoice_amount || supplier.total_amount || 0,
              ),
              invoices_count: 1,
              status:
                supplier.status ||
                (supplier.stock_received_on ? "Received" : "Intransit"),
              invoices: [invoiceObj],
            });
          }
        }
      });

      setVehicleList(
        processedVehicles.map((v) =>
          addInvoiceDetailsToVehicle(v, invoiceById),
        ),
      );
    } catch (error) {
      console.error("Error loading stock in transit vehicles:", error);
      message.error("Failed to load Stock In Transit vehicles list");
    } finally {
      setLoading(false);
    }
  };

  // Step 2: Open Vehicle Invoices Modal on Vehicle Click
  const handleOpenVehicleModal = async (vehicleRecord) => {
    setSelectedVehicle(vehicleRecord);
    setSelectedInvoiceRowKeys([]);
    setVehicleModalOpen(true);

    // If needed, fetch fresh vehicle-invoices specifically from backend
    if (
      vehicleRecord.vehicle_no &&
      vehicleRecord.lr_no &&
      vehicleRecord.vehicle_no !== "-"
    ) {
      try {
        setLoadingVehicleInvoices(true);
        const res = await getVehicleInvoices(
          vehicleRecord.vehicle_no,
          vehicleRecord.lr_no,
        );
        if (res && res.invoices) {
          const freshInvoices = res.invoices.map((inv) => ({
            ...inv,
            status:
              inv.status || (inv.stock_received_on ? "Received" : "Pending"),
          }));
          setSelectedVehicle((prev) => ({
            ...prev,
            ...res,
            invoices: freshInvoices,
            status: res.vehicle_status || res.status || prev.status,
          }));
        }
      } catch (err) {
        console.warn(
          "Could not fetch fresh vehicle invoices, using cached:",
          err,
        );
      } finally {
        setLoadingVehicleInvoices(false);
      }
    }
  };

  // The selected invoices of the open vehicle that are not received yet
  const getBatchInvoicesToReceive = () =>
    (selectedVehicle?.invoices || []).filter(
      (inv) =>
        selectedInvoiceRowKeys.includes(
          inv.purchase_invoice_id || inv.invoice_no,
        ) && inv.status !== "Received",
    );

  // "Batch Receive Selected" button: ask for the receiving date first (today is pre-filled)
  const openBatchReceiveDate = () => {
    if (!selectedInvoiceRowKeys.length || !selectedVehicle) return;
    if (!getBatchInvoicesToReceive().length) {
      message.warning("Selected invoices are already marked as received.");
      return;
    }
    setBatchReceiveDate(dayjs());
    setBatchReceivedAt("direct");
    setBatchPlace(DIRECT_TRANSIT_PLACE);
    setBatchDepo(null);
    setBatchAtOpen(false);
    setBatchDepoOpen(false);
    setBatchDateOpen(true);
  };

  // The batch can be received once a date is given, and a depot when "Depot (Branch)" is chosen
  const batchReady =
    !!batchReceiveDate && (batchReceivedAt === "depo" ? !!batchDepo : true);

  // Latest invoice date among the invoices being batch received (a receiving date before it is suspicious)
  const batchLatestInvoiceDate = (() => {
    const dates = getBatchInvoicesToReceive()
      .map((inv) => parseApiDate(inv.invoice_date))
      .filter(Boolean);
    return latest(dates);
  })();

  // Batch Receive all selected invoices without claims (Direct delivery), all on the chosen date
  const handleBatchReceiveInvoices = async (receiveDate) => {
    if (!selectedInvoiceRowKeys.length || !selectedVehicle) return;
    if (!receiveDate) {
      message.warning("Select the receiving date.");
      return;
    }

    const invoicesToReceive = getBatchInvoicesToReceive();

    if (!invoicesToReceive.length) {
      message.warning("Selected invoices are already marked as received.");
      setBatchDateOpen(false);
      return;
    }

    const toDepo = batchReceivedAt === "depo";
    if (toDepo && !batchDepo) {
      message.warning("Select the Depot / Branch.");
      return;
    }

    try {
      setBatchReceiving(true);
      const todayStr = dayjs(receiveDate).format("YYYY-MM-DD");
      const placeText = String(batchPlace || "").trim() || DIRECT_TRANSIT_PLACE;

      let successCount = 0;
      for (const inv of invoicesToReceive) {
        const invDate = inv.invoice_date
          ? parseApiDate(inv.invoice_date)
          : null;
        const transitDays = invDate
          ? Math.max(
              0,
              dayjs(receiveDate)
                .startOf("day")
                .diff(invDate.startOf("day"), "day"),
            )
          : 0;

        const formattedItems = (inv.items || []).map((item) => {
          const invQty = Number(item.invoiced_qty || item.qty || 0);
          const rate = Number(item.rate || 0);
          return {
            purchase_invoice_item_id:
              item.purchase_invoice_item_id || item.item_id || item.id,
            direct_qty: toDepo ? "0.00" : String(invQty.toFixed(2)),
            depo_qty: toDepo ? String(invQty.toFixed(2)) : "0.00",
            claim_reason: "None",
            claim_unit: item.unit || "TIN",
            claim_rate: String(rate.toFixed(2)),
            claim_qty: "0.00",
            claim_amount: "0.00",
            narration: "Batch received (No Claim)",
            status: "Received",
          };
        });

        const payload = {
          purchase_invoice_id: inv.purchase_invoice_id || inv.id,
          stock_received_on: todayStr,
          transit_days: transitDays,
          to_be_received_at: toDepo ? "depo" : "direct",
          received_place: toDepo ? null : placeText,
          depo: toDepo ? batchDepo : null,
          depo_name: toDepo ? batchDepo : null,
          status: "Received",
          items: formattedItems,
        };

        try {
          const saved = await createStockInTransit(payload);
          // empty "data" = the server accepted no item, so the invoice is NOT received
          if (saved && Array.isArray(saved.data) && saved.data.length === 0) {
            console.error("Nothing saved for invoice " + inv.invoice_no, saved);
          } else {
            successCount++;
          }
        } catch (itemErr) {
          console.error("Failed receiving invoice " + inv.invoice_no, itemErr);
        }
      }

      if (successCount === invoicesToReceive.length) {
        message.success(
          `Successfully batch received ${successCount} invoice(s)!`,
        );
      } else {
        message.warning(
          `Received ${successCount} of ${invoicesToReceive.length} invoice(s). The rest were not saved, please check and try again.`,
        );
      }
      setBatchDateOpen(false);
      setSelectedInvoiceRowKeys([]);
      if (selectedVehicle) {
        await handleOpenVehicleModal(selectedVehicle);
      }
      fetchTransitData();
    } catch (err) {
      console.error("Batch receive failed:", err);
      message.error("Failed to batch receive some invoices.");
    } finally {
      setBatchReceiving(false);
    }
  };

  // Helper to determine Base, Lower, Upper units & rates for an item
  const getItemUnitOptions = (item, products = []) => {
    const matchedProduct = (Array.isArray(products) ? products : []).find(
      (p) =>
        (item.product_id && String(p.id) === String(item.product_id)) ||
        (item.product && String(p.id) === String(item.product)) ||
        (p.name &&
          item.item_name &&
          String(p.name).trim().toLowerCase() ===
            String(item.item_name).trim().toLowerCase()),
    );

    const invoiceUnit = item.unit || "TIN";
    const upperUnit =
      item.upper_unit || matchedProduct?.upper_unit || invoiceUnit;
    const baseUnit = item.base_unit || matchedProduct?.base_unit || "";
    const lowerUnit = item.lower_unit || matchedProduct?.lower_unit || "";
    const multiplier = Number(
      item.multiplier || matchedProduct?.multiplier || 1,
    );
    const invRate = Number(item.rate || 0);

    const options = [];

    // 1. Upper / Invoice Unit (e.g. TIN, BOX, BAG, Cartoon)
    const upperName = upperUnit || invoiceUnit;
    if (upperName) {
      options.push({
        value: upperName,
        label: upperName,
        short_label: upperName,
        unit_name: upperName,
        unit_type: "upper",
        rate: invRate,
        multiplier_to_invoice: 1,
      });
    }

    // 2. Base Unit (e.g. LTR, KG, PCS)
    if (baseUnit && baseUnit !== upperName) {
      const baseRate =
        multiplier > 1 ? Number((invRate / multiplier).toFixed(2)) : invRate;
      const factor = multiplier > 1 ? 1 / multiplier : 1;
      options.push({
        value: baseUnit,
        label: baseUnit,
        short_label: baseUnit,
        unit_name: baseUnit,
        unit_type: "base",
        rate: baseRate,
        multiplier_to_invoice: factor,
      });
    }

    // 3. Lower Unit (e.g. POUCH, BOTTLE, ML, GM)
    if (lowerUnit && lowerUnit !== upperName && lowerUnit !== baseUnit) {
      const lowerRate =
        multiplier > 1 ? Number((invRate / multiplier).toFixed(2)) : invRate;
      const factor = multiplier > 1 ? 1 / multiplier : 1;
      options.push({
        value: lowerUnit,
        label: lowerUnit,
        short_label: lowerUnit,
        unit_name: lowerUnit,
        unit_type: "lower",
        rate: lowerRate,
        multiplier_to_invoice: factor,
      });
    }

    // Fallback if no options
    if (options.length === 0) {
      options.push({
        value: invoiceUnit,
        label: invoiceUnit,
        short_label: invoiceUnit,
        unit_name: invoiceUnit,
        unit_type: "upper",
        rate: invRate,
        multiplier_to_invoice: 1,
      });
    }

    return options;
  };

  // Step 3: Open Stock Receiving Modal for a Specific Invoice
  const handleOpenReceiveModal = (invoiceRecord, parentVehicle) => {
    setEditingInvoice(invoiceRecord);
    form.resetFields();
    setReceivedAtOpen(false);
    setDepoOpen(false);

    const initialReceivedOn = invoiceRecord.stock_received_on
      ? parseApiDate(invoiceRecord.stock_received_on)
      : dayjs();

    const invDate = invoiceRecord.invoice_date
      ? parseApiDate(invoiceRecord.invoice_date)
      : null;
    const computedTransitDays =
      invoiceRecord.transit_days !== "" &&
      invoiceRecord.transit_days !== null &&
      invoiceRecord.transit_days !== undefined
        ? invoiceRecord.transit_days
        : invDate && initialReceivedOn
          ? Math.max(0, initialReceivedOn.diff(invDate, "day"))
          : 0;

    const initialReceivedAt =
      invoiceRecord.to_be_received_at?.toLowerCase() || "direct";
    setToReceiveAtValue(initialReceivedAt);

    const defaultPlace =
      initialReceivedAt === "direct"
        ? isGenericPlace(invoiceRecord.received_place)
          ? DIRECT_TRANSIT_PLACE
          : invoiceRecord.received_place
        : invoiceRecord.received_place ||
          parentVehicle?.place ||
          invoiceRecord.place ||
          DIRECT_TRANSIT_PLACE;
    const defaultDepo = invoiceRecord.depo_name || invoiceRecord.depo || "";

    const formattedItems = (invoiceRecord.items || []).map((item) => {
      const invQty = Number(item.invoiced_qty || item.qty || 0);
      const rate = Number(item.rate || 0);
      const claimReason = item.claim_reason || "None";
      const unitOptions = getItemUnitOptions(item, productsList);

      const defaultClaimUnit =
        item.claim_unit || unitOptions[0]?.value || item.unit || "TIN";
      const matchedUnitOpt =
        unitOptions.find((u) => u.value === defaultClaimUnit) || unitOptions[0];
      const claimRate = Number(
        item.claim_rate !== undefined &&
          item.claim_rate !== null &&
          Number(item.claim_rate) > 0
          ? item.claim_rate
          : matchedUnitOpt?.rate || rate,
      );
      const claimQty = Number(item.claim_qty || 0);
      const claimAmount = Number(
        item.claim_amount !== undefined &&
          item.claim_amount !== "" &&
          Number(item.claim_amount) > 0
          ? item.claim_amount
          : (claimQty * claimRate).toFixed(2),
      );

      const shortageInInvoiceUnits =
        claimQty * (matchedUnitOpt?.multiplier_to_invoice || 1);
      const netAvailable = Math.max(
        0,
        Number((invQty - shortageInInvoiceUnits).toFixed(2)),
      );

      let directQty =
        item.direct_qty !== null &&
        item.direct_qty !== undefined &&
        item.direct_qty !== ""
          ? Number(item.direct_qty)
          : initialReceivedAt === "direct"
            ? netAvailable
            : initialReceivedAt === "both"
              ? Number((netAvailable / 2).toFixed(2))
              : 0;

      let depoQty =
        item.depo_qty !== null &&
        item.depo_qty !== undefined &&
        item.depo_qty !== ""
          ? Number(item.depo_qty)
          : initialReceivedAt === "depo"
            ? netAvailable
            : initialReceivedAt === "both"
              ? Math.max(0, Number((netAvailable - directQty).toFixed(2)))
              : 0;

      return {
        purchase_invoice_item_id:
          item.purchase_invoice_item_id || item.item_id || item.id,
        item_name: item.item_name || "-",
        item_code: item.item_code || "",
        unit: item.unit || "TIN",
        invoiced_qty: invQty,
        rate: rate,
        direct_qty: directQty,
        depo_qty: depoQty,
        claim_reason: claimReason,
        claim_unit: defaultClaimUnit,
        claim_rate: claimRate,
        claim_qty: claimQty,
        claim_amount: Number(claimAmount.toFixed(2)),
        narration: item.narration || "",
        unit_options: unitOptions,
      };
    });

    form.setFieldsValue({
      supplier_name: parentVehicle?.supplier_name || "",
      vehicle_no: parentVehicle?.vehicle_no || "",
      lr_no: parentVehicle?.lr_no || "",
      lr_date: parseApiDate(parentVehicle?.lr_date),
      transport_name: parentVehicle?.transport_name || "",
      invoice_no: invoiceRecord.invoice_no,
      invoice_date: parseApiDate(invoiceRecord.invoice_date),
      invoice_amount: invoiceRecord.invoice_amount,
      stock_received_on: initialReceivedOn,
      transit_days: computedTransitDays,
      to_be_received_at: initialReceivedAt,
      received_place: defaultPlace,
      depo: defaultDepo,
      status: "Received",
      items: formattedItems,
    });

    setReceiveModalOpen(true);
  };

  // Transit Days Live Calculation
  const handleReceivedDateChange = (date) => {
    if (editingInvoice && date) {
      const invDate = parseApiDate(editingInvoice.invoice_date);
      if (invDate && invDate.isValid()) {
        const days = Math.max(0, date.diff(invDate, "day"));
        form.setFieldsValue({ transit_days: days });
      }
    }
  };

  // Handle To Be Received At dropdown change
  const handleReceiveLocationTypeChange = (value) => {
    setToReceiveAtValue(value);
    const items = form.getFieldValue("items") || [];

    const updated = items.map((i) => {
      const invQty = Number(i.invoiced_qty || 0);
      const unitOptions = i.unit_options || getItemUnitOptions(i, productsList);
      const matchedUnitOpt =
        unitOptions.find((u) => u.value === i.claim_unit) || unitOptions[0];
      const claimQty = Number(i.claim_qty || 0);
      const shortageInInvoiceUnits =
        claimQty * (matchedUnitOpt?.multiplier_to_invoice || 1);
      const netQty = Math.max(
        0,
        Number((invQty - shortageInInvoiceUnits).toFixed(2)),
      );

      if (value === "direct") {
        return { ...i, direct_qty: netQty, depo_qty: 0 };
      } else if (value === "depo") {
        return { ...i, direct_qty: 0, depo_qty: netQty };
      } else {
        const half = Number((netQty / 2).toFixed(2));
        const rem = Number((netQty - half).toFixed(2));
        return { ...i, direct_qty: half, depo_qty: rem };
      }
    });

    form.setFieldsValue({
      to_be_received_at: value,
      items: updated,
      depo: value !== "direct" ? form.getFieldValue("depo") || "" : null,
      received_place:
        value === "direct"
          ? DIRECT_TRANSIT_PLACE
          : value !== "depo"
            ? form.getFieldValue("received_place") ||
              selectedVehicle?.place ||
              DIRECT_TRANSIT_PLACE
            : null,
    });
  };

  // Recalculate Claim Amount or Split Quantities
  const handleItemFieldChange = (index, field, value) => {
    const items = form.getFieldValue("items") || [];
    if (!items[index]) return;

    const currentItem = { ...items[index], [field]: value };
    const invQty = Number(currentItem.invoiced_qty || 0);
    const unitOptions =
      currentItem.unit_options || getItemUnitOptions(currentItem, productsList);

    if (field === "claim_reason") {
      if (value === "None") {
        currentItem.claim_qty = 0;
        currentItem.claim_amount = 0;
        currentItem.claim_rate = 0;
        const netAvailable = invQty;
        if (toReceiveAtValue === "direct") {
          currentItem.direct_qty = netAvailable;
          currentItem.depo_qty = 0;
        } else if (toReceiveAtValue === "depo") {
          currentItem.direct_qty = 0;
          currentItem.depo_qty = netAvailable;
        } else if (toReceiveAtValue === "both") {
          const half = Number((netAvailable / 2).toFixed(2));
          currentItem.direct_qty = half;
          currentItem.depo_qty = Math.max(
            0,
            Number((netAvailable - half).toFixed(2)),
          );
        }
      } else {
        // If reason is shortage/leakage/damage, ensure a valid claim_unit & claim_rate are set
        if (!currentItem.claim_unit || currentItem.claim_unit === "None") {
          const defaultOpt = unitOptions[0];
          currentItem.claim_unit = defaultOpt?.value || currentItem.unit;
          currentItem.claim_rate =
            defaultOpt?.rate || Number(currentItem.rate || 0);
        } else {
          const matchedOpt =
            unitOptions.find((u) => u.value === currentItem.claim_unit) ||
            unitOptions[0];
          currentItem.claim_rate =
            matchedOpt?.rate || Number(currentItem.rate || 0);
        }
        const qty = Number(currentItem.claim_qty || 0);
        const rate = Number(currentItem.claim_rate || 0);
        currentItem.claim_amount = Number((qty * rate).toFixed(2));
        const matchedOpt =
          unitOptions.find((u) => u.value === currentItem.claim_unit) ||
          unitOptions[0];
        const shortageInInvoiceUnits =
          qty * (matchedOpt?.multiplier_to_invoice || 1);
        const netAvailable = Math.max(
          0,
          Number((invQty - shortageInInvoiceUnits).toFixed(2)),
        );
        if (toReceiveAtValue === "direct") {
          currentItem.direct_qty = netAvailable;
          currentItem.depo_qty = 0;
        } else if (toReceiveAtValue === "depo") {
          currentItem.direct_qty = 0;
          currentItem.depo_qty = netAvailable;
        } else if (toReceiveAtValue === "both") {
          const half = Number((netAvailable / 2).toFixed(2));
          currentItem.direct_qty = half;
          currentItem.depo_qty = Math.max(
            0,
            Number((netAvailable - half).toFixed(2)),
          );
        }
      }
    }

    if (field === "claim_unit") {
      const matchedOpt =
        unitOptions.find((u) => u.value === value) || unitOptions[0];
      if (matchedOpt) {
        currentItem.claim_rate = matchedOpt.rate;
        const qty = Number(currentItem.claim_qty || 0);
        currentItem.claim_amount = Number((qty * matchedOpt.rate).toFixed(2));

        const shortageInInvoiceUnits =
          qty * (matchedOpt?.multiplier_to_invoice || 1);
        const netAvailable = Math.max(
          0,
          Number((invQty - shortageInInvoiceUnits).toFixed(2)),
        );
        if (toReceiveAtValue === "direct") {
          currentItem.direct_qty = netAvailable;
          currentItem.depo_qty = 0;
        } else if (toReceiveAtValue === "depo") {
          currentItem.direct_qty = 0;
          currentItem.depo_qty = netAvailable;
        } else if (toReceiveAtValue === "both") {
          const curDirect = Number(currentItem.direct_qty || 0);
          currentItem.depo_qty = Math.max(
            0,
            Number((netAvailable - curDirect).toFixed(2)),
          );
        }
      }
    }

    if (field === "claim_qty" || field === "claim_rate") {
      const matchedOpt =
        unitOptions.find((u) => u.value === currentItem.claim_unit) ||
        unitOptions[0];
      const qty = Number(currentItem.claim_qty || 0);
      const rate = Number(
        currentItem.claim_rate !== undefined
          ? currentItem.claim_rate
          : matchedOpt?.rate || currentItem.rate || 0,
      );
      currentItem.claim_amount = Number((qty * rate).toFixed(2));

      if (
        field === "claim_qty" &&
        qty > 0 &&
        (!currentItem.claim_reason || currentItem.claim_reason === "None")
      ) {
        currentItem.claim_reason = "Shortage";
      }

      const shortageInInvoiceUnits =
        qty * (matchedOpt?.multiplier_to_invoice || 1);
      const netAvailable = Math.max(
        0,
        Number((invQty - shortageInInvoiceUnits).toFixed(2)),
      );
      if (toReceiveAtValue === "direct") {
        currentItem.direct_qty = netAvailable;
        currentItem.depo_qty = 0;
      } else if (toReceiveAtValue === "depo") {
        currentItem.direct_qty = 0;
        currentItem.depo_qty = netAvailable;
      } else if (toReceiveAtValue === "both") {
        const curDirect = Number(currentItem.direct_qty || 0);
        currentItem.depo_qty = Math.max(
          0,
          Number((netAvailable - curDirect).toFixed(2)),
        );
      }
    }

    if (field === "direct_qty" && toReceiveAtValue === "both") {
      const matchedOpt =
        unitOptions.find((u) => u.value === currentItem.claim_unit) ||
        unitOptions[0];
      const shortageInInvoiceUnits =
        Number(currentItem.claim_qty || 0) *
        (matchedOpt?.multiplier_to_invoice || 1);
      const netAvailable = Math.max(
        0,
        Number((invQty - shortageInInvoiceUnits).toFixed(2)),
      );
      const dir = Math.min(netAvailable, Math.max(0, Number(value || 0)));
      currentItem.direct_qty = dir;
      currentItem.depo_qty = Math.max(
        0,
        Number((netAvailable - dir).toFixed(2)),
      );
    }

    if (field === "depo_qty" && toReceiveAtValue === "both") {
      const matchedOpt =
        unitOptions.find((u) => u.value === currentItem.claim_unit) ||
        unitOptions[0];
      const shortageInInvoiceUnits =
        Number(currentItem.claim_qty || 0) *
        (matchedOpt?.multiplier_to_invoice || 1);
      const netAvailable = Math.max(
        0,
        Number((invQty - shortageInInvoiceUnits).toFixed(2)),
      );
      const dep = Math.min(netAvailable, Math.max(0, Number(value || 0)));
      currentItem.depo_qty = dep;
      currentItem.direct_qty = Math.max(
        0,
        Number((netAvailable - dep).toFixed(2)),
      );
    }

    const updated = [...items];
    updated[index] = currentItem;
    form.setFieldsValue({ items: updated });
  };

  // Apply batch claim reason to all items
  const handleApplyBatchClaimReason = (reason) => {
    const items = form.getFieldValue("items") || [];
    const updated = items.map((i) => {
      const unitOptions = i.unit_options || getItemUnitOptions(i, productsList);
      if (reason === "None") {
        return {
          ...i,
          claim_reason: "None",
          claim_qty: 0,
          claim_rate: 0,
          claim_amount: 0,
          direct_qty:
            toReceiveAtValue === "direct" ? Number(i.invoiced_qty || 0) : 0,
          depo_qty:
            toReceiveAtValue === "depo" ? Number(i.invoiced_qty || 0) : 0,
        };
      }
      const defaultOpt = unitOptions[0];
      return {
        ...i,
        claim_reason: reason,
        claim_unit: i.claim_unit || defaultOpt?.value || i.unit,
        claim_rate: i.claim_rate || defaultOpt?.rate || Number(i.rate || 0),
      };
    });
    form.setFieldsValue({ items: updated });
  };

  // Submit Stock Receiving Entry (POST /purchase/stock-in-transit/)
  const handleSubmitReceive = async () => {
    try {
      const values = await form.validateFields();
      setSubmitting(true);

      const formattedPayload = {
        purchase_invoice_id: editingInvoice.purchase_invoice_id,
        stock_received_on: values.stock_received_on
          ? dayjs(values.stock_received_on).format("YYYY-MM-DD")
          : dayjs().format("YYYY-MM-DD"),
        transit_days: Number(values.transit_days || 0),
        to_be_received_at: values.to_be_received_at || "direct",
        received_place:
          values.to_be_received_at === "direct"
            ? values.received_place || DIRECT_TRANSIT_PLACE
            : values.to_be_received_at !== "depo"
              ? values.received_place ||
                selectedVehicle?.place ||
                DIRECT_TRANSIT_PLACE
              : null,
        depo: values.to_be_received_at !== "direct" ? values.depo : null,
        depo_name: values.to_be_received_at !== "direct" ? values.depo : null,
        status: "Received",
        items: (values.items || []).map((item) => ({
          purchase_invoice_item_id: item.purchase_invoice_item_id,
          direct_qty: String(Number(item.direct_qty || 0).toFixed(2)),
          depo_qty: String(Number(item.depo_qty || 0).toFixed(2)),
          claim_reason: item.claim_reason || "None",
          claim_unit: item.claim_unit || item.unit,
          claim_rate: String(
            Number(item.claim_rate || item.rate || 0).toFixed(2),
          ),
          claim_qty: String(Number(item.claim_qty || 0).toFixed(2)),
          claim_amount: String(Number(item.claim_amount || 0).toFixed(2)),
          narration: item.narration || "",
          status: "Received",
        })),
      };

      const res = await createStockInTransit(formattedPayload);
      // The server answers 201 even when none of the items matched (nothing saved). Say so instead of
      // reporting success, otherwise the invoice silently stays in transit.
      if (res && Array.isArray(res.data) && res.data.length === 0) {
        message.error(
          "Nothing was saved: the server did not accept any item of this invoice. Please refresh and try again.",
        );
        return;
      }
      message.success(
        res?.message || "Stock in transit details recorded successfully!",
      );

      setReceiveModalOpen(false);

      // Refresh both Vehicle Modal invoices and Main Vehicle List
      if (selectedVehicle) {
        handleOpenVehicleModal(selectedVehicle);
      }
      fetchTransitData();
    } catch (error) {
      console.error("Submit Stock In Transit Error:", error);
      message.error(
        error.response?.data?.message ||
          error.message ||
          "Failed to record Stock In Transit receipt",
      );
    } finally {
      setSubmitting(false);
    }
  };

  // A sale invoice has no link to the purchase invoice it was made from, only the vehicle number. So a
  // sale invoice of the same vehicle, dated on/after the purchase invoice, means the stock is already used.
  // (Throws when the sale invoices cannot be loaded, so a failure never counts as "no sale invoice".)
  const findSaleInvoiceOfVehicle = async (invoiceRecord, vehicleNo) => {
    const vehicleKey = normalizeVehicleNo(vehicleNo);
    if (!vehicleKey) return null;

    const res = await getSaleInvoicesStrict();
    const saleInvoices = Array.isArray(res)
      ? res
      : res?.data || res?.results || [];
    const purchaseDate = parseApiDate(invoiceRecord.invoice_date);

    return (
      saleInvoices.find((sale) => {
        if (
          normalizeVehicleNo(sale.vehicle_number || sale.vehicle_no) !==
          vehicleKey
        ) {
          return false;
        }
        const saleDate = parseApiDate(sale.invoice_date);
        return (
          !purchaseDate || !saleDate || !saleDate.isBefore(purchaseDate, "day")
        );
      }) || null
    );
  };

  // Undo a receipt made by mistake: the invoice goes back to "Pending" (its received-stock records are
  // removed). Blocked when a sale invoice was already created for this vehicle.
  const handleRevertToPending = async (invoiceRecord) => {
    const vehicleNo = invoiceRecord.vehicle_no || selectedVehicle?.vehicle_no;
    setRevertingInvoiceId(invoiceRecord.purchase_invoice_id);

    let saleInvoice = null;
    try {
      saleInvoice = await findSaleInvoiceOfVehicle(invoiceRecord, vehicleNo);
    } catch (err) {
      console.error("Could not check sale invoices:", err);
      message.error(
        "Could not check the sale invoices, so the status was not changed. Please try again.",
      );
      setRevertingInvoiceId(null);
      return;
    }
    setRevertingInvoiceId(null);

    if (saleInvoice) {
      Modal.warning({
        title: "Cannot change status to Pending",
        content: `A sale invoice (${saleInvoice.sale_invoice_number || "-"}) is already created for vehicle ${vehicleNo}. Invoice ${invoiceRecord.invoice_no} cannot go back to Pending.`,
        okText: "OK",
      });
      return;
    }

    const stockIds = (invoiceRecord.items || [])
      .map((item) => item.stock_in_transit_id)
      .filter(Boolean);

    Modal.confirm({
      title: "Are you sure you want to change the status to Pending?",
      content: `Invoice ${invoiceRecord.invoice_no} will go back to Pending and its received details (quantities, claims, narration) will be cleared.`,
      okText: "Yes, change to Pending",
      cancelText: "No",
      okButtonProps: { danger: true },
      onOk: async () => {
        if (!stockIds.length) {
          message.warning(
            "Nothing to change: no received details found for this invoice.",
          );
          return;
        }
        try {
          for (const id of stockIds) {
            await deleteStockInTransit(id);
          }
          message.success(
            `Invoice ${invoiceRecord.invoice_no} is Pending again.`,
          );
        } catch (err) {
          console.error("Revert to pending failed:", err);
          message.error(
            err.response?.data?.message ||
              err.response?.data?.detail ||
              "Failed to change the status to Pending",
          );
        }
        if (selectedVehicle) {
          await handleOpenVehicleModal(selectedVehicle);
        }
        fetchTransitData();
      },
    });
  };

  // Open View Modal for an Invoice
  const handleOpenViewModal = (invoiceRecord) => {
    setViewInvoice(invoiceRecord);
    setViewModalOpen(true);
  };

  // Filtered Vehicles for Main Screen
  const filteredVehicles = useMemo(() => {
    let list = vehicleList;

    if (statusFilter !== "ALL") {
      list = list.filter((v) => v.status === statusFilter);
    }

    if (searchText && searchText.trim() !== "") {
      const q = searchText.trim().toLowerCase();
      list = list.filter(
        (v) =>
          (v.supplier_name && v.supplier_name.toLowerCase().includes(q)) ||
          (v.vehicle_no && v.vehicle_no.toLowerCase().includes(q)) ||
          (v.lr_no && v.lr_no.toLowerCase().includes(q)) ||
          (v.transport_name && v.transport_name.toLowerCase().includes(q)) ||
          (v.place && v.place.toLowerCase().includes(q)),
      );
    }

    return list;
  }, [vehicleList, searchText, statusFilter]);

  // Overall KPI Statistics
  const stats = useMemo(() => {
    const totalVehicles = vehicleList.length;
    const intransitCount = vehicleList.filter(
      (v) => v.status === "Intransit",
    ).length;
    const partialCount = vehicleList.filter(
      (v) => v.status === "Partially Received",
    ).length;
    const receivedCount = vehicleList.filter(
      (v) => v.status === "Received",
    ).length;
    const totalAmount = vehicleList.reduce(
      (acc, v) => acc + Number(v.total_amount || 0),
      0,
    );

    return {
      totalVehicles,
      intransitCount,
      partialCount,
      receivedCount,
      totalAmount,
    };
  }, [vehicleList]);

  // Export List to Excel
  const handleExport = () => {
    const rows = filteredVehicles.map((v, idx) => ({
      "#": idx + 1,
      "Supplier Name": v.supplier_name,
      "Vehicle No": v.vehicle_no,
      "LR No": v.lr_no,
      "LR Date": fmtDate(v.lr_date),
      Transport: v.transport_name,
      "Despatch From": v.dispatch_from || "",
      "Despatch To": v.dispatch_to || "",
      "Total Qty": v.total_qty,
      "Gross Weight (Ton)": v.gross_weight
        ? Number(v.gross_weight).toFixed(3)
        : "",
      "No. of Invoice": v.invoices_count,
      "Total Amount": v.total_amount,
      "In Transit / No of days": v.in_transit_days ?? "",
      "Vehicle Status": v.status,
      "Received Date": v.received_on || "",
    }));
    exportToExcel(rows, "Stock_In_Transit_Vehicles", "Vehicles");
  };

  // MAIN SCREEN COLUMNS: Supplier & Connected Vehicle List
  const vehicleColumns = [
    {
      title: <span className="text-amber-900 font-bold">Supplier Name</span>,
      dataIndex: "supplier_name",
      width: 130,
      render: (text) => {
        const firstName =
          String(text || "")
            .trim()
            .split(/\s+/)[0] || "-";
        return (
          <Tooltip title={text}>
            <span className="text-amber-900 font-bold text-sm cursor-pointer hover:underline">
              {firstName}
            </span>
          </Tooltip>
        );
      },
    },
    {
      title: <span className="text-amber-900 font-bold">Vehicle No</span>,
      dataIndex: "vehicle_no",
      width: 130,
      render: (text) => (
        <Tag color="warning" className="font-bold text-xs px-2">
          {text}
        </Tag>
      ),
    },
    {
      title: <span className="text-amber-900 font-bold">LR No</span>,
      dataIndex: "lr_no",
      width: 110,
    },
    {
      title: <span className="text-amber-900 font-bold">LR Date</span>,
      dataIndex: "lr_date",
      width: 100,
      render: (val) => fmtDate(val),
    },
    {
      title: <span className="text-amber-900 font-bold">Transport</span>,
      dataIndex: "transport_name",
      width: 170,
      render: (text) =>
        text ? <span className="font-medium">{text}</span> : "-",
    },
    {
      title: <span className="text-amber-900 font-bold">Despatch From</span>,
      dataIndex: "dispatch_from",
      width: 110,
      render: (text) => text || "-",
    },
    {
      title: <span className="text-amber-900 font-bold">Despatch To</span>,
      dataIndex: "dispatch_to",
      width: 110,
      render: (text) => text || "-",
    },
    {
      title: <span className="text-amber-900 font-bold">Total Qty</span>,
      dataIndex: "total_qty",
      width: 90,
      align: "right",
      render: (qty) => (
        <span className="font-bold text-amber-950">
          {Number(qty || 0).toFixed(2)}
        </span>
      ),
    },
    {
      title: (
        <span className="text-amber-900 font-bold">Gross Weight (Ton)</span>
      ),
      dataIndex: "gross_weight",
      width: 110,
      align: "right",
      render: (wt) =>
        Number(wt) > 0 ? (
          <span className="font-semibold text-gray-800">
            {Number(wt).toFixed(3)}
          </span>
        ) : (
          "-"
        ),
    },
    {
      title: <span className="text-amber-900 font-bold">No. of Invoice</span>,
      dataIndex: "invoices_count",
      width: 90,
      align: "center",
      render: (count) => (
        <Tag color="purple" className="font-semibold px-2 py-0.5 m-0">
          {count || 0}
        </Tag>
      ),
    },
    {
      title: <span className="text-amber-900 font-bold">Total Amount</span>,
      dataIndex: "total_amount",
      width: 130,
      align: "right",
      render: (amt, r) => (
        <span className="font-bold text-gray-900">
          {r.total_amount_display ||
            `₹${Number(amt || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`}
        </span>
      ),
    },
    {
      title: (
        <span className="text-amber-900 font-bold">
          In Transit / No of days
        </span>
      ),
      dataIndex: "in_transit_days",
      width: 120,
      align: "center",
      render: (days) =>
        days === null || days === undefined ? (
          <span className="text-gray-400">-</span>
        ) : (
          <Tag color="geekblue" className="font-bold m-0">
            {days} {days === 1 ? "Day" : "Days"}
          </Tag>
        ),
    },
    {
      title: <span className="text-amber-900 font-bold">Vehicle Status</span>,
      dataIndex: "status",
      width: 150,
      align: "center",
      render: (status) => {
        if (status === "Received") {
          return (
            <Tag
              color="success"
              icon={<CheckCircleOutlined />}
              className="font-bold px-2 py-0.5"
            >
              Received
            </Tag>
          );
        }
        if (status === "Partially Received") {
          return (
            <Tag
              color="processing"
              icon={<ClockCircleOutlined />}
              className="font-bold px-2 py-0.5"
            >
              Partially Received
            </Tag>
          );
        }
        return (
          <Tag
            color="warning"
            icon={<ExclamationCircleOutlined />}
            className="font-bold px-2 py-0.5"
          >
            Intransit
          </Tag>
        );
      },
    },
    {
      title: <span className="text-amber-900 font-bold">Received Date</span>,
      dataIndex: "received_on",
      width: 120,
      align: "center",
      render: (val, record) => {
        if (!val) return <span className="text-gray-400">-</span>;
        const total = record.invoices_count || record.invoices?.length || 0;
        const partial =
          record.received_count > 0 && record.received_count < total;
        return (
          <div className="leading-tight">
            <div className="font-medium text-green-700">{val}</div>
            {partial && (
              <div className="text-[11px] text-gray-500">
                {record.received_count}/{total} invoices
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: <span className="text-amber-900 font-bold">Actions</span>,
      key: "actions",
      fixed: "right",
      width: 110,
      align: "center",
      render: (_, record) => (
        <Button
          type="primary"
          size="small"
          icon={<EyeOutlined />}
          className="bg-amber-500! hover:bg-amber-600! border-none! text-white! font-semibold"
          onClick={() => handleOpenVehicleModal(record)}
        >
          View
        </Button>
      ),
    },
  ];

  // INVOICES TABLE COLUMNS (Inside Vehicle Drill-down Modal)
  const invoiceColumns = [
    {
      title: <span className="text-amber-900 font-bold">#</span>,
      key: "index",
      width: 45,
      render: (_, __, index) => (
        <span className="font-medium text-gray-500">{index + 1}</span>
      ),
    },
    {
      title: <span className="text-amber-900 font-bold">Invoice No</span>,
      dataIndex: "invoice_no",
      render: (text) => (
        <span className="font-bold text-amber-900">{text}</span>
      ),
    },
    {
      title: <span className="text-amber-900 font-bold">Invoice Date</span>,
      dataIndex: "invoice_date",
      render: (val) => fmtDate(val),
    },
    {
      title: <span className="text-amber-900 font-bold">E-waybill No</span>,
      dataIndex: "ewaybill_no",
      render: (text) =>
        text && text !== "-" ? (
          <span className="font-medium text-gray-800">{text}</span>
        ) : (
          <Tag color="default">Pending</Tag>
        ),
    },
    {
      title: <span className="text-amber-900 font-bold">Invoice Amount</span>,
      dataIndex: "invoice_amount",
      align: "right",
      render: (amt, r) => (
        <span className="font-bold text-gray-900">
          {r.invoice_amount_display ||
            `₹${Number(amt || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`}
        </span>
      ),
    },
    {
      title: <span className="text-amber-900 font-bold">Total Qty</span>,
      dataIndex: "total_qty",
      align: "right",
      render: (qty) => (
        <span className="font-semibold text-amber-900">
          {Number(qty || 0).toFixed(2)}
        </span>
      ),
    },
    {
      title: <span className="text-amber-900 font-bold">Transit Days</span>,
      dataIndex: "transit_days",
      align: "center",
      render: (days) =>
        days !== "" && days !== null && days !== undefined ? (
          <Tag color="geekblue" className="font-bold">
            {days} Days
          </Tag>
        ) : (
          <span className="text-gray-400">-</span>
        ),
    },
    {
      title: (
        <span className="text-amber-900 font-bold">Stock Received On</span>
      ),
      dataIndex: "stock_received_on",
      render: (val) =>
        val ? (
          <span className="font-medium text-green-700">{fmtDate(val)}</span>
        ) : (
          <Tag color="error">Pending</Tag>
        ),
    },
    {
      title: <span className="text-amber-900 font-bold">Destination</span>,
      dataIndex: "to_be_received_at",
      render: (dest, record) => {
        if (dest === "depo")
          return (
            <Tag color="purple">
              Depot (Branch): {record.depo_name || "Depot"}
            </Tag>
          );
        if (dest === "both")
          return <Tag color="cyan">Both (Direct + Depot)</Tag>;
        if (dest === "direct")
          return (
            <Tag color="gold">
              Direct Transit Sale
              {isGenericPlace(record.received_place)
                ? ""
                : ` (${record.received_place})`}
            </Tag>
          );
        return <span className="text-gray-400">-</span>;
      },
    },
    {
      title: <span className="text-amber-900 font-bold">Invoice Status</span>,
      dataIndex: "status",
      align: "center",
      render: (status) =>
        status === "Received" ? (
          <Tag color="success" icon={<CheckCircleOutlined />}>
            Received
          </Tag>
        ) : (
          <Tag color="warning" icon={<ClockCircleOutlined />}>
            Pending
          </Tag>
        ),
    },
    {
      title: <span className="text-amber-900 font-bold">Actions</span>,
      key: "actions",
      fixed: "right",
      width: 230,
      align: "center",
      render: (_, record) => (
        <Space size="small">
          <Button
            type="primary"
            size="small"
            icon={
              record.status === "Received" ? (
                <EditOutlined />
              ) : (
                <CheckCircleOutlined />
              )
            }
            className="bg-amber-500! hover:bg-amber-600! border-none! text-white! font-semibold"
            onClick={() => handleOpenReceiveModal(record, selectedVehicle)}
          >
            {record.status === "Received" ? "Edit" : "Receive"}
          </Button>
          {record.status === "Received" && (
            <Button
              size="small"
              icon={<ClockCircleOutlined />}
              loading={revertingInvoiceId === record.purchase_invoice_id}
              className="text-red-600! border-red-300! hover:text-red-700!"
              onClick={() => handleRevertToPending(record)}
            >
              Pending
            </Button>
          )}
          <Button
            size="small"
            icon={<EyeOutlined />}
            className="text-amber-700 hover:text-amber-900 border-amber-300!"
            onClick={() => handleOpenViewModal(record)}
          />
        </Space>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {/* TOP KPI METRICS BAR */}
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} md={6}>
          <Card
            size="small"
            className="border-amber-200 bg-amber-50/40 shadow-xs rounded-lg"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-amber-800 uppercase tracking-wider">
                  Total Transit Vehicles
                </div>
                <div className="text-2xl font-black text-amber-950 mt-1">
                  {stats.totalVehicles}
                </div>
              </div>
              <CarOutlined className="text-3xl text-amber-500 opacity-80" />
            </div>
          </Card>
        </Col>

        <Col xs={24} sm={12} md={6}>
          <Card
            size="small"
            className="border-orange-200 bg-orange-50/40 shadow-xs rounded-lg"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-orange-800 uppercase tracking-wider">
                  Intransit Vehicles
                </div>
                <div className="text-2xl font-black text-orange-950 mt-1">
                  {stats.intransitCount}
                </div>
              </div>
              <InboxOutlined className="text-3xl text-orange-500 opacity-80" />
            </div>
          </Card>
        </Col>

        <Col xs={24} sm={12} md={6}>
          <Card
            size="small"
            className="border-blue-200 bg-blue-50/40 shadow-xs rounded-lg"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-blue-800 uppercase tracking-wider">
                  Partially Received
                </div>
                <div className="text-2xl font-black text-blue-950 mt-1">
                  {stats.partialCount}
                </div>
              </div>
              <ClockCircleOutlined className="text-3xl text-blue-500 opacity-80" />
            </div>
          </Card>
        </Col>

        <Col xs={24} sm={12} md={6}>
          <Card
            size="small"
            className="border-green-200 bg-green-50/40 shadow-xs rounded-lg"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-green-800 uppercase tracking-wider">
                  Fully Received Vehicles
                </div>
                <div className="text-2xl font-black text-green-950 mt-1">
                  {stats.receivedCount}
                </div>
              </div>
              <CheckCircleOutlined className="text-3xl text-green-500 opacity-80" />
            </div>
          </Card>
        </Col>
      </Row>

      {/* FILTER & ACTIONS BAR */}
      <Row justify="space-between" align="middle" gutter={[12, 12]}>
        <Col>
          <Space wrap size="middle">
            <Input
              placeholder="Search supplier, vehicle, LR..."
              value={searchText}
              prefix={<SearchOutlined className="text-amber-600!" />}
              style={{ width: 300 }}
              className="border-amber-300! focus:border-amber-500!"
              onChange={(e) => setSearchText(e.target.value)}
              allowClear
            />

            <Select
              value={statusFilter}
              onChange={setStatusFilter}
              style={{ width: 170 }}
              className="border-amber-300!"
            >
              <Option value="ALL">All Vehicle Status</Option>
              <Option value="Intransit">Intransit</Option>
              <Option value="Partially Received">Partially Received</Option>
              <Option value="Received">Received</Option>
            </Select>

            <Button
              icon={<ReloadOutlined />}
              className="border-amber-400! text-amber-700! hover:bg-amber-100!"
              onClick={fetchTransitData}
              loading={loading}
            >
              Refresh
            </Button>
          </Space>
        </Col>

        <Col>
          <Button
            icon={<DownloadOutlined />}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
            onClick={handleExport}
          >
            Export Excel
          </Button>
        </Col>
      </Row>

      {/* STEP 1: MAIN SUPPLIER & VEHICLE AGGREGATED TABLE */}
      <div className="border border-amber-300 rounded-lg shadow-md bg-white overflow-hidden">
        <Table
          columns={vehicleColumns}
          dataSource={filteredVehicles}
          loading={loading}
          rowKey="key"
          pagination={{ pageSize: 10, showSizeChanger: true }}
          size="middle"
          scroll={{ x: 1780 }}
          onRow={(record) => ({
            onDoubleClick: () => handleOpenVehicleModal(record),
            className: "cursor-pointer hover:bg-amber-50/40 transition-colors",
          })}
        />
      </div>

      {/* STEP 2: VEHICLE INVOICES DRILL-DOWN MODAL */}
      <Modal
        title={
          <div className="flex items-center justify-between pr-8">
            <div className="flex items-center gap-2">
              <CarOutlined className="text-amber-600 text-2xl" />
              <div>
                <span className="text-amber-800 text-2xl font-bold">
                  Vehicle: {selectedVehicle?.vehicle_no}
                </span>
                <span className="text-gray-500 text-sm ml-2">
                  (LR No: <strong>{selectedVehicle?.lr_no}</strong> | Date:{" "}
                  <strong>{fmtDate(selectedVehicle?.lr_date)}</strong>)
                </span>
              </div>
            </div>
            <Space>
              {selectedVehicle?.status === "Received" ? (
                <Tag color="success" className="font-bold text-sm px-3 py-1">
                  All Invoices Received
                </Tag>
              ) : selectedVehicle?.status === "Partially Received" ? (
                <Tag color="processing" className="font-bold text-sm px-3 py-1">
                  Partially Received
                </Tag>
              ) : (
                <Tag color="warning" className="font-bold text-sm px-3 py-1">
                  Intransit
                </Tag>
              )}
            </Space>
          </div>
        }
        open={vehicleModalOpen}
        onCancel={() => setVehicleModalOpen(false)}
        footer={[
          <Button
            key="refresh"
            icon={<ReloadOutlined />}
            onClick={() =>
              selectedVehicle && handleOpenVehicleModal(selectedVehicle)
            }
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Refresh Invoices
          </Button>,
          <Button
            key="close"
            onClick={() => setVehicleModalOpen(false)}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Close
          </Button>,
        ]}
        width="90vw"
        style={{ maxWidth: 1450 }}
        destroyOnClose
      >
        <div className="space-y-4">
          {/* Header Summary for this Vehicle */}
          <Card size="small" className="border-amber-200 bg-amber-50/30">
            <Row gutter={[16, 12]}>
              <Col span={6}>
                <div className="text-xs text-gray-500 font-semibold">
                  Supplier Name
                </div>
                <div className="font-bold text-amber-900 text-base">
                  {selectedVehicle?.supplier_name}
                </div>
              </Col>
              <Col span={4}>
                <div className="text-xs text-gray-500 font-semibold">Place</div>
                <div className="font-semibold text-gray-800">
                  {selectedVehicle?.place || "-"}
                </div>
              </Col>
              <Col span={5}>
                <div className="text-xs text-gray-500 font-semibold">
                  Transport
                </div>
                <div className="font-semibold text-gray-800">
                  {selectedVehicle?.transport_name || "-"}
                </div>
              </Col>
              <Col span={3}>
                <div className="text-xs text-gray-500 font-semibold">
                  Invoices Count
                </div>
                <div className="font-bold text-purple-900">
                  {selectedVehicle?.invoices_count ||
                    selectedVehicle?.invoices?.length ||
                    0}
                </div>
              </Col>
              <Col span={3}>
                <div className="text-xs text-gray-500 font-semibold">
                  Total Qty
                </div>
                <div className="font-bold text-amber-900">
                  {Number(selectedVehicle?.total_qty || 0).toFixed(2)}
                </div>
              </Col>
              <Col span={3}>
                <div className="text-xs text-gray-500 font-semibold">
                  Total Amount
                </div>
                <div className="font-bold text-gray-900">
                  {selectedVehicle?.total_amount_display ||
                    `₹${Number(selectedVehicle?.total_amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`}
                </div>
              </Col>
            </Row>
          </Card>

          {/* Connected Invoices Table */}
          <div className="border border-amber-200 rounded-lg shadow-sm bg-white overflow-hidden p-3">
            <div className="flex items-center justify-between pb-3 border-b border-amber-100 mb-3">
              <div className="flex items-center gap-2">
                <span className="font-bold text-amber-900 text-sm">
                  Invoices List ({selectedVehicle?.invoices?.length || 0})
                </span>
                {selectedInvoiceRowKeys.length > 0 && (
                  <Tag color="purple" className="font-semibold">
                    {selectedInvoiceRowKeys.length} Selected
                  </Tag>
                )}
              </div>
              <Space>
                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  disabled={selectedInvoiceRowKeys.length === 0}
                  loading={batchReceiving}
                  onClick={openBatchReceiveDate}
                  className="bg-emerald-600! hover:bg-emerald-700! border-none! font-bold text-white!"
                >
                  Batch Receive Selected ({selectedInvoiceRowKeys.length})
                </Button>
              </Space>
              <Modal
                title="Batch Receive - Receiving Details"
                open={batchDateOpen}
                width={480}
                centered
                destroyOnHidden
                maskClosable={false}
                okText="Receive Invoices"
                okButtonProps={{
                  disabled: !batchReady,
                  className:
                    "bg-emerald-600! hover:bg-emerald-700! border-none!",
                }}
                confirmLoading={batchReceiving}
                cancelButtonProps={{ disabled: batchReceiving }}
                onOk={() => handleBatchReceiveInvoices(batchReceiveDate)}
                onCancel={() => !batchReceiving && setBatchDateOpen(false)}
                // The cursor goes to Stock Received On once the modal has opened (its animation done): the date, today's
                // by default, is highlighted, so a typed date replaces it. An autoFocus on the box is lost to the modal
                // itself, which takes the focus while it is opening.
                afterOpenChange={(opened) => {
                  if (opened) batchDateRef.current?.focus();
                }}
              >
                <div className="mb-3 text-sm text-gray-700">
                  {getBatchInvoicesToReceive().length} invoice(s) will be marked
                  as received on the date below.
                </div>
                <div className="mb-1 text-xs font-bold text-amber-900">
                  Stock Received On
                </div>
                <AppDatePicker
                  ref={batchDateRef}
                  className="w-full border-amber-400!"
                  value={batchReceiveDate}
                  onChange={(d) => setBatchReceiveDate(d)}
                  disabledDate={(current) =>
                    createFinancialYearDisabledDate(selectedFY)(current)
                  }
                  onTabComplete={() => {
                    // Date filled: on to To Be Received At with its list already open
                    setTimeout(() => {
                      batchAtRef.current?.focus();
                      setBatchAtOpen(true);
                    }, 50);
                  }}
                />
                {batchReceiveDate &&
                  batchLatestInvoiceDate &&
                  dayjs(batchReceiveDate)
                    .startOf("day")
                    .isBefore(batchLatestInvoiceDate.startOf("day")) && (
                    <div className="mt-2 text-xs text-red-600">
                      This date is before an invoice date (
                      {batchLatestInvoiceDate.format("DD-MM-YYYY")}). Please
                      check it.
                    </div>
                  )}
                <div className="mt-3 mb-1 text-xs font-bold text-amber-900">
                  To Be Received At
                </div>
                <Select
                  ref={batchAtRef}
                  className="w-full font-semibold"
                  placeholder="Select Location"
                  value={batchReceivedAt}
                  open={batchAtOpen}
                  onDropdownVisibleChange={setBatchAtOpen}
                  onChange={setBatchReceivedAt}
                  // onSelect (not onChange): it also fires when the already chosen option is picked again
                  onSelect={(value) => {
                    setBatchAtOpen(false);
                    setTimeout(() => {
                      if (value === "depo") {
                        batchDepoRef.current?.focus();
                        setBatchDepoOpen(true);
                      } else {
                        batchPlaceRef.current?.focus();
                      }
                    }, 100);
                  }}
                >
                  {RECEIVED_AT_OPTIONS.map((opt) => (
                    <Option key={opt.value} value={opt.value}>
                      {opt.label}
                    </Option>
                  ))}
                </Select>
                {batchReceivedAt === "depo" ? (
                  <>
                    <div className="mt-3 mb-1 text-xs font-bold text-purple-900">
                      Depot / Branch Name
                    </div>
                    <Select
                      ref={batchDepoRef}
                      className="w-full font-medium"
                      placeholder="Select Depot / Branch"
                      showSearch
                      allowClear
                      optionFilterProp="label"
                      value={batchDepo}
                      open={batchDepoOpen}
                      onDropdownVisibleChange={setBatchDepoOpen}
                      onChange={(v) => setBatchDepo(v || null)}
                      onSelect={() => setBatchDepoOpen(false)}
                      options={deposList.map((d) => ({
                        value: d.name,
                        label: d.short_name
                          ? `${d.name} (${d.short_name})`
                          : d.name,
                      }))}
                    />
                  </>
                ) : (
                  <>
                    <div className="mt-3 mb-1 text-xs font-bold text-amber-900">
                      Direct Receiving Place
                    </div>
                    <Input
                      ref={batchPlaceRef}
                      className="w-full font-medium"
                      placeholder={DIRECT_TRANSIT_PLACE}
                      value={batchPlace}
                      onChange={(e) => setBatchPlace(e.target.value)}
                      onPressEnter={() =>
                        batchReady &&
                        handleBatchReceiveInvoices(batchReceiveDate)
                      }
                    />
                  </>
                )}
              </Modal>
            </div>
            <Table
              rowSelection={{
                selectedRowKeys: selectedInvoiceRowKeys,
                onChange: (keys) => setSelectedInvoiceRowKeys(keys),
                getCheckboxProps: (record) => ({
                  disabled: record.status === "Received",
                }),
              }}
              columns={invoiceColumns}
              dataSource={selectedVehicle?.invoices || []}
              loading={loadingVehicleInvoices}
              rowKey={(inv) => inv.purchase_invoice_id || inv.invoice_no}
              pagination={false}
              size="middle"
              scroll={{ x: 1300 }}
              onRow={(record) => ({
                onDoubleClick: () =>
                  handleOpenReceiveModal(record, selectedVehicle),
                className:
                  "cursor-pointer hover:bg-amber-50/40 transition-colors",
              })}
            />
          </div>
        </div>
      </Modal>

      {/* STEP 3: STOCK RECEIVING MODAL (PER INVOICE) */}
      <Modal
        title={
          <div className="flex items-center gap-2">
            <FileTextOutlined className="text-amber-600 text-xl" />
            <span className="text-amber-800 text-2xl font-bold">
              Record / Edit Stock Receipt: {editingInvoice?.invoice_no}
            </span>
          </div>
        }
        open={receiveModalOpen}
        afterOpenChange={(opened) => {
          // Receive / Edit clicked: the cursor waits in Stock Received On
          if (opened) setTimeout(() => receivedOnRef.current?.focus(), 50);
        }}
        onCancel={() => setReceiveModalOpen(false)}
        footer={[
          <Button
            key="cancel"
            onClick={() => setReceiveModalOpen(false)}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Cancel
          </Button>,
          <Button
            key="save"
            ref={markReceivedBtnRef}
            type="primary"
            loading={submitting}
            onClick={handleSubmitReceive}
            className="bg-amber-500! hover:bg-amber-600! border-none! font-bold text-white!"
          >
            Mark Invoice as Received
          </Button>,
        ]}
        width="96vw"
        style={{ maxWidth: 1600 }}
        destroyOnClose
      >
        <Form form={form} layout="vertical">
          {/* Overview Card */}
          <Card
            size="small"
            style={{ marginBottom: 16, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "12px 16px" } }}
          >
            <h6 className="text-amber-700 font-bold mb-3 text-sm">
              Invoice & Vehicle Header Info
            </h6>
            <Row gutter={[12, 12]}>
              <Col span={6}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-semibold">
                      Supplier Name
                    </span>
                  }
                  name="supplier_name"
                >
                  <Input disabled className="bg-gray-50!" />
                </Form.Item>
              </Col>
              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-semibold">
                      Vehicle No
                    </span>
                  }
                  name="vehicle_no"
                >
                  <Input disabled className="bg-gray-50!" />
                </Form.Item>
              </Col>
              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-semibold">LR No</span>
                  }
                  name="lr_no"
                >
                  <Input disabled className="bg-gray-50!" />
                </Form.Item>
              </Col>
              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-semibold">
                      LR Date
                    </span>
                  }
                  name="lr_date"
                >
                  <AppDatePicker disabled className="bg-gray-50! w-full" />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-semibold">
                      Transport Name
                    </span>
                  }
                  name="transport_name"
                >
                  <Input disabled className="bg-gray-50!" />
                </Form.Item>
              </Col>

              <Col span={6}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-semibold">
                      Invoice No
                    </span>
                  }
                  name="invoice_no"
                >
                  <Input disabled className="bg-gray-50!" />
                </Form.Item>
              </Col>
              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-semibold">
                      Invoice Date
                    </span>
                  }
                  name="invoice_date"
                >
                  <AppDatePicker disabled className="bg-gray-50! w-full" />
                </Form.Item>
              </Col>
              <Col span={6}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-semibold">
                      Invoice Amount
                    </span>
                  }
                  name="invoice_amount"
                >
                  <InputNumber
                    disabled
                    className="w-full bg-gray-50! font-semibold"
                    formatter={(val) =>
                      `₹${Number(val || 0).toLocaleString("en-IN")}`
                    }
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Receiving Settings Card */}
          <Card
            size="small"
            style={{
              marginBottom: 16,
              border: "1px solid #FDE68A",
              background: "#FFFBEB",
            }}
            styles={{ body: { padding: "12px 16px" } }}
          >
            <h6 className="text-amber-900 font-bold mb-3 text-sm">
              Stock Receipt & Receiving Destination
            </h6>
            <Row gutter={[12, 12]}>
              <Col span={5}>
                <Form.Item
                  className="receive-hl"
                  label={
                    <span className="text-amber-950 font-extrabold text-[15px]">
                      Stock Received On
                    </span>
                  }
                  name="stock_received_on"
                  rules={[
                    { required: true, message: "Receipt date is required" },
                  ]}
                >
                  <AppDatePicker
                    ref={receivedOnRef}
                    className="w-full"
                    disabledDate={(current) =>
                      createFinancialYearDisabledDate(selectedFY)(current)
                    }
                    onChange={handleReceivedDateChange}
                    onTabComplete={() => {
                      // Date filled: on to To Be Received At with its list already open
                      setTimeout(() => {
                        receivedAtSelectRef.current?.focus();
                        setReceivedAtOpen(true);
                      }, 50);
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  className="receive-hl"
                  label={
                    <span className="text-amber-950 font-extrabold text-[15px]">
                      Transit Days
                    </span>
                  }
                  name="transit_days"
                >
                  <InputNumber disabled className="w-full" />
                </Form.Item>
              </Col>

              <Col span={5}>
                <Form.Item
                  className="receive-hl"
                  label={
                    <span className="text-amber-950 font-extrabold text-[15px]">
                      To Be Received At
                    </span>
                  }
                  name="to_be_received_at"
                  rules={[
                    {
                      required: true,
                      message: "Receiving destination is required",
                    },
                  ]}
                >
                  <Select
                    ref={receivedAtSelectRef}
                    open={receivedAtOpen}
                    onDropdownVisibleChange={setReceivedAtOpen}
                    placeholder="Select Location"
                    className="w-full"
                    onChange={handleReceiveLocationTypeChange}
                    // onSelect (not onChange): it also fires when the already-selected option (Direct is the default) is picked again
                    onSelect={(value) => {
                      setReceivedAtOpen(false);
                      if (value === "depo" || value === "both") {
                        // Depot: on to Depot / Branch Name with its list open (the field appears after this change)
                        setTimeout(() => {
                          depoSelectRef.current?.focus();
                          setDepoOpen(true);
                        }, 100);
                      } else {
                        // Direct: straight to the Mark Invoice as Received button
                        focusMarkReceivedButton();
                      }
                    }}
                  >
                    {RECEIVED_AT_OPTIONS.map((opt) => (
                      <Option key={opt.value} value={opt.value}>
                        {opt.label}
                      </Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>

              {/* Direct Place (shown when direct or both) */}
              {(toReceiveAtValue === "direct" ||
                toReceiveAtValue === "both") && (
                <Col span={toReceiveAtValue === "both" ? 5 : 11}>
                  <Form.Item
                    className="receive-hl"
                    label={
                      <span className="text-amber-950 font-extrabold text-[15px]">
                        Direct Receiving Place
                      </span>
                    }
                    name="received_place"
                    rules={[{ required: true, message: "Place is required" }]}
                  >
                    <Input
                      placeholder={DIRECT_TRANSIT_PLACE}
                      className="w-full font-medium"
                    />
                  </Form.Item>
                </Col>
              )}

              {/* Depot Input (shown when depo or both) */}
              {(toReceiveAtValue === "depo" || toReceiveAtValue === "both") && (
                <Col span={toReceiveAtValue === "both" ? 6 : 11}>
                  <Form.Item
                    className="receive-hl"
                    label={
                      <span className="text-amber-950 font-extrabold text-[15px]">
                        Depot / Branch Name
                      </span>
                    }
                    name="depo"
                    rules={[
                      { required: true, message: "Depot/Branch is required" },
                    ]}
                  >
                    <Select
                      ref={depoSelectRef}
                      open={depoOpen}
                      onDropdownVisibleChange={setDepoOpen}
                      onSelect={() => {
                        setDepoOpen(false);
                        focusMarkReceivedButton();
                      }}
                      placeholder="Select Depot / Branch"
                      className="w-full"
                      showSearch
                      optionLabelProp="label"
                      optionFilterProp="filterText"
                      allowClear
                    >
                      {deposList.map((d) => {
                        const displayName = d.name;
                        const shortCode = d.short_name;
                        const labelText = shortCode
                          ? `${displayName} (${shortCode})`
                          : displayName;
                        return (
                          <Option
                            key={d.id || displayName}
                            value={displayName}
                            label={labelText}
                            filterText={`${displayName} ${shortCode || ""}`}
                          >
                            <div className="flex justify-between items-center py-0.5">
                              <span className="font-semibold text-gray-800">
                                {displayName}
                              </span>
                              {shortCode && (
                                <Tag
                                  color="purple"
                                  className="ml-2 font-medium"
                                >
                                  {shortCode}
                                </Tag>
                              )}
                            </div>
                          </Option>
                        );
                      })}
                    </Select>
                  </Form.Item>
                </Col>
              )}
            </Row>
          </Card>

          {/* Items & Claim Details Card */}
          <Card
            size="small"
            style={{ marginBottom: 16, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "12px 16px" } }}
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h6 className="text-amber-700 font-bold text-sm mb-0">
                  Items, Split Receiving & Claim Details
                </h6>
                {toReceiveAtValue === "both" && (
                  <span className="text-xs text-purple-700 font-medium">
                    💡 Both Mode Active: Split quantity into Direct Qty (Place)
                    and Depot Qty.
                  </span>
                )}
              </div>
              <Space align="center">
                <span className="text-xs font-semibold text-amber-800">
                  Quick Batch Claim:
                </span>
                <Select
                  size="small"
                  placeholder="Set all claim reasons"
                  style={{ width: 140 }}
                  onChange={handleApplyBatchClaimReason}
                >
                  {CLAIM_REASONS.map((r) => (
                    <Option key={r} value={r}>
                      {r}
                    </Option>
                  ))}
                </Select>
              </Space>
            </div>

            {/* Table Header based on Destination Mode */}
            <Row
              gutter={8}
              className="pb-2 mb-2 text-amber-900 font-bold text-xs border-b border-amber-200"
            >
              <Col span={toReceiveAtValue === "both" ? 3 : 4}>Item Name</Col>
              <Col span={toReceiveAtValue === "both" ? 1 : 2}>Invoiced Qty</Col>
              <Col span={1}>Inv Unit</Col>
              <Col span={2}>Inv Rate (₹)</Col>
              {toReceiveAtValue === "both" && (
                <>
                  <Col span={2} className="text-amber-900">
                    Direct Qty
                  </Col>
                  <Col span={2} className="text-purple-900">
                    Depo Qty
                  </Col>
                </>
              )}
              <Col span={2}>Claim Reason</Col>
              <Col span={2}>Shortage Qty</Col>
              <Col span={2}>Shortage Unit</Col>
              <Col span={2}>Shortage Rate (₹)</Col>
              <Col span={2}>Claim Amt (₹)</Col>
              <Col span={toReceiveAtValue === "both" ? 3 : 5}>
                Item Narration
              </Col>
            </Row>

            <Form.List name="items">
              {(fields) =>
                fields.map((field) => {
                  const itemsValues = form.getFieldValue("items") || [];
                  const currentItem = itemsValues[field.name] || {};
                  const maxQty = Number(currentItem.invoiced_qty || 0);
                  const isClaimDisabled =
                    !currentItem.claim_reason ||
                    currentItem.claim_reason === "None";
                  const unitOptions =
                    currentItem.unit_options ||
                    getItemUnitOptions(currentItem, productsList);

                  return (
                    <Row
                      key={field.key}
                      gutter={8}
                      align="middle"
                      className="mb-2.5"
                    >
                      {/* 1. Item Name */}
                      <Col span={toReceiveAtValue === "both" ? 3 : 4}>
                        <Tooltip
                          title={currentItem.item_name || "Item Name"}
                          placement="topLeft"
                        >
                          <Form.Item
                            name={[field.name, "item_name"]}
                            style={{ marginBottom: 0 }}
                          >
                            <Input
                              disabled
                              className="bg-gray-50! font-semibold text-gray-900"
                              style={{
                                color: "#111827",
                                WebkitTextFillColor: "#111827",
                                fontWeight: 600,
                              }}
                            />
                          </Form.Item>
                        </Tooltip>
                        <Form.Item
                          name={[field.name, "purchase_invoice_item_id"]}
                          hidden
                        >
                          <Input />
                        </Form.Item>
                      </Col>

                      {/* 2. Invoiced Qty */}
                      <Col span={toReceiveAtValue === "both" ? 1 : 2}>
                        <Form.Item
                          name={[field.name, "invoiced_qty"]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            disabled
                            className="w-full bg-gray-50! font-bold text-center"
                            style={{
                              color: "#111827",
                              WebkitTextFillColor: "#111827",
                            }}
                            precision={2}
                          />
                        </Form.Item>
                      </Col>

                      {/* 3. Invoice Unit */}
                      <Col span={1}>
                        <Form.Item
                          name={[field.name, "unit"]}
                          style={{ marginBottom: 0 }}
                        >
                          <Input
                            disabled
                            className="bg-gray-50! text-center p-0 text-xs font-semibold"
                          />
                        </Form.Item>
                      </Col>

                      {/* 4. Invoice Rate */}
                      <Col span={2}>
                        <Form.Item
                          name={[field.name, "rate"]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            disabled
                            className="w-full bg-gray-50! font-medium text-center"
                            precision={2}
                          />
                        </Form.Item>
                      </Col>

                      {/* Both Mode: Direct Qty & Depo Qty */}
                      {toReceiveAtValue === "both" && (
                        <>
                          <Col span={2}>
                            <Form.Item
                              name={[field.name, "direct_qty"]}
                              style={{ marginBottom: 0 }}
                            >
                              <InputNumber
                                min={0}
                                max={maxQty}
                                precision={2}
                                className="w-full border-amber-400! font-semibold text-amber-900 text-center"
                                placeholder="Direct"
                                onChange={(val) =>
                                  handleItemFieldChange(
                                    field.name,
                                    "direct_qty",
                                    val,
                                  )
                                }
                              />
                            </Form.Item>
                          </Col>

                          <Col span={2}>
                            <Form.Item
                              name={[field.name, "depo_qty"]}
                              style={{ marginBottom: 0 }}
                            >
                              <InputNumber
                                min={0}
                                max={maxQty}
                                precision={2}
                                className="w-full border-purple-400! font-semibold text-purple-900 text-center"
                                placeholder="Depo"
                                onChange={(val) =>
                                  handleItemFieldChange(
                                    field.name,
                                    "depo_qty",
                                    val,
                                  )
                                }
                              />
                            </Form.Item>
                          </Col>
                        </>
                      )}

                      {/* 5. Claim Reason */}
                      <Col span={2}>
                        <Form.Item
                          name={[field.name, "claim_reason"]}
                          style={{ marginBottom: 0 }}
                        >
                          <Select
                            className="w-full font-medium"
                            onChange={(val) =>
                              handleItemFieldChange(
                                field.name,
                                "claim_reason",
                                val,
                              )
                            }
                          >
                            {CLAIM_REASONS.map((r) => (
                              <Option key={r} value={r}>
                                {r}
                              </Option>
                            ))}
                          </Select>
                        </Form.Item>
                      </Col>

                      {/* 6. Shortage Qty */}
                      <Col span={2}>
                        <Form.Item
                          name={[field.name, "claim_qty"]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            disabled={isClaimDisabled}
                            min={0}
                            precision={2}
                            className="w-full border-amber-300! font-semibold text-center"
                            placeholder="0"
                            onChange={(val) =>
                              handleItemFieldChange(
                                field.name,
                                "claim_qty",
                                val,
                              )
                            }
                          />
                        </Form.Item>
                      </Col>

                      {/* 7. Shortage Unit (Base, Lower, Upper units) */}
                      <Col span={2}>
                        <Form.Item
                          name={[field.name, "claim_unit"]}
                          style={{ marginBottom: 0 }}
                        >
                          <Select
                            disabled={isClaimDisabled}
                            placeholder="Select Unit"
                            className="w-full font-medium"
                            onChange={(val) =>
                              handleItemFieldChange(
                                field.name,
                                "claim_unit",
                                val,
                              )
                            }
                          >
                            {unitOptions.map((opt) => (
                              <Option key={opt.value} value={opt.value}>
                                {opt.label}
                              </Option>
                            ))}
                          </Select>
                        </Form.Item>
                      </Col>

                      {/* 8. Shortage Rate (auto-calculated per unit) */}
                      <Col span={2}>
                        <Form.Item
                          name={[field.name, "claim_rate"]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            disabled={isClaimDisabled}
                            className="w-full bg-amber-50/40 font-semibold text-center"
                            placeholder="Rate"
                            precision={2}
                            onChange={(val) =>
                              handleItemFieldChange(
                                field.name,
                                "claim_rate",
                                val,
                              )
                            }
                          />
                        </Form.Item>
                      </Col>

                      {/* 9. Claim Amount */}
                      <Col span={2}>
                        <Form.Item
                          name={[field.name, "claim_amount"]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            disabled
                            className="w-full bg-amber-50! font-bold text-amber-900 text-center"
                            precision={2}
                          />
                        </Form.Item>
                      </Col>

                      {/* 10. Item Narration */}
                      <Col span={toReceiveAtValue === "both" ? 3 : 5}>
                        <Form.Item
                          name={[field.name, "narration"]}
                          style={{ marginBottom: 0 }}
                        >
                          <Input
                            placeholder="Item note"
                            className="w-full text-xs"
                            onChange={(e) =>
                              handleItemFieldChange(
                                field.name,
                                "narration",
                                e.target.value,
                              )
                            }
                          />
                        </Form.Item>
                      </Col>
                    </Row>
                  );
                })
              }
            </Form.List>
          </Card>
        </Form>
      </Modal>

      {/* VIEW DETAILS MODAL */}
      <Modal
        title={
          <div className="flex items-center gap-2">
            <EyeOutlined className="text-amber-600 text-xl" />
            <span className="text-amber-800 text-2xl font-bold">
              Invoice Stock Details: {viewInvoice?.invoice_no}
            </span>
          </div>
        }
        open={viewModalOpen}
        onCancel={() => setViewModalOpen(false)}
        footer={[
          <Button
            key="receive"
            type="primary"
            icon={<CheckCircleOutlined />}
            className="bg-amber-500! hover:bg-amber-600! border-none! font-semibold text-white!"
            onClick={() => {
              const rec = viewInvoice;
              setViewModalOpen(false);
              if (rec) handleOpenReceiveModal(rec, selectedVehicle);
            }}
          >
            {viewInvoice?.status === "Received"
              ? "Edit Receipt"
              : "Record Receipt"}
          </Button>,
          <Button
            key="close"
            onClick={() => setViewModalOpen(false)}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Close
          </Button>,
        ]}
        width={1000}
        destroyOnClose
      >
        {viewInvoice && (
          <div className="space-y-4">
            <Card size="small" className="border-amber-200 bg-amber-50/30">
              <Row gutter={[16, 12]}>
                <Col span={6}>
                  <div className="text-xs text-gray-500">Invoice No & Date</div>
                  <div className="font-bold text-amber-900 text-base">
                    {viewInvoice.invoice_no} (
                    {fmtDate(viewInvoice.invoice_date)})
                  </div>
                </Col>
                <Col span={6}>
                  <div className="text-xs text-gray-500">Invoice Amount</div>
                  <div className="font-bold text-gray-900">
                    {viewInvoice.invoice_amount_display ||
                      `₹${Number(viewInvoice.invoice_amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`}
                  </div>
                </Col>
                <Col span={4}>
                  <div className="text-xs text-gray-500">Transit Days</div>
                  <div className="font-bold text-blue-700">
                    {viewInvoice.transit_days !== "" &&
                    viewInvoice.transit_days !== null &&
                    viewInvoice.transit_days !== undefined
                      ? `${viewInvoice.transit_days} Days`
                      : "-"}
                  </div>
                </Col>
                <Col span={4}>
                  <div className="text-xs text-gray-500">Stock Received On</div>
                  <div className="font-bold text-green-700">
                    {fmtDate(viewInvoice.stock_received_on)}
                  </div>
                </Col>
                <Col span={4}>
                  <div className="text-xs text-gray-500">Destination</div>
                  <div>
                    <Tag color="cyan">
                      {RECEIVED_AT_OPTIONS.find(
                        (o) =>
                          o.value ===
                          String(
                            viewInvoice.to_be_received_at || "direct",
                          ).toLowerCase(),
                      )?.label ||
                        viewInvoice.to_be_received_at ||
                        "Direct Transit Sale"}
                    </Tag>
                  </div>
                </Col>
              </Row>
            </Card>

            <Table
              size="small"
              pagination={false}
              bordered
              dataSource={viewInvoice.items || []}
              rowKey="id"
              columns={[
                {
                  title: "Item Name",
                  dataIndex: "item_name",
                  render: (t) => <span className="font-semibold">{t}</span>,
                },
                {
                  title: "Invoiced Qty",
                  dataIndex: "invoiced_qty",
                  render: (q, r) => `${q} ${r.unit || ""}`,
                },
                {
                  title: "Rate",
                  dataIndex: "rate",
                  render: (rt) => `₹${rt}`,
                },
                {
                  title: "Direct Qty",
                  dataIndex: "direct_qty",
                  render: (dq) =>
                    dq !== null && dq !== undefined && dq !== "" ? dq : "-",
                },
                {
                  title: "Depo Qty",
                  dataIndex: "depo_qty",
                  render: (dpq) =>
                    dpq !== null && dpq !== undefined && dpq !== "" ? dpq : "-",
                },
                {
                  title: "Claim Reason",
                  dataIndex: "claim_reason",
                  render: (cr) => (
                    <Tag color={cr && cr !== "None" ? "volcano" : "default"}>
                      {cr || "None"}
                    </Tag>
                  ),
                },
                {
                  title: "Claim Qty",
                  dataIndex: "claim_qty",
                  render: (cq, r) =>
                    Number(cq) > 0 ? `${cq} ${r.unit || ""}` : "-",
                },
                {
                  title: "Claim Amount",
                  dataIndex: "claim_amount",
                  render: (ca) =>
                    Number(ca) > 0 ? (
                      <span className="font-bold text-red-600">
                        ₹
                        {Number(ca).toLocaleString("en-IN", {
                          minimumFractionDigits: 2,
                        })}
                      </span>
                    ) : (
                      "-"
                    ),
                },
                {
                  title: "Narration",
                  dataIndex: "narration",
                  render: (n) => n || "-",
                },
              ]}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
