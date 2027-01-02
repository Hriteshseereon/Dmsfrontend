import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Table,
  Input,
  Button,
  message,
  Modal,
  Form,
  Select,
  InputNumber,
  Row,
  Col,
  Card,
  Upload,
  Typography,
  Tag,
  Divider,
  Space,
  Tooltip,
  Dropdown,
  AutoComplete,
} from "antd";
import {
  SearchOutlined,
  FilterOutlined,
  PlusOutlined,
  DownloadOutlined,
  UploadOutlined,
  DeleteOutlined,
  EyeOutlined,
  EditOutlined,
  PrinterOutlined,
  DownOutlined,
  TruckOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";

import { exportToExcel } from "../../../../../utils/exportToExcel";
import { balanceCgstSgst } from "../../../../../utils/gstSplit";
import {
  getInvoiceSuppliers,
  getVendors,
  getVendorById,
  getNextPurchaseLrNo,
  getAvailableVehicles,
  getSoudaRates,
  getFreightLocations,
  getPurchaseInvoices,
  createPurchaseInvoice,
  updatePurchaseInvoice,
  getproductbyVendor,
  getAllTransport,
  getPurchaseContract,
} from "../../../../../api/purchase";
import { getAllTransport as getMasterTransporters } from "../../../../../api/transport";
import { getAllVehicles } from "../../../../../api/vehiclemaster";
import {
  createFinancialYearDisabledDate,
  useSelectedFinancialYear,
} from "../../../../../utils/financialYearValidation";
import AppDatePicker from "../../../../../components/AppDatePicker";
import useSessionStore from "../../../../../store/sessionStore";
import { roundInvoiceTotal } from "../../../helpers/roundOff";
import {
  getDispatchFromOptions,
  getDispatchToOptions,
  lookupDispatchRoute,
} from "../../../../../api/dispatchdistance";
import PurchaseTdsPanel from "./PurchaseTdsPanel";
import { getProducts } from "../../../../../api/product";

dayjs.extend(customParseFormat);

const { Option } = Select;
const { Text } = Typography;

const parseApiDate = (value) => {
  if (!value) return null;

  let d = dayjs(value, "DD-MM-YYYY", true);
  if (d.isValid()) return d;

  // The Rate (Souda) list sends the contract date as DD/MM/YYYY (30/04/2026). Without this the fallback below reads
  // it as MM/DD: 30/04/2026 was no date at all (blank) and 01/05/2026 became 05-01-2026.
  d = dayjs(value, "DD/MM/YYYY", true);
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

// Rate list (By Contract): what tells one contract's rate from another's. It is the value of every option, never the
// rate itself: two contracts can have the same rate, and antd finds the clicked option by its value, so a rate as the
// value made a click on one contract pick the other one.
const rateOptionId = (r) =>
  String(r.purchase_contract_item_id || `${r.souda_no}_${r.rate}`);

// Payment due days of a supplier (Supplier Master "Due Days Limit"); a supplier without one keeps the old 10 days
const DEFAULT_DUE_DAYS = 10;
const dueDaysOfSupplier = (supplier) => {
  const n = supplier?.due_days_limit;
  return n === null || n === undefined || n === "" || !Number.isFinite(Number(n))
    ? DEFAULT_DUE_DAYS
    : Number(n);
};

// "One Time Transport", however it is spelled in the Transport Master ("One-Time Transport", "ONE TIME")
const isOneTimeTransport = (name) => /one[\s_-]*time/i.test(String(name || ""));

// Two-line column titles (the <br /> keeps them on two lines even though headers are no-wrap) -> narrower columns
const twoLineTitle = (first, second) => (
  <span className="text-amber-700 font-semibold leading-tight inline-block">
    {first}
    <br />
    {second}
  </span>
);

// Keeps every cell and header of a table on a single line
const withNoWrap = (cols) =>
  cols.map((col) => ({
    ...col,
    onCell: () => ({ style: { whiteSpace: "nowrap" } }),
    onHeaderCell: () => ({ style: { whiteSpace: "nowrap" } }),
  }));

// Column widths of the item rows (header, rows and total row share them). minmax(0, ...) lets every column
// shrink with the window so the whole row fits on one line; Net Wt (Kg) is wide enough for "20000.000",
// while Item Name is wide and Rate (Souda), Taxable Amt and Total Amount are kept compact.
// Order: item | avail qty | invoice qty | unit | net wt | gst % | rate | taxable | sgst | cgst | igst | total | action
const ITEM_GRID_COLUMNS =
  "minmax(0,3fr) minmax(0,0.7fr) minmax(0,0.85fr) minmax(0,0.65fr) minmax(0,1.15fr) minmax(0,0.55fr) minmax(0,0.95fr) minmax(0,1fr) minmax(0,0.8fr) minmax(0,0.8fr) minmax(0,0.8fr) minmax(0,1.1fr) 56px";

// LR numbers are written like "SR/HLD/0001" - in By Contract mode the field starts with the prefix
// and the user only types the number after it.
const LR_PREFIX = "SR/HLD/";

// Same rules as the server: a supplier's "LS Serial" (Supplier Master) decides the LR prefix.
//   "BHD" -> "LR/BHD/"   "LR/BHD" or "LR/BHD/" -> "LR/BHD/"   "LR/BHD/001" -> "LR/BHD/"   blank -> "SR/HLD/"
const lrPrefixFromSerial = (serial) => {
  const raw = String(serial || "").trim();
  if (!raw) return LR_PREFIX;
  const withNumber = raw.match(/^(.*\/)(\d+)$/);
  if (withNumber) return withNumber[1].toUpperCase();
  if (raw.includes("/")) {
    const up = raw.toUpperCase();
    return up.endsWith("/") ? up : `${up}/`;
  }
  return `LR/${raw.toUpperCase()}/`;
};
// A value that is only a prefix ("LR/BHD/") means no number was entered yet.
const isBareLrPrefix = (value) => /\/$/.test(String(value || "").trim());

// LR numbers are written with 4 digits (SR/HLD/0053): a typed 53 or 053 becomes 0053
const padLrNo = (value) => {
  const m = String(value || "").trim().match(/^(.*\/)(\d{1,3})$/);
  return m ? `${m[1]}${m[2].padStart(4, "0")}` : value;
};

// GST of an item is CGST + SGST (supplier GST no. starts with 21) or IGST - never both. Invoices saved by the older
// server code have all three on the item (IGST = CGST + SGST); the edit window shows only the one that applies.
const cleanSavedTaxes = (sgst, cgst, igst, supplierGst) => {
  const split = sgst + cgst;
  if (igst > 0 && split > 0 && Math.abs(igst - split) <= 0.05) {
    return String(supplierGst || "").trim().startsWith("21")
      ? { sgst, cgst, igst: 0 }
      : { sgst: 0, cgst: 0, igst };
  }
  return { sgst, cgst, igst };
};

// Item weights are held in Ton. 6 decimals keeps the grams while calculating (shown in Kg as 0.000);
// the server columns accept only 3 Ton decimals, so the payload is rounded to that.
const NET_WT_CALC_DECIMALS = 6;
const NET_WT_SAVE_DECIMALS = 3;
const roundTon = (value, decimals = NET_WT_CALC_DECIMALS) =>
  Number(Number(value || 0).toFixed(decimals));
const tonToKgText = (ton) =>
  ton === null || ton === undefined || ton === "" ? "" : (Number(ton) * 1000).toFixed(3);

// The Item Master holds the weight of one unit in Kg (and in grams). A Purchase Contract keeps only a
// 2-decimal copy of the net weight (0.455 Kg becomes 0.46) and no gross weight, so the master comes first.
const BULK_UNITS = ["MT", "TON", "TONS"];
const productWeightKg = (product, kind) => {
  const kg = Number(product?.[`${kind}_weight`] || 0);
  const fromGram = Number(product?.[`${kind}_weight_gram`] || 0) / 1000;
  // grams carry more detail, as long as both describe the same weight
  return fromGram > 0 && (!kg || Math.abs(fromGram - kg) < 0.001) ? fromGram : kg;
};
// Net and gross weight of one unit, in Ton. `sources` are tried in order
const unitWeightsTon = (unit, ...sources) => {
  const unitName = String(unit || "").trim().toUpperCase();
  const isBulk = BULK_UNITS.includes(unitName);
  const pick = (kind) => {
    for (const source of sources) {
      const kg = productWeightKg(source, kind);
      // on a bulk unit a small figure such as 1 means "1 Ton", not 1 Kg
      if (kg > 0) return isBulk && kg <= 5 ? kg * 1000 : kg;
    }
    return 0;
  };
  const netKg = pick("net") || (isBulk ? 1000 : unitName === "KG" ? 1 : 0);
  const grossKg = pick("gross") || netKg;
  return { net: netKg / 1000, gross: grossKg / 1000 };
};
// The server keeps 3 Ton decimals. When the weight worked out from the Item Master matches the saved one
// within that rounding, the exact figure (with its grams) is shown again
const restoreGrams = (savedTon, exactTon) =>
  exactTon > 0 && Math.abs(exactTon - savedTon) <= 0.0005 + 1e-9 ? roundTon(exactTon) : savedTon;

// The server fails on a save whose request is above 2.5 MB, so Invoice Copy and LR Copy together must
// stay below it (the small margin is for the rest of the form)
const MAX_UPLOAD_TOTAL_BYTES = 2.4 * 1024 * 1024;
const toMbText = (bytes) => `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
const checkUploadSize = (file, otherFile) => {
  const total = file.size + (otherFile?.size || 0);
  if (total <= MAX_UPLOAD_TOTAL_BYTES) return true;
  message.error(
    file.size > MAX_UPLOAD_TOTAL_BYTES
      ? `File is too large (${toMbText(file.size)}). Maximum allowed is 2.4 MB.`
      : `Invoice Copy and LR Copy together must be under 2.4 MB (selected: ${toMbText(total)}).`,
  );
  return false;
};

// An invoice counts as "uploaded" only when its copy file really exists
const hasInvoiceCopy = (inv) => Boolean(inv.invoice_copy_url || inv.invoice_copy || inv.file);

// What the list shows as an invoice's amount: the Grand Total (Total after round off). An invoice saved
// before Grand Total existed (0) falls back to its Total Amount.
const invoiceGrandTotal = (inv) => {
  const grand = Number(inv?.grand_total);
  return grand > 0 ? grand : Number(inv?.total_amount || 0);
};
const lrCopyUrl = (inv) => inv?.lr_copy_url || inv?.lr_copy || null;
// Invoices of the same supplier under the same LR No belong together; null when there is no LR No
const lrGroupKey = (inv) => {
  const lr = String(inv.lr_no || "").trim().toLowerCase();
  if (!lr || lr === "-" || isBareLrPrefix(lr)) return null;
  const supplier = String(inv.supplier_name || inv.vendor_name || inv.vendor || "")
    .trim()
    .toLowerCase();
  return `${supplier}___${lr}`;
};
const countInvoiceCopies = (invoices) => {
  const uploaded = invoices.filter(hasInvoiceCopy).length;
  return { uploaded, pending: invoices.length - uploaded };
};

export default function PurchaseInvoice() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");

  // Modal and Form controls
  const [modalOpen, setModalOpen] = useState(false);
  const [invoiceCreationMode, setInvoiceCreationMode] = useState("with_flow"); // "with_flow" | "by_contract"
  const [editingId, setEditingId] = useState(null);
  const [editingRecordDocUrl, setEditingRecordDocUrl] = useState(null);
  const [supplierInvoicesModalOpen, setSupplierInvoicesModalOpen] =
    useState(false);
  const [selectedMergedSupplier, setSelectedMergedSupplier] = useState(null);
  const [viewModal, setViewModal] = useState(false);
  const [viewRecord, setViewRecord] = useState(null);
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  // Lists for dropdown selections
  const [suppliers, setSuppliers] = useState([]);
  const [allVendorsList, setAllVendorsList] = useState([]);
  const [availableVehicles, setAvailableVehicles] = useState([]);
  const [transportersList, setTransportersList] = useState([]);
  const [masterVehiclesList, setMasterVehiclesList] = useState([]);
  const [vendorProducts, setVendorProducts] = useState([]);
  const [customVehicleInput, setCustomVehicleInput] = useState("");
  const [customTransporterInput, setCustomTransporterInput] = useState("");
  const [soudaRatesMap, setSoudaRatesMap] = useState({}); // keyed by item_name
  const [fileList, setFileList] = useState([]);
  // LR copy upload (sits next to the invoice copy upload)
  const [lrFileList, setLrFileList] = useState([]);
  const [editingRecordLrUrl, setEditingRecordLrUrl] = useState(null);

  // Dispatch From / To dropdowns (By Contract) come from the Distance Master
  const [dispatchFromOptions, setDispatchFromOptions] = useState([]);
  const [dispatchToOptions, setDispatchToOptions] = useState([]);
  // Which item row's dropdown is open (opened automatically after Payment Due Date)
  const [openItemIdx, setOpenItemIdx] = useState(null);
  // Row whose Rate Selection (Souda) list is open - opened by code after the quantity is entered
  const [openRateIdx, setOpenRateIdx] = useState(null);
  // Transport Name list: opened by code when the cursor arrives from LR Date
  const [transportOpen, setTransportOpen] = useState(false);
  // Despatch From / Ship To lists (By Contract): opened by code when the cursor leaves the items
  const dispatchFromRef = useRef(null);
  const shipToRef = useRef(null);
  const [dispatchFromOpen, setDispatchFromOpen] = useState(false);
  const [shipToOpen, setShipToOpen] = useState(false);

  // Form field focus and navigation refs
  const lrNoRef = useRef(null);
  // Supplier Name: its list opens by itself when the Add New form has opened
  const supplierSelectRef = useRef(null);
  const [supplierOpen, setSupplierOpen] = useState(false);
  // The LR No as it was when the cursor came in: it is made 4 digits (0053) only when the user changed it
  const lrFocusValueRef = useRef("");
  // Enter moves on when it is RELEASED, and only in the field where it was PRESSED. Picking a list option with Enter
  // moves the cursor on after a moment, and the key-up of that same Enter used to land on the next field and push
  // the cursor one field too far (e.g. Vehicle No -> E-waybill Date, skipping E-waybill No).
  const enterDownRef = useRef({});
  const enterDown = (key) => (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      enterDownRef.current[key] = true;
    }
  };
  const enterUp = (key, e) => {
    if (e.key !== "Enter") return false;
    const pressedHere = Boolean(enterDownRef.current[key]);
    enterDownRef.current[key] = false;
    return pressedHere;
  };
  // Counts supplier changes so a slow "next LR No" answer for an earlier supplier is ignored
  const lrFetchSeqRef = useRef(0);
  const lrDateRef = useRef(null);
  const transportSelectRef = useRef(null);
  const itemSelectRefs = useRef([]);
  const qtyInputRefs = useRef([]);
  // True while E-waybill Date simply follows LR Date; becomes false once the user types their own
  const ewaybillFollowsLrRef = useRef(true);
  // Same for Invoice Date (and the Payment Due Date derived from it)
  const invoiceFollowsLrRef = useRef(true);
  const vehicleSelectRef = useRef(null);
  const [vehicleDropdownOpen, setVehicleDropdownOpen] = useState(false);
  const ewaybillNoRef = useRef(null);
  const ewaybillDateRef = useRef(null);
  const invoiceNoRef = useRef(null);
  const invoiceDateRef = useRef(null);
  const paymentDueDateRef = useRef(null);
  const rateSelectRefs = useRef([]);
  // When an expired contract was last clicked in a Rate list (that list is then kept open for another pick)
  const expiredPickAtRef = useRef(0);
  // Item Master by product id (for the weights), loaded when an invoice form is opened
  const productMasterRef = useRef(Promise.resolve(new Map()));

  const selectedFY = useSelectedFinancialYear();

  // "One Time Transport" (a Transport Master entry for occasional transporters): its Vehicle No is typed by hand
  const watchedTransportName = Form.useWatch("transport_name", form);

  // Payment Due Date = date + the chosen supplier's Due Days Limit (Supplier Master)
  const addDueDays = (date) => {
    const supplierId = form.getFieldValue("vendor");
    const supplier = [...(allVendorsList || []), ...(suppliers || [])].find(
      (s) => supplierId && String(s.id) === String(supplierId),
    );
    return date.add(dueDaysOfSupplier(supplier), "day");
  };
  const isOneTimeTransportSelected = isOneTimeTransport(watchedTransportName);

  // Known vehicles gathered from vehicle master + available vehicles + past table data for By Contract mode
  const allKnownVehicles = useMemo(() => {
    const set = new Set();
    (masterVehiclesList || []).forEach((v) => {
      const vNo =
        v?.vehicle_number ||
        v?.vehicle_no ||
        v?.vehicleNo ||
        (typeof v === "string" ? v : "");
      if (vNo && String(vNo).trim() && String(vNo).trim() !== "-") {
        set.add(String(vNo).trim());
      }
    });
    (availableVehicles || []).forEach((v) => {
      const vNo = v?.vehicle_no || v?.vehicle_number;
      if (vNo && String(vNo).trim() && String(vNo).trim() !== "-") {
        set.add(String(vNo).trim());
      }
    });
    (data || []).forEach((d) => {
      const vNo = d?.vehicle_no || d?.vehicle_number;
      if (vNo && String(vNo).trim() && String(vNo).trim() !== "-") {
        set.add(String(vNo).trim());
      }
    });
    return Array.from(set).map((vNo) => ({ value: vNo, label: vNo }));
  }, [masterVehiclesList, availableVehicles, data]);

  // Known transporters gathered from transport master + available vehicles + past table data
  const allKnownTransporters = useMemo(() => {
    const set = new Set();
    (transportersList || []).forEach((t) => {
      const name =
        t?.registered_name ||
        t?.name ||
        t?.transporter_name ||
        t?.company_name ||
        t?.agency_name ||
        (typeof t === "string" ? t : "");
      if (name && String(name).trim() && String(name).trim() !== "-") {
        set.add(String(name).trim());
      }
    });
    (availableVehicles || []).forEach((v) => {
      if (
        v?.transport_name &&
        String(v.transport_name).trim() &&
        v.transport_name !== "-"
      ) {
        set.add(String(v.transport_name).trim());
      }
    });
    (data || []).forEach((d) => {
      if (
        d?.transport_name &&
        String(d.transport_name).trim() &&
        d.transport_name !== "-"
      ) {
        set.add(String(d.transport_name).trim());
      }
    });
    // The transporters used most in the invoices made so far come first, the rest keep their order
    const used = {};
    (data || []).forEach((d) => {
      const name = String(d?.transport_name || "").trim();
      if (name && name !== "-") used[name] = (used[name] || 0) + 1;
    });
    const names = Array.from(set);
    const position = new Map(names.map((n, i) => [n, i]));
    names.sort(
      (a, b) =>
        (used[b] || 0) - (used[a] || 0) || position.get(a) - position.get(b),
    );
    return names.map((tName) => ({ value: tName, label: tName }));
  }, [transportersList, availableVehicles, data]);

  // Helper to determine if an invoice has all 3 required elements complete:
  // 1. E-waybill No, 2. E-waybill Date, 3. Uploaded Document
  const isInvoiceComplete = (inv) => {
    const hasEwaybillNo = Boolean(
      inv.ewaybill_no &&
      String(inv.ewaybill_no).trim() !== "" &&
      String(inv.ewaybill_no).toLowerCase() !== "pending",
    );
    const hasEwaybillDate = Boolean(inv.ewaybill_date);
    return hasEwaybillNo && hasEwaybillDate && hasInvoiceCopy(inv);
  };

  // Grouping and merging logic:
  // ONLY merge into a consolidated row if supplier_name, lr_no, AND vehicle_no are ALL IDENTICAL
  const processedTableData = useMemo(() => {
    const consolidatedGroups = {};
    const pendingList = [];

    (data || []).forEach((item) => {
      const isComplete = isInvoiceComplete(item);
      if (!isComplete) {
        // If any required field is pending, show individually
        pendingList.push({
          ...item,
          isMergedRow: false,
        });
      } else {
        // Group ONLY when supplier_name, lr_no, AND vehicle_no are ALL same!
        const supplierKey = String(
          item.supplier_name || item.vendor_name || item.vendor || "",
        ).trim().toLowerCase();
        const lrKey = String(item.lr_no || "").trim().toLowerCase();
        const vehicleKey = String(item.vehicle_no || "").trim().toLowerCase();
        const compositeKey = `${supplierKey}___${lrKey}___${vehicleKey}`;

        if (!consolidatedGroups[compositeKey]) {
          consolidatedGroups[compositeKey] = {
            vendor: item.vendor,
            supplier_name: item.supplier_name || item.vendor_name || "",
            place: item.place || "",
            lr_no: item.lr_no || "-",
            lr_date: item.lr_date || null,
            transport_name: item.transport_name || "-",
            vehicle_no: item.vehicle_no || "-",
            items: [],
          };
        }
        consolidatedGroups[compositeKey].items.push(item);
      }
    });

    const result = [];

    // For groups where Supplier Name, LR No, AND Vehicle No are all identical:
    Object.keys(consolidatedGroups).forEach((key) => {
      const group = consolidatedGroups[key];
      if (group.items.length >= 2) {
        // Merge into single consolidated row
        const totalQty = group.items.reduce(
          (sum, i) => sum + Number(i.total_qty || 0),
          0,
        );
        const totalAmount = group.items.reduce(
          (sum, i) => sum + Number(i.total_amount || 0),
          0,
        );
        const grandTotalSum = group.items.reduce((sum, i) => sum + invoiceGrandTotal(i), 0);
        const totalNetWeight = group.items.reduce(
          (sum, i) => sum + Number(i.total_net_weight || 0),
          0,
        );

        result.push({
          id: `merged_${key}`,
          isMergedRow: true,
          supplier_name: group.supplier_name,
          vendor: group.vendor,
          place: group.place,
          lr_no: group.lr_no,
          lr_date: group.lr_date,
          transport_name: group.transport_name,
          vehicle_no: group.vehicle_no,
          ewaybill_no: group.items.every((i) => i.ewaybill_no) ? "All Updated" : "Updated",
          ewaybill_date: group.items[0]?.ewaybill_date || null,
          invoice_no: `${group.items.length} Invoices`,
          invoice_date: group.items[0]?.invoice_date || null,
          total_qty: Number(totalQty.toFixed(3)),
          total_amount: Number(totalAmount.toFixed(2)),
          grand_total: Number(grandTotalSum.toFixed(2)),
          total_net_weight: Number(totalNetWeight.toFixed(3)),
          payment_due_date: group.items[0]?.payment_due_date || null,
          invoice_upload_status: "Uploaded",
          underlyingRecords: group.items,
        });
      } else if (group.items.length === 1) {
        // Single invoice remains individual row
        result.push({
          ...group.items[0],
          isMergedRow: false,
        });
      }
    });

    // Add pending list
    result.push(...pendingList);

    // Newest invoice on top: by Invoice Date, then by the time it was created (a merged row uses its
    // newest invoice). Without this the merged / complete rows would all sit above the pending ones.
    const sortStamp = (row) => {
      const recs = row.isMergedRow ? row.underlyingRecords || [] : [row];
      let invDate = 0;
      let created = 0;
      recs.forEach((rec) => {
        const d = parseApiDate(rec.invoice_date);
        if (d && d.valueOf() > invDate) invDate = d.valueOf();
        const c = rec.created_at ? dayjs(rec.created_at).valueOf() : 0;
        if (c && c > created) created = c;
      });
      return { invDate, created };
    };
    return result
      .map((row) => ({ row, ...sortStamp(row) }))
      .sort((a, b) => b.invDate - a.invDate || b.created - a.created)
      .map((x) => x.row);
  }, [data]);

  // Invoice copies uploaded / pending per LR No, counted over every invoice (merged or still separate)
  const lrCopyCounts = useMemo(() => {
    const groups = new Map();
    (data || []).forEach((inv) => {
      const key = lrGroupKey(inv);
      if (!key) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(inv);
    });
    return new Map([...groups].map(([key, list]) => [key, countInvoiceCopies(list)]));
  }, [data]);

  // LR copy per LR No: uploading it on any one invoice covers all of them
  const lrCopyByGroup = useMemo(() => {
    const copies = new Map();
    (data || []).forEach((inv) => {
      const key = lrGroupKey(inv);
      const url = lrCopyUrl(inv);
      if (key && url && !copies.has(key)) copies.set(key, url);
    });
    return copies;
  }, [data]);

  useEffect(() => {
    fetchInvoices();
    fetchSuppliers();
  }, []);

  const fetchSuppliers = async () => {
    try {
      const [invSuppliersRes, vendorsRes, transRes, masterTransRes, vehiclesRes] =
        await Promise.allSettled([
          getInvoiceSuppliers(),
          getVendors(),
          getAllTransport(),
          getMasterTransporters(),
          getAllVehicles(),
        ]);
      const rawInv =
        invSuppliersRes.status === "fulfilled" ? invSuppliersRes.value : [];
      const rawVendors =
        vendorsRes.status === "fulfilled" ? vendorsRes.value : [];
      const rawTrans =
        transRes.status === "fulfilled" ? transRes.value : [];
      const rawMasterTrans =
        masterTransRes.status === "fulfilled" ? masterTransRes.value : [];
      const rawVehicles =
        vehiclesRes.status === "fulfilled" ? vehiclesRes.value : [];

      const invSuppliers = Array.isArray(rawInv)
        ? rawInv
        : rawInv?.data || rawInv?.results || [];
      const vendors = Array.isArray(rawVendors)
        ? rawVendors
        : rawVendors?.data || rawVendors?.results || [];
      const t1 = Array.isArray(rawTrans)
        ? rawTrans
        : rawTrans?.data || rawTrans?.results || [];
      const t2 = Array.isArray(rawMasterTrans)
        ? rawMasterTrans
        : rawMasterTrans?.data || rawMasterTrans?.results || [];
      setTransportersList([...t1, ...t2]);

      const vList = Array.isArray(rawVehicles)
        ? rawVehicles
        : rawVehicles?.data || rawVehicles?.results || [];
      setMasterVehiclesList(vList);

      // Merge vendor details (GSTIN, city, address) into suppliers list for complete auto-fill
      const formatSupplierList = (list) =>
        list.map((s) => {
          const sId = String(s.id || s.vendor_id || "");
          const sName = String(s.name || s.company_name || "")
            .trim()
            .toLowerCase();

          const matchingVendor = vendors.find((v) => {
            const vId = String(v.id || v.vendor_id || "");
            const vName = String(v.name || v.company_name || "")
              .trim()
              .toLowerCase();
            return (
              (sId && vId && sId === vId) || (sName && vName && sName === vName)
            );
          });

          const resolvedGst =
            s.gst_number ||
            s.gst_no ||
            s.gstin ||
            s.supplier_gst ||
            s.business_details?.gstin ||
            s.business_details?.gstin_no ||
            matchingVendor?.business_details?.gstin ||
            matchingVendor?.business_details?.gstin_no ||
            matchingVendor?.gstin ||
            matchingVendor?.gst_number ||
            matchingVendor?.gst_no ||
            matchingVendor?.gst ||
            "";
          const resolvedCity =
            s.city ||
            s.place ||
            s.location ||
            s.addresses?.[0]?.city ||
            s.addresses?.[0]?.location ||
            s.addresses?.[0]?.district ||
            matchingVendor?.addresses?.[0]?.city ||
            matchingVendor?.addresses?.[0]?.location ||
            matchingVendor?.addresses?.[0]?.district ||
            matchingVendor?.city ||
            matchingVendor?.place ||
            "";
          return {
            ...s,
            id: s.id || matchingVendor?.id,
            name: s.name || matchingVendor?.name || matchingVendor?.company_name,
            gst_number: resolvedGst,
            supplier_gst: resolvedGst,
            city: resolvedCity,
            place: resolvedCity,
          };
        });

      const mergedWithFlowSuppliers = formatSupplierList(
        invSuppliers.length > 0 ? invSuppliers : vendors,
      );
      const mergedAllVendors = formatSupplierList(vendors);

      setSuppliers(mergedWithFlowSuppliers);
      setAllVendorsList(mergedAllVendors);
    } catch (error) {
      console.error("Error fetching suppliers:", error);
    }
  };

  const fetchInvoices = async (filters = {}) => {
    try {
      setLoading(true);
      const res = await getPurchaseInvoices(filters);
      const list = Array.isArray(res) ? res : res?.data || [];
      setData(list);
    } catch (error) {
      console.error("Error fetching invoices:", error);
      message.error("Failed to load purchase invoices");
    } finally {
      setLoading(false);
    }
  };

  // Calculate Intra-state (Odisha '21') vs Inter-state (Outside Odisha) Taxes
  const calculateItemTaxes = (taxableAmount, gstPercent, supplierGst) => {
    const isOdisha = String(supplierGst || "").trim().startsWith("21");
    const gstRate = Number(gstPercent || 0);
    const taxable = Number(taxableAmount || 0);

    if (isOdisha) {
      const halfRate = gstRate / 2;
      const cgst = Number(((taxable * halfRate) / 100).toFixed(2));
      const sgst = Number(((taxable * halfRate) / 100).toFixed(2));
      const totalTax = Number((cgst + sgst).toFixed(2));
      return {
        sgst_amount: sgst,
        cgst_amount: cgst,
        igst_amount: 0,
        total_amount: Number((taxable + totalTax).toFixed(2)),
      };
    } else {
      const igst = Number(((taxable * gstRate) / 100).toFixed(2));
      return {
        sgst_amount: 0,
        cgst_amount: 0,
        igst_amount: igst,
        total_amount: Number((taxable + igst).toFixed(2)),
      };
    }
  };

  // Dispatch From options + the Dispatch To options of the selected place (Distance Master)
  const loadDispatchOptions = async (dispatchFrom) => {
    try {
      const [fromList, toList] = await Promise.all([
        getDispatchFromOptions(),
        dispatchFrom ? getDispatchToOptions(dispatchFrom) : Promise.resolve([]),
      ]);
      setDispatchFromOptions(fromList);
      setDispatchToOptions(toList);
    } catch (error) {
      console.warn("Could not load dispatch options:", error);
    }
  };

  const handleDispatchFromChange = async (dispatchFrom) => {
    // A different start place means the old destination / distance no longer apply
    form.setFieldsValue({
      ship_to: undefined,
      distance_km: undefined,
      dispatch_from_pincode: undefined,
      ship_to_pincode: undefined,
    });
    setDispatchToOptions([]);
    if (!dispatchFrom) return;
    try {
      setDispatchToOptions(await getDispatchToOptions(dispatchFrom));
    } catch (error) {
      console.warn("Could not load dispatch-to options:", error);
    }
  };

  // The supplier's own location (its city, the "Place" field) is where the goods are despatched from, so
  // Despatch From shows it as soon as the supplier is known. By Contract also loads the Ship To list of that place.
  const applySupplierPlaceAsDispatchFrom = (city) => {
    const place = String(city || "").trim();
    if (!place || form.getFieldValue("dispatch_from") === place) return;
    form.setFieldsValue({ dispatch_from: place });
    if (invoiceCreationMode === "by_contract") handleDispatchFromChange(place);
  };

  const handleDispatchToChange = async (dispatchTo) => {
    form.setFieldsValue({
      distance_km: undefined,
      dispatch_from_pincode: undefined,
      ship_to_pincode: undefined,
    });
    const dispatchFrom = form.getFieldValue("dispatch_from");
    if (!dispatchFrom || !dispatchTo) return;
    try {
      const route = await lookupDispatchRoute(dispatchFrom, dispatchTo);
      const km = route ? route.distance_km : null;
      // The user may have changed the places while the lookup was running
      if (
        form.getFieldValue("dispatch_from") !== dispatchFrom ||
        form.getFieldValue("ship_to") !== dispatchTo
      ) {
        return;
      }
      if (!route) {
        message.warning(
          `No distance found for ${dispatchFrom} to ${dispatchTo}. Add it in Master Data > Group Master > Distance Master.`,
        );
        return;
      }
      form.setFieldsValue({
        ...(km !== null ? { distance_km: km } : {}),
        dispatch_from_pincode: route.dispatch_from_pincode,
        ship_to_pincode: route.dispatch_to_pincode,
      });
    } catch (error) {
      console.warn("Could not look up distance:", error);
    }
  };

  // Focus a row's Rate Selection (Souda) and open its list so the user can just pick
  const goToRateSelect = (rowIdx) => {
    setTimeout(() => {
      rateSelectRefs.current[rowIdx]?.focus();
      setOpenRateIdx(rowIdx);
    }, 30);
  };

  const loadProductMaster = () => {
    productMasterRef.current = getProducts()
      .then((list) => new Map((list || []).map((p) => [String(p.id), p])))
      .catch((error) => {
        console.warn("Could not load the Item Master weights:", error);
        return new Map();
      });
    return productMasterRef.current;
  };

  // Items a supplier can be billed for: its own products plus whatever is on its purchase contracts
  const loadVendorProductList = async (supplierId) => {
    const [prodRes, contractRes] = await Promise.allSettled([
      getproductbyVendor(supplierId),
      getPurchaseContract(),
    ]);

    let productsList = [];
    if (prodRes.status === "fulfilled") {
      const pData = prodRes.value?.products || prodRes.value?.data || prodRes.value || [];
      if (Array.isArray(pData)) productsList = [...pData];
    }

    if (contractRes.status === "fulfilled") {
      const cData = contractRes.value?.data || contractRes.value || [];
      const vendorContracts = Array.isArray(cData)
        ? cData.filter(
            (c) => String(c.vendor || c.vendor_id || c.company_group_id) === String(supplierId),
          )
        : [];
      vendorContracts.forEach((vc) => {
        (vc.items || []).forEach((it) => {
          const itName = it.product_name || it.product?.product_name || it.item_name;
          const itId = it.product_id || it.product?.product_id || it.product?.id || it.product;
          if (itName && !productsList.some((p) => (p.name || p.product_name) === itName)) {
            productsList.push({
              id: itId,
              product_id: itId,
              name: itName,
              product_name: itName,
              base_unit: it.unit || it.uom || it.base_unit || "",
              gst_percentage: it.gst_percent || it.gst_percentage || 5,
              gross_weight: it.gross_weight || it.gross_weight_kg || 0,
              net_weight: it.net_weight || it.net_weight_kg || 0,
            });
          }
        });
      });
    }
    return productsList;
  };

  const handleSupplierChange = async (supplierId) => {
    // Reset dependant fields with default dispatch_from: "Haldia"
    form.setFieldsValue({
      vehicle_no: undefined,
      lr_no: invoiceCreationMode === "by_contract" ? LR_PREFIX : "",
      // By Contract: LR date is always today unless changed (E-waybill date follows it)
      lr_date: invoiceCreationMode === "by_contract" ? dayjs() : null,
      ...(invoiceCreationMode === "by_contract" && ewaybillFollowsLrRef.current
        ? { ewaybill_date: dayjs() }
        : {}),
      ...(invoiceCreationMode === "by_contract" && invoiceFollowsLrRef.current
        ? { invoice_date: dayjs(), payment_due_date: dayjs().add(10, "day") }
        : {}),
      transport_name: "",
      place: "",
      supplier_gst: "",
      gross_weight: undefined,
      // By Contract keeps the Dispatch From / To / Distance the user picked from the master
      ...(invoiceCreationMode === "by_contract"
        ? {}
        : { dispatch_from: "Haldia", ship_to: "" }),
      items: [],
      total_qty: 0,
      total_net_wt: 0,
      total_taxable_amount: 0,
      total_sgst: 0,
      total_cgst: 0,
      total_igst: 0,
      total_igst_amount: 0,
      total_amount: 0,
      round_off_amount: 0,
      grand_total: 0,
    });
    setSoudaRatesMap({});
    setAvailableVehicles([]);
    setVendorProducts([]);
    setCustomVehicleInput("");

    // By Contract: supplier GST / place are filled automatically, so the next field the user has to
    // type into is LR No. Move there right away (not after the vendor products / contracts finish
    // loading, which can take seconds and would leave the cursor stuck on the supplier box). The small
    // delay lets the supplier dropdown finish closing first, otherwise it takes the focus back.
    if (invoiceCreationMode === "by_contract") {
      setTimeout(() => lrNoRef.current?.focus({ cursor: "end" }), 50);
    }

    const suppliersPool =
      invoiceCreationMode === "by_contract" && allVendorsList.length > 0
        ? allVendorsList
        : suppliers;
    const selectedSupplier = suppliersPool.find(
      (s) => s.id === supplierId || String(s.id) === String(supplierId),
    );
    if (!selectedSupplier) return;

    // Set auto-filled supplier name, supplier GST, and supplier's city as place
    let supplierCity =
      selectedSupplier.city ||
      selectedSupplier.place ||
      selectedSupplier.location ||
      "";
    let supplierGst =
      selectedSupplier.supplier_gst ||
      selectedSupplier.gst_number ||
      selectedSupplier.gst_no ||
      selectedSupplier.gstin ||
      selectedSupplier.business_details?.gstin ||
      selectedSupplier.business_details?.gstin_no ||
      "";

    form.setFieldsValue({
      supplier_name: selectedSupplier.name,
      supplier_gst: supplierGst,
      place: supplierCity,
    });
    // Payment Due Date follows the supplier's Due Days Limit
    const invDateNow = parseApiDate(form.getFieldValue("invoice_date"));
    if (invDateNow && invDateNow.isValid()) {
      form.setFieldsValue({
        payment_due_date: invDateNow.add(dueDaysOfSupplier(selectedSupplier), "day"),
      });
    }
    applySupplierPlaceAsDispatchFrom(supplierCity);

    // By Contract: LR No follows the supplier's LS Serial (Supplier Master). The prefix shows at once;
    // the next free number from the server is added after it unless the user has already typed.
    if (invoiceCreationMode === "by_contract") {
      const lrSeq = ++lrFetchSeqRef.current;
      const lrPrefix = lrPrefixFromSerial(selectedSupplier.ls_serial_number);
      form.setFieldsValue({ lr_no: lrPrefix });
      getNextPurchaseLrNo(supplierId)
        .then((nextLr) => {
          if (lrSeq !== lrFetchSeqRef.current || !nextLr) return;
          if (String(form.getFieldValue("lr_no") || "") !== lrPrefix) return;
          form.setFieldsValue({ lr_no: nextLr });
        })
        .catch((err) => console.warn("Could not fetch next LR No:", err));
    }

    // If GST number or City is still missing, fetch vendor details directly by ID
    if (!supplierGst || !supplierCity) {
      try {
        const vdRes = await getVendorById(supplierId);
        const vd = vdRes?.data || vdRes;
        if (vd) {
          const freshGst =
            vd.business_details?.gstin ||
            vd.business_details?.gstin_no ||
            vd.gstin ||
            vd.gst_number ||
            vd.gst_no ||
            vd.gst ||
            "";
          const freshCity =
            vd.addresses?.[0]?.city ||
            vd.addresses?.[0]?.location ||
            vd.addresses?.[0]?.district ||
            vd.city ||
            vd.place ||
            "";

          if (freshGst) supplierGst = freshGst;
          if (freshCity) supplierCity = freshCity;

          form.setFieldsValue({
            supplier_gst: supplierGst,
            place: supplierCity,
          });
          if (freshCity) applySupplierPlaceAsDispatchFrom(freshCity);
        }
      } catch (err) {
        console.warn("Could not fetch full vendor details:", err);
      }
    }

    // Branch: BY CONTRACT MODE
    if (invoiceCreationMode === "by_contract") {
      try {
        message.loading({
          content: "Loading vendor products & contracts...",
          key: "load_vendor_products",
        });
        const productsList = await loadVendorProductList(supplierId);

        setVendorProducts(productsList);
        message.destroy("load_vendor_products");

        // Initialize with 1 empty item row for immediate user input
        form.setFieldsValue({
          items: [
            {
              item_name: undefined,
              product: undefined,
              qty: 0,
              available_qty: 0,
              invoice_qty: undefined,
              unit: "MT",
              net_wt: 0,
              gst_percent: 5,
              rate: undefined,
              taxable_amount: 0,
              sgst_amount: 0,
              cgst_amount: 0,
              igst_amount: 0,
              total_amount: 0,
            },
          ],
        });

        // No focus change here: the cursor is already on LR No (see above). Moving it again after the
        // network calls finish would pull it away while the user is typing.
      } catch (err) {
        console.error("Error loading vendor products:", err);
        message.destroy("load_vendor_products");
      }
      return;
    }

    // Branch: WITH FLOW MODE (Existing Flow)
    try {
      message.loading({
        content: "Loading available vehicles...",
        key: "load_vehicles",
      });
      const res = await getAvailableVehicles();
      const list = res?.data || res || [];

      // Filter vehicles client-side by place to match supplier's place/city
      const filtered = list.filter(
        (v) =>
          String(v.place || "")
            .trim()
            .toLowerCase() ===
          String(supplierCity || "")
            .trim()
            .toLowerCase(),
      );

      setAvailableVehicles(filtered.length > 0 ? filtered : list);
      message.destroy("load_vehicles");

      // Automatically move focus to Vehicle No and open dropdown
      setTimeout(() => {
        vehicleSelectRef.current?.focus();
        setVehicleDropdownOpen(true);
      }, 150);
    } catch (error) {
      console.error("Error loading vehicles:", error);
      message.error({
        content: "Failed to load vehicles",
        key: "load_vehicles",
      });
    }
  };

  const handleSupplierGstChange = (e) => {
    const newGst = e.target.value;
    form.setFieldsValue({ supplier_gst: newGst });
    const currentItems = form.getFieldValue("items") || [];
    if (currentItems.length > 0) {
      const updated = currentItems.map((item) => {
        const taxable = Number(item.taxable_amount || (Number(item.invoice_qty || item.qty || 0) * Number(item.rate || 0)));
        const taxes = calculateItemTaxes(taxable, item.gst_percent, newGst);
        return {
          ...item,
          ...taxes,
        };
      });
      form.setFieldsValue({ items: updated });
      recalculateGrandTotals(updated);
    }
  };

  const handleVehicleChange = async (vehicleNo) => {
    setVehicleDropdownOpen(false);
    if (!vehicleNo) return;

    let matchedVehicle = availableVehicles.find(
      (v) => v.vehicle_no === vehicleNo,
    );

    // Call GET /api/purchase/invoices/available-vehicles/?vehicle_no=<vehicle_no> to fetch fresh remaining quantities
    try {
      message.loading({
        content: "Fetching vehicle details...",
        key: "load_vehicle_details",
      });
      const res = await getAvailableVehicles(vehicleNo);
      const list = res?.data || res || [];
      const freshVehicle = Array.isArray(list)
        ? list.find((v) => v.vehicle_no === vehicleNo) || list[0]
        : list;
      if (freshVehicle && freshVehicle.items) {
        matchedVehicle = freshVehicle;
      }
      message.destroy("load_vehicle_details");
    } catch (err) {
      console.warn(
        "Could not fetch specific vehicle details, using cached:",
        err,
      );
      message.destroy("load_vehicle_details");
    }

    if (!matchedVehicle) return;

    form.setFieldsValue({
      lr_no: matchedVehicle.lr_no || "",
      lr_date: matchedVehicle.lr_date
        ? parseApiDate(matchedVehicle.lr_date)
        : null,
      transport_name: matchedVehicle.transport_name || "",
      place: matchedVehicle.place || form.getFieldValue("place") || "",
      gross_weight:
        matchedVehicle.gross_weight_loaded ||
        matchedVehicle.gross_weight_loading_plan ||
        0,
    });

    const totalOriginalQty = (matchedVehicle.items || []).reduce(
      (sum, item) =>
        sum +
        Number(
          item.original_qty !== undefined ? item.original_qty : item.qty || 0,
        ),
      0,
    );
    const totalOriginalNetWt = (matchedVehicle.items || []).reduce(
      (sum, item) => sum + Number(item.net_wt || 0),
      0,
    );
    const vehicleGrossLoaded = Number(
      matchedVehicle.gross_weight_loaded ||
        matchedVehicle.gross_weight_loading_plan ||
        0,
    );

    const supplierGst = form.getFieldValue("supplier_gst") || "";

    // Populate initial items list with available_qty, editable invoice_qty, unit_net_wt & unit_gross_wt
    const populatedItems = (matchedVehicle.items || []).map((item) => {
      const originalQty = Number(
        item.original_qty !== undefined ? item.original_qty : item.qty || 0,
      );
      const remainingQty = Number(item.qty || 0);
      const invoiceQty = Number(item.invoice_qty || remainingQty || 0);
      const rawNetWt = Number(item.net_wt || 0);

      // Determine unit net weight in Ton:
      // Uses backend net_weight_kg / net_wt_kg if available, otherwise proportional rawNetWt / originalQty
      const unitNetKg = item.net_weight_kg ?? item.net_wt_kg ?? item.net_weight;
      const unitNetWt =
        unitNetKg !== undefined && unitNetKg !== null && Number(unitNetKg) > 0
          ? Number(unitNetKg) / 1000
          : (originalQty > 0
              ? rawNetWt / originalQty
              : (remainingQty > 0 ? rawNetWt / remainingQty : 0));

      const actualNetWt = roundTon(unitNetWt * invoiceQty);

      // Determine unit gross weight in Ton (supports multiple items & backend gross_weight_kg accurately):
      const unitGrossKg = item.gross_weight_kg ?? item.gross_wt_kg ?? item.gross_weight;
      let unitGrossWt = unitNetWt;
      if (unitGrossKg !== undefined && unitGrossKg !== null && Number(unitGrossKg) > 0) {
        unitGrossWt = Number(unitGrossKg) / 1000;
      } else if (
        vehicleGrossLoaded > 0 &&
        totalOriginalNetWt > 0 &&
        rawNetWt > 0
      ) {
        // Proportional gross weight share based on net weight of each item in the vehicle
        const itemGrossShare =
          (rawNetWt / totalOriginalNetWt) * vehicleGrossLoaded;
        unitGrossWt =
          originalQty > 0
            ? itemGrossShare / originalQty
            : remainingQty > 0
              ? itemGrossShare / remainingQty
              : unitNetWt;
      } else if (totalOriginalQty > 0 && vehicleGrossLoaded > 0) {
        unitGrossWt = vehicleGrossLoaded / totalOriginalQty;
      }

      const initialTaxes = calculateItemTaxes(0, item.gst_percent, supplierGst);

      return {
        sale_contract: item.sale_contract_id,
        sale_contract_item: item.sale_contract_item_id,
        product: item.product_id,
        item_name: item.item_name,
        available_qty: Number(remainingQty).toFixed(2),
        original_qty: originalQty,
        already_invoiced_qty: Number(item.already_invoiced_qty || 0),
        qty: remainingQty,
        invoice_qty: invoiceQty,
        unit: item.unit,
        net_weight_kg: unitNetKg ? Number(unitNetKg) : Number((unitNetWt * 1000).toFixed(3)),
        gross_weight_kg: unitGrossKg ? Number(unitGrossKg) : Number((unitGrossWt * 1000).toFixed(3)),
        unit_net_wt: unitNetWt,
        unit_gross_wt: unitGrossWt,
        net_wt: actualNetWt,
        gst_percent: item.gst_percent,
        rate: undefined,
        taxable_amount: 0,
        sgst_amount: initialTaxes.sgst_amount,
        cgst_amount: initialTaxes.cgst_amount,
        igst_amount: initialTaxes.igst_amount,
        total_amount: 0,
      };
    });

    form.setFieldsValue({ items: populatedItems });

    // Fetch Souda rates for each item
    const supplierId = form.getFieldValue("vendor");
    if (supplierId) {
      await fetchSoudaRatesForItems(supplierId, populatedItems);
    }

    // Fetch freight locations; without one, Despatch From is the supplier's location ("Haldia" if even that is unknown)
    const supplierPlace = String(form.getFieldValue("place") || "").trim() || "Haldia";
    try {
      const freightRes = await getFreightLocations(matchedVehicle.place);
      if (freightRes?.data) {
        form.setFieldsValue({
          dispatch_from: freightRes.data.dispatch_from || supplierPlace,
          ship_to: freightRes.data.ship_to || "",
        });
      } else {
        form.setFieldsValue({
          dispatch_from: supplierPlace,
        });
      }
    } catch (error) {
      console.error("Error loading freight locations:", error);
      form.setFieldsValue({
        dispatch_from: supplierPlace,
      });
    }

    recalculateGrandTotals(populatedItems);

    // Auto-focus cursor directly to E-waybill No
    setTimeout(() => {
      ewaybillNoRef.current?.focus();
    }, 150);
  };

  const fetchSoudaRatesForItems = async (vendorId, itemsList) => {
    const ratesByItem = {};
    message.loading({
      content: "Fetching contract rates...",
      key: "load_rates",
    });
    await Promise.all(
      itemsList.map(async (item) => {
        if (!item.item_name || ratesByItem[item.item_name]) return;
        try {
          const res = await getSoudaRates(vendorId, item.item_name);
          ratesByItem[item.item_name] = res?.data || res || [];
        } catch (error) {
          console.error(`Failed to fetch rates for ${item.item_name}`, error);
          ratesByItem[item.item_name] = [];
        }
      }),
    );
    setSoudaRatesMap(ratesByItem);
    message.destroy("load_rates");
  };

  // Handle invoice_qty change for an item row
  const handleInvoiceQtyChange = (index, newQty) => {
    const items = form.getFieldValue("items") || [];
    if (!items[index]) return;

    const currentItem = items[index];
    const totalAvail = Number(
      currentItem.available_qty !== undefined
        ? currentItem.available_qty
        : (currentItem.original_qty !== undefined
            ? currentItem.original_qty
            : (currentItem.qty || 0))
    );

    // Sum allocated in other rows for this same item/product
    const otherRowsAllocated = items
      .filter(
        (it, idx) =>
          idx !== index &&
          ((it.product && it.product === currentItem.product) ||
            (it.item_name && it.item_name === currentItem.item_name))
      )
      .reduce(
        (sum, it) =>
          sum +
          Number(
            it.invoice_qty !== undefined ? it.invoice_qty : it.qty || 0
          ),
        0
      );

    const maxAllowed = Math.max(
      0,
      Number((totalAvail - otherRowsAllocated).toFixed(3))
    );

    let inputQty = Number(newQty || 0);

    // If user enters more than available balance quantity in With Flow mode
    if (invoiceCreationMode !== "by_contract") {
      if (newQty !== null && newQty !== undefined && inputQty > maxAllowed) {
        message.error(
          `Quantity cannot exceed remaining available balance (${maxAllowed} ${
            currentItem.unit || ""
          }). You entered ${newQty}. Value adjusted to ${maxAllowed}.`
        );
        inputQty = maxAllowed;
      }
    }

    const validQty = Math.max(0, inputQty);
    let unitNetWt = Number(
      currentItem.unit_net_wt !== undefined
        ? currentItem.unit_net_wt
        : (currentItem.original_qty > 0
            ? Number(currentItem.net_wt || 0) / currentItem.original_qty
            : (currentItem.qty > 0
                ? Number(currentItem.net_wt || 0) / currentItem.qty
                : 0))
    );

    // If unit is MT or TON and unitNetWt is 0, default to 1 ton per MT
    if (!unitNetWt || unitNetWt <= 0) {
      const uStr = String(currentItem.unit || "").toUpperCase();
      if (uStr === "MT" || uStr === "TON" || uStr === "TONS") {
        unitNetWt = 1;
      }
    }

    const calculatedNetWt = roundTon(unitNetWt * validQty);
    const newNetWt = unitNetWt > 0 ? calculatedNetWt : Number(currentItem.net_wt || 0);

    const rate = Number(currentItem.rate || 0);
    const gstPercent = Number(currentItem.gst_percent || 0);
    const taxableAmount = Number((validQty * rate).toFixed(2));
    const supplierGst = form.getFieldValue("supplier_gst") || "";
    const taxes = calculateItemTaxes(taxableAmount, gstPercent, supplierGst);

    const updated = [...items];
    updated[index] = {
      ...currentItem,
      invoice_qty: validQty,
      unit_net_wt: unitNetWt,
      net_wt: newNetWt,
      taxable_amount: taxableAmount,
      sgst_amount: taxes.sgst_amount,
      cgst_amount: taxes.cgst_amount,
      igst_amount: taxes.igst_amount,
      total_amount: taxes.total_amount,
    };

    form.setFieldsValue({ items: updated });
    recalculateGrandTotals(updated);
  };

  const handleTaxChange = (index, fieldName, val) => {
    const items = form.getFieldValue("items") || [];
    if (!items[index]) return;

    const currentItem = items[index];
    const taxableAmount = Number(currentItem.taxable_amount || 0);

    // the box being typed in keeps exactly what was typed (even while it is empty)
    const updatedItem = {
      ...currentItem,
      [fieldName]: val ?? null,
    };
    // CGST and SGST are the two halves of one GST amount: changing one gives the rest to the other
    if (fieldName === "sgst_amount" || fieldName === "cgst_amount") {
      Object.assign(updatedItem, balanceCgstSgst(currentItem, fieldName, val));
    }

    const sgst = Number(updatedItem.sgst_amount || 0);
    const cgst = Number(updatedItem.cgst_amount || 0);
    const igst = Number(updatedItem.igst_amount || 0);

    // the item total, the totals row, round off and grand total follow the three boxes
    const totalTax = sgst + cgst + igst;
    updatedItem.total_amount = Number((taxableAmount + totalTax).toFixed(2));

    const updated = [...items];
    updated[index] = updatedItem;

    form.setFieldsValue({ items: updated });
    recalculateGrandTotals(updated);
  };

  // An expired contract clicked in a Rate list: nothing is taken from it, and the user is told what to do
  const warnExpiredContract = (rateOption) => {
    expiredPickAtRef.current = Date.now();
    const till = rateOption?.valid_till ? ` on ${fmtDate(rateOption.valid_till)}` : "";
    message.warning({
      key: "expired_contract_rate",
      duration: 5,
      content: `Contract ${rateOption?.souda_no || ""} expired${till}. Please extend the date of this contract - its rate cannot be used.`,
    });
  };

  const handleRateChange = (index, rate, rateOption) => {
    const items = form.getFieldValue("items") || [];
    if (!items[index] || !rateOption) return;
    if (rateOption.is_expired) {
      warnExpiredContract(rateOption);
      return;
    }

    const currentItem = items[index];
    const invQty = Number(
      currentItem.invoice_qty !== undefined
        ? currentItem.invoice_qty
        : currentItem.qty || 0,
    );
    const gstPercent = Number(currentItem.gst_percent || 0);
    const rateVal = Number(rateOption.rate ?? rate ?? 0);
    const contractBalance = Number(
      rateOption.balance_qty !== undefined && rateOption.balance_qty !== null
        ? rateOption.balance_qty
        : (rateOption.souda_qty ?? 0),
    );
    const supplierGst = form.getFieldValue("supplier_gst") || "";

    // If contract balance is less than required item invoice quantity: split item
    if (contractBalance > 0 && contractBalance < invQty) {
      const allocatedQty = contractBalance;
      const remainingQty = Number((invQty - allocatedQty).toFixed(3));
      const unitNetWt = Number(
        currentItem.unit_net_wt ||
          (invQty > 0 ? Number(currentItem.net_wt || 0) / invQty : 0),
      );
      const allocatedNetWt = roundTon(unitNetWt * allocatedQty);
      const remainingNetWt = roundTon(unitNetWt * remainingQty);

      const currentTaxable = Number((allocatedQty * rateVal).toFixed(2));
      const currentTaxes = calculateItemTaxes(currentTaxable, gstPercent, supplierGst);

      const updatedCurrentItem = {
        ...currentItem,
        invoice_qty: allocatedQty,
        net_wt: allocatedNetWt,
        rate: rateVal,
        purchase_contract: rateOption.purchase_contract_id,
        purchase_contract_item: rateOption.purchase_contract_item_id,
        qty: invoiceCreationMode === "by_contract" ? contractBalance : currentItem.qty,
        available_qty: invoiceCreationMode === "by_contract" ? contractBalance : currentItem.available_qty,
        taxable_amount: currentTaxable,
        sgst_amount: currentTaxes.sgst_amount,
        cgst_amount: currentTaxes.cgst_amount,
        igst_amount: currentTaxes.igst_amount,
        total_amount: currentTaxes.total_amount,
      };

      const newSplitItem = {
        sale_contract: currentItem.sale_contract,
        sale_contract_item: currentItem.sale_contract_item,
        product: currentItem.product,
        item_name: currentItem.item_name,
        available_qty: currentItem.available_qty,
        qty: currentItem.qty,
        invoice_qty: remainingQty,
        unit: currentItem.unit,
        net_weight_kg: currentItem.net_weight_kg,
        gross_weight_kg: currentItem.gross_weight_kg,
        unit_net_wt: unitNetWt,
        unit_gross_wt: currentItem.unit_gross_wt || unitNetWt,
        net_wt: remainingNetWt,
        gst_percent: currentItem.gst_percent,
        rate: undefined,
        purchase_contract: undefined,
        purchase_contract_item: undefined,
        taxable_amount: 0,
        sgst_amount: 0,
        cgst_amount: 0,
        igst_amount: 0,
        total_amount: 0,
        is_split: true,
      };

      const updatedItems = [...items];
      updatedItems[index] = updatedCurrentItem;

      // By Contract: never add a row on its own - the user adds the next item with "Add Another Item".
      // (With Flow keeps its automatic row for the remaining vehicle quantity.)
      if (invoiceCreationMode === "by_contract") {
        form.setFieldsValue({ items: updatedItems });
        recalculateGrandTotals(updatedItems);

        message.warning(
          `Souda #${rateOption.souda_no || ""} has only ${allocatedQty} ${
            currentItem.unit || ""
          } balance, so this row is set to ${allocatedQty}. For the remaining ${remainingQty} ${
            currentItem.unit || ""
          }, click "Add Another Item" and pick another contract.`,
        );
        return;
      }

      updatedItems.splice(index + 1, 0, newSplitItem);

      form.setFieldsValue({ items: updatedItems });
      recalculateGrandTotals(updatedItems);

      message.info(
        `Quantity split: ${allocatedQty} ${currentItem.unit || ""} allocated to Souda #${
          rateOption.souda_no || ""
        }. Remaining ${remainingQty} ${currentItem.unit || ""} created below.`,
      );

      // Auto-focus new row's rate dropdown for selecting next contract
      setTimeout(() => {
        rateSelectRefs.current[index + 1]?.focus();
      }, 150);
      return;
    }

    // Standard case: contract balance >= invoice qty
    const taxableAmount = Number((invQty * rateVal).toFixed(2));
    const taxes = calculateItemTaxes(taxableAmount, gstPercent, supplierGst);

    const updatedItems = [...items];
    updatedItems[index] = {
      ...updatedItems[index],
      rate: rateVal,
      purchase_contract: rateOption.purchase_contract_id,
      purchase_contract_item: rateOption.purchase_contract_item_id,
      qty: invoiceCreationMode === "by_contract" ? contractBalance : updatedItems[index].qty,
      available_qty: invoiceCreationMode === "by_contract" ? contractBalance : updatedItems[index].available_qty,
      taxable_amount: taxableAmount,
      sgst_amount: taxes.sgst_amount,
      cgst_amount: taxes.cgst_amount,
      igst_amount: taxes.igst_amount,
      total_amount: taxes.total_amount,
    };

    form.setFieldsValue({ items: updatedItems });
    recalculateGrandTotals(updatedItems);

    // By Contract: once the last row is complete, the next item row opens by itself with its item list open.
    // A row the user leaves blank is dropped when the invoice is saved.
    if (invoiceCreationMode === "by_contract" && index === updatedItems.length - 1) {
      handleAddByContractItemRow();
      return;
    }

    // If next item row exists and has no rate, move focus to it
    if (index + 1 < updatedItems.length && !updatedItems[index + 1].rate) {
      setTimeout(() => {
        rateSelectRefs.current[index + 1]?.focus();
      }, 150);
    }
  };

  const handleAddSplitItem = (index) => {
    const items = form.getFieldValue("items") || [];
    if (!items[index]) return;

    const currentItem = items[index];
    const totalAvail = Number(
      currentItem.available_qty !== undefined
        ? currentItem.available_qty
        : (currentItem.original_qty !== undefined
            ? currentItem.original_qty
            : (currentItem.qty || 0))
    );

    // Sum already allocated invoice_qty for this product across all rows
    const sumAllocated = items
      .filter(
        (it) =>
          (it.product && it.product === currentItem.product) ||
          (it.item_name && it.item_name === currentItem.item_name)
      )
      .reduce(
        (sum, it) =>
          sum +
          Number(
            it.invoice_qty !== undefined ? it.invoice_qty : it.qty || 0
          ),
        0
      );

    const remainingQty = Math.max(
      0,
      Number((totalAvail - sumAllocated).toFixed(3))
    );

    if (remainingQty <= 0) {
      message.warning(
        `All available quantity for ${
          currentItem.item_name || "this item"
        } has already been allocated.`
      );
      return;
    }

    const unitNetWt = Number(
      currentItem.unit_net_wt ||
        (currentItem.qty > 0
          ? Number(currentItem.net_wt || 0) / currentItem.qty
          : 0)
    );
    const newNetWt = roundTon(unitNetWt * remainingQty);

    const newSplitItem = {
      sale_contract: currentItem.sale_contract,
      sale_contract_item: currentItem.sale_contract_item,
      product: currentItem.product,
      item_name: currentItem.item_name,
      available_qty: totalAvail,
      qty: currentItem.qty,
      original_qty: totalAvail,
      invoice_qty: remainingQty,
      unit: currentItem.unit,
      net_weight_kg: currentItem.net_weight_kg,
      gross_weight_kg: currentItem.gross_weight_kg,
      unit_net_wt: unitNetWt,
      unit_gross_wt: currentItem.unit_gross_wt || unitNetWt,
      net_wt: newNetWt,
      gst_percent: currentItem.gst_percent,
      rate: undefined,
      purchase_contract: undefined,
      purchase_contract_item: undefined,
      taxable_amount: 0,
      sgst_amount: 0,
      cgst_amount: 0,
      igst_amount: 0,
      total_amount: 0,
      is_split: true,
    };

    const updatedItems = [...items];
    updatedItems.splice(index + 1, 0, newSplitItem);

    form.setFieldsValue({ items: updatedItems });
    recalculateGrandTotals(updatedItems);

    message.info(
      `Added another row for ${currentItem.item_name || "item"}${
        remainingQty > 0
          ? ` (Balance: ${remainingQty} ${currentItem.unit || ""})`
          : ""
      }. Please select rate/contract.`
    );

    setTimeout(() => {
      rateSelectRefs.current[index + 1]?.focus();
    }, 150);
  };

  const handleRemoveItem = (index) => {
    const items = form.getFieldValue("items") || [];
    if (items.length <= 1) return;
    const updatedItems = items.filter((_, idx) => idx !== index);
    form.setFieldsValue({ items: updatedItems });
    recalculateGrandTotals(updatedItems);
  };

  // Handler when user selects an item in 'By Contract' mode
  const handleByContractItemSelect = async (index, itemName, option) => {
    const prod =
      option?.data ||
      vendorProducts.find((p) => (p.name || p.product_name) === itemName);
    const productId = prod?.product_id || prod?.id;
    const master = (await productMasterRef.current).get(String(productId));

    const items = form.getFieldValue("items") || [];
    if (!items[index]) return;
    const vendorId = form.getFieldValue("vendor");

    const gstPercent = Number(prod?.gst_percentage || prod?.gst_percent || 5);
    const unit = master?.base_unit || prod?.base_unit || prod?.unit || "MT";
    const weights = unitWeightsTon(unit, master, prod);
    const enteredQty = Number(items[index].invoice_qty || 0);

    const updatedItem = {
      ...items[index],
      item_name: itemName,
      product: productId,
      unit: unit,
      gst_percent: gstPercent,
      unit_net_wt: weights.net,
      unit_gross_wt: weights.gross,
      net_weight_kg: Number((weights.net * 1000).toFixed(3)),
      gross_weight_kg: Number((weights.gross * 1000).toFixed(3)),
      net_wt: roundTon(weights.net * enteredQty),
      rate: undefined,
      purchase_contract: undefined,
      purchase_contract_item: undefined,
      taxable_amount: 0,
      sgst_amount: 0,
      cgst_amount: 0,
      igst_amount: 0,
      total_amount: 0,
    };

    const updatedItems = [...items];
    updatedItems[index] = updatedItem;
    form.setFieldsValue({ items: updatedItems });
    recalculateGrandTotals(updatedItems);

    // Fetch Souda rates for this item & vendor
    if (vendorId && itemName) {
      try {
        message.loading({
          content: `Fetching contract rates for ${itemName}...`,
          key: "load_item_rates",
        });
        const res = await getSoudaRates(vendorId, itemName);
        const rates = res?.data || res || [];
        setSoudaRatesMap((prev) => ({
          ...prev,
          [itemName]: Array.isArray(rates) ? rates : [],
          [index]: Array.isArray(rates) ? rates : [],
        }));
        message.destroy("load_item_rates");

        if (Array.isArray(rates) && rates.length === 0) {
          message.warning(
            `No active purchase contract/Souda found for ${itemName}`,
          );
        }
      } catch (err) {
        console.error(`Failed to fetch rates for ${itemName}:`, err);
        message.destroy("load_item_rates");
      }
    }
  };

  // The waiting blank item row (By Contract): the last row, after the first one, with no item picked
  const isWaitingBlankRow = (rowIdx) => {
    if (invoiceCreationMode !== "by_contract" || rowIdx < 1) return false;
    const rows = form.getFieldValue("items") || [];
    return rowIdx === rows.length - 1 && !rows[rowIdx]?.item_name;
  };

  // Items done: on to the Despatch / Ship To section - its Ship To list, or the Despatch From when that is still empty
  const goDispatchSection = () => {
    setOpenItemIdx(null);
    setOpenRateIdx(null);
    const fromEmpty = !String(form.getFieldValue("dispatch_from") || "").trim();
    setTimeout(() => {
      if (fromEmpty) {
        dispatchFromRef.current?.focus();
        setDispatchFromOpen(true);
      } else {
        shipToRef.current?.focus();
        setShipToOpen(true);
      }
    }, 80);
  };

  // Handler to add a new empty item row in 'By Contract' mode
  const handleAddByContractItemRow = () => {
    const currentItems = form.getFieldValue("items") || [];
    const newItems = [
      ...currentItems,
      {
        item_name: undefined,
        product: undefined,
        qty: 0,
        available_qty: 0,
        invoice_qty: undefined,
        unit: "MT",
        net_wt: 0,
        gst_percent: 5,
        rate: undefined,
        taxable_amount: 0,
        sgst_amount: 0,
        cgst_amount: 0,
        igst_amount: 0,
        total_amount: 0,
      },
    ];
    form.setFieldsValue({ items: newItems });

    // Cursor goes to the new row with its item list open
    const newIndex = currentItems.length;
    setTimeout(() => {
      itemSelectRefs.current[newIndex]?.focus();
      setOpenItemIdx(newIndex);
    }, 80);
  };

  const recalculateGrandTotals = (itemsOverride) => {
    const items = itemsOverride || form.getFieldValue("items") || [];
    const totalQty = items.reduce(
      (sum, item) =>
        sum +
        Number(
          item.invoice_qty !== undefined ? item.invoice_qty : item.qty || 0,
        ),
      0,
    );
    const totalNetWt = items.reduce(
      (sum, item) => sum + Number(item.net_wt || 0),
      0,
    );
    const totalTaxable = items.reduce(
      (sum, item) => sum + Number(item.taxable_amount || 0),
      0,
    );
    const totalSGST = items.reduce(
      (sum, item) => sum + Number(item.sgst_amount || 0),
      0,
    );
    const totalCGST = items.reduce(
      (sum, item) => sum + Number(item.cgst_amount || 0),
      0,
    );
    const totalIGST = items.reduce(
      (sum, item) => sum + Number(item.igst_amount || 0),
      0,
    );
    const totalAmount = items.reduce(
      (sum, item) => sum + Number(item.total_amount || 0),
      0,
    );
    const totalGrossWt = items.reduce((sum, item) => {
      const invQty = Number(
        item.invoice_qty !== undefined ? item.invoice_qty : item.qty || 0,
      );
      const unitGross = Number(
        item.unit_gross_wt !== undefined && item.unit_gross_wt !== null
          ? item.unit_gross_wt
          : item.unit_net_wt || (item.qty > 0 ? Number(item.net_wt || 0) / item.qty : 0),
      );
      return sum + unitGross * invQty;
    }, 0);

    // Auto round-off calculation:
    // If decimal < .50, round down (round_off_amount is negative)
    // If decimal >= .50, round up (round_off_amount is positive)
    const { grandTotal: finalGrandTotal, roundOff: autoRoundOff } = roundInvoiceTotal(totalAmount);

    form.setFieldsValue({
      gross_weight: roundTon(totalGrossWt),
      total_gross_weight: roundTon(totalGrossWt),
      total_qty: Number(totalQty.toFixed(3)),
      total_net_wt: roundTon(totalNetWt),
      total_net_weight: roundTon(totalNetWt),
      total_taxable_amount: Number(totalTaxable.toFixed(2)),
      total_sgst: Number(totalSGST.toFixed(2)),
      total_cgst: Number(totalCGST.toFixed(2)),
      total_igst: Number(totalIGST.toFixed(2)),
      total_igst_amount: Number(totalIGST.toFixed(2)),
      total_amount: Number(totalAmount.toFixed(2)),
      round_off_amount: autoRoundOff,
      grand_total: finalGrandTotal,
    });
  };

  const handleRoundOffChange = (val) => {
    const roundOff = Number(val || 0);
    const totalAmount = Number(form.getFieldValue("total_amount") || 0);
    form.setFieldsValue({
      round_off_amount: roundOff,
      grand_total: Number((totalAmount + roundOff).toFixed(2)),
    });
  };

  const openAddModal = (mode = "with_flow") => {
    setInvoiceCreationMode(mode);
    setEditingId(null);
    setEditingRecordDocUrl(null);
    setEditingRecordLrUrl(null);
    form.resetFields();
    form.setFieldsValue({
      dispatch_from: "Haldia",
      // By Contract: LR No starts as "SR/HLD/" and the user adds the number
      lr_no: mode === "by_contract" ? LR_PREFIX : undefined,
      // ...and LR Date is today, with E-waybill Date following it
      lr_date: mode === "by_contract" ? dayjs() : undefined,
      ewaybill_date: mode === "by_contract" ? dayjs() : undefined,
      // Invoice Date follows LR Date too; Payment Due Date is 10 days after it
      invoice_date: mode === "by_contract" ? dayjs() : undefined,
      payment_due_date: mode === "by_contract" ? dayjs().add(10, "day") : undefined,
      round_off_amount: 0,
      total_net_wt: 0,
      total_sgst: 0,
      total_cgst: 0,
      total_igst: 0,
      total_qty: 0,
      total_taxable_amount: 0,
      total_amount: 0,
      grand_total: 0,
      items:
        mode === "by_contract"
          ? [
              {
                item_name: undefined,
                product: undefined,
                qty: 0,
                available_qty: 0,
                invoice_qty: undefined,
                unit: "MT",
                net_wt: 0,
                gst_percent: 5,
                rate: undefined,
                taxable_amount: 0,
                sgst_amount: 0,
                cgst_amount: 0,
                igst_amount: 0,
                total_amount: 0,
              },
            ]
          : [],
    });
    setFileList([]);
    setLrFileList([]);
    setSoudaRatesMap({});
    setAvailableVehicles([]);
    setVendorProducts([]);
    setCustomVehicleInput("");
    setCustomTransporterInput("");
    setVehicleDropdownOpen(false);
    setOpenItemIdx(null);
    setOpenRateIdx(null);
    setTransportOpen(false);
    ewaybillFollowsLrRef.current = true;
    invoiceFollowsLrRef.current = true;
    setDispatchToOptions([]);
    if (mode === "by_contract") {
      loadDispatchOptions("Haldia");
      loadProductMaster();
    }
    setModalOpen(true);
  };

  const handleEdit = async (record) => {
    setEditingId(record.id);
    setInvoiceCreationMode(
      record.invoice_type || (record.loading_advice_id ? "with_flow" : "by_contract"),
    );
    setEditingRecordDocUrl(
      record.invoice_copy_url || record.invoice_copy || record.file || null,
    );
    setEditingRecordLrUrl(record.lr_copy_url || record.lr_copy || null);
    form.resetFields();

    const recordMode =
      record.invoice_type || (record.loading_advice_id ? "with_flow" : "by_contract");
    if (record.vendor) {
      loadVendorProductList(record.vendor)
        .then(setVendorProducts)
        .catch((e) => console.warn("Could not load vendor products for edit:", e));
    }
    const productMaster = await loadProductMaster();

    const supplierGst = record.supplier_gst || "";
    const formattedItems = (record.items || []).map((item) => {
      const qty = Number(item.qty || 0);
      const invoiceQty = Number(item.invoice_qty || qty || 0);
      const rate = Number(item.rate || 0);
      const gstPercent = Number(item.gst_percent || 0);
      const taxableAmount = Number(
        item.taxable_amount || invoiceQty * rate || 0,
      );

      const defaultTaxes = calculateItemTaxes(taxableAmount, gstPercent, supplierGst);
      const savedSgst = Number(
        item.sgst_amount !== undefined && item.sgst_amount !== null
          ? item.sgst_amount
          : defaultTaxes.sgst_amount,
      );
      const savedCgst = Number(
        item.cgst_amount !== undefined && item.cgst_amount !== null
          ? item.cgst_amount
          : defaultTaxes.cgst_amount,
      );
      const savedIgst = Number(
        item.igst_amount !== undefined && item.igst_amount !== null
          ? item.igst_amount
          : (item.total_gst_amount !== undefined && !savedSgst && !savedCgst
              ? item.total_gst_amount
              : defaultTaxes.igst_amount),
      );
      const {
        sgst: sgstAmount,
        cgst: cgstAmount,
        igst: igstAmount,
      } = cleanSavedTaxes(savedSgst, savedCgst, savedIgst, supplierGst);
      const totalTax = sgstAmount + cgstAmount + igstAmount;
      const totalAmount = Number(
        item.total_amount !== undefined && item.total_amount !== null
          ? item.total_amount
          : taxableAmount + totalTax,
      );

      const savedNetWt = Number(item.net_wt || 0);
      const master = productMaster.get(String(item.product));
      const exact = master ? unitWeightsTon(item.unit || master.base_unit, master) : null;
      const netWt = restoreGrams(savedNetWt, (exact?.net || 0) * invoiceQty);
      const savedUnitNet = invoiceQty > 0 ? netWt / invoiceQty : 0;
      const unitNetKg = item.net_weight_kg ?? item.net_wt_kg;
      // By Contract: a changed quantity is worked out again from the Item Master
      const unitNetWt =
        recordMode === "by_contract" && exact?.net
          ? exact.net
          : unitNetKg
            ? Number(unitNetKg) / 1000
            : savedUnitNet;
      const unitGrossKg = item.gross_weight_kg ?? item.gross_wt_kg;
      const unitGrossWt = unitGrossKg
        ? Number(unitGrossKg) / 1000
        : exact?.gross ||
          item.unit_gross_wt ||
          (record.total_gross_weight && record.total_qty
            ? Number(record.total_gross_weight) / Number(record.total_qty)
            : unitNetWt);

      return {
        sale_contract: item.sale_contract,
        sale_contract_item: item.sale_contract_item,
        purchase_contract: item.purchase_contract,
        purchase_contract_item: item.purchase_contract_item,
        product: item.product,
        item_name: item.item_name,
        available_qty: Number(qty).toFixed(2),
        qty: qty,
        invoice_qty: invoiceQty,
        unit: item.unit,
        net_weight_kg: unitNetKg ? Number(unitNetKg) : Number((unitNetWt * 1000).toFixed(3)),
        gross_weight_kg: unitGrossKg ? Number(unitGrossKg) : Number((unitGrossWt * 1000).toFixed(3)),
        unit_net_wt: unitNetWt,
        unit_gross_wt: unitGrossWt,
        net_wt: netWt,
        gst_percent: gstPercent,
        rate: rate,
        taxable_amount: Number(taxableAmount.toFixed(2)),
        sgst_amount: Number(sgstAmount.toFixed(2)),
        cgst_amount: Number(cgstAmount.toFixed(2)),
        igst_amount: Number(igstAmount.toFixed(2)),
        total_amount: Number(totalAmount.toFixed(2)),
      };
    });

    // Ensure available vehicles includes the current vehicle
    if (record.vehicle_no) {
      setAvailableVehicles((prev) => {
        const exists = prev.some((v) => v.vehicle_no === record.vehicle_no);
        if (exists) return prev;
        return [
          ...prev,
          {
            vehicle_no: record.vehicle_no,
            place: record.place,
            lr_no: record.lr_no,
            lr_date: record.lr_date,
            transport_name: record.transport_name,
            gross_weight_loaded: record.total_gross_weight,
            items: formattedItems,
          },
        ];
      });
    }

    const sumOf = (pick) => formattedItems.reduce((sum, it) => sum + pick(it), 0);
    const totalNetWt = restoreGrams(
      Number(record.total_net_wt || record.total_net_weight || 0),
      sumOf((it) => Number(it.net_wt || 0)),
    );
    const totalGrossWt = restoreGrams(
      Number(record.total_gross_weight || record.gross_weight || 0),
      sumOf((it) => Number(it.unit_gross_wt || 0) * Number(it.invoice_qty || 0)),
    );

    form.setFieldsValue({
      vendor: record.vendor,
      supplier_name: record.supplier_name || record.vendor_name || "",
      supplier_gst: record.supplier_gst || "",
      place: record.place || "",
      lr_no: record.lr_no || "",
      lr_date: parseApiDate(record.lr_date),
      transport_name: record.transport_name || "",
      vehicle_no: record.vehicle_no,
      ewaybill_no: record.ewaybill_no || "",
      ewaybill_date: parseApiDate(record.ewaybill_date),
      invoice_no: record.invoice_no || "",
      invoice_date: parseApiDate(record.invoice_date),
      payment_due_date: parseApiDate(record.payment_due_date),
      // Read only: the date the In-Transit screen received this invoice on (empty until then)
      invoice_receiving_date: fmtDate(record.invoice_receiving_date || record.stock_received_on).replace(/^-$/, ""),
      dispatch_from: record.dispatch_from || "Haldia",
      ship_to: record.ship_to || "",
      dispatch_from_pincode: record.dispatch_from_pincode || undefined,
      ship_to_pincode: record.ship_to_pincode || record.dispatch_to_pincode || undefined,
      distance_km:
        record.distance_km !== null && record.distance_km !== undefined && record.distance_km !== ""
          ? Number(record.distance_km)
          : undefined,
      gross_weight: totalGrossWt,
      total_gross_weight: totalGrossWt,
      round_off_amount: Number(record.round_off_amount || 0),
      items: formattedItems,
      total_qty: Number(Number(record.total_qty || 0).toFixed(3)),
      total_net_wt: totalNetWt,
      total_net_weight: totalNetWt,
      total_taxable_amount: Number(
        Number(record.total_taxable_amount || 0).toFixed(2),
      ),
      total_sgst: formattedItems.length
        ? Number(sumOf((it) => Number(it.sgst_amount || 0)).toFixed(2))
        : Number(Number(record.total_sgst || record.sgst_amount || 0).toFixed(2)),
      total_cgst: formattedItems.length
        ? Number(sumOf((it) => Number(it.cgst_amount || 0)).toFixed(2))
        : Number(Number(record.total_cgst || record.cgst_amount || 0).toFixed(2)),
      total_igst: formattedItems.length
        ? Number(sumOf((it) => Number(it.igst_amount || 0)).toFixed(2))
        : Number(Number(record.total_igst || record.igst_amount || record.total_gst_amount || 0).toFixed(2)),
      total_igst_amount: formattedItems.length
        ? Number(sumOf((it) => Number(it.igst_amount || 0)).toFixed(2))
        : Number(Number(record.total_igst || record.igst_amount || record.total_gst_amount || 0).toFixed(2)),
      total_amount: Number(Number(record.total_amount || 0).toFixed(2)),
      grand_total: Number(Number(record.grand_total || 0).toFixed(2)),
    });

    setFileList([]);
    setLrFileList([]);
    setVehicleDropdownOpen(false);
    setOpenItemIdx(null);
    setOpenRateIdx(null);
    setTransportOpen(false);
    // An existing invoice keeps its own E-waybill / Invoice dates; never overwrite them from LR Date
    ewaybillFollowsLrRef.current = false;
    invoiceFollowsLrRef.current = false;
    setDispatchToOptions([]);
    if ((record.invoice_type || (record.loading_advice_id ? "with_flow" : "by_contract")) === "by_contract") {
      loadDispatchOptions(record.dispatch_from || "Haldia");
    }

    // Fetch Souda rates for items in this record
    if (record.vendor) {
      fetchSoudaRatesForItems(record.vendor, formattedItems);
    }

    setModalOpen(true);
  };

  const handlePrint = (record) => {
    if (!record.invoice_copy_url && !record.file) {
      message.warning("No document available for this invoice");
      return;
    }
    const fileUrl = record.invoice_copy_url || record.file;
    window.open(fileUrl, "_blank");
  };

  const handleSubmit = async () => {
    try {
      // Clean up any extra empty items before validating (e.g. if user added an item row but left it completely blank)
      const currentItems = form.getFieldValue("items") || [];
      if (currentItems.length > 1) {
        const filled = currentItems.filter(
          (it) => it && (it.item_name || it.invoice_qty || it.rate),
        );
        if (filled.length > 0 && filled.length !== currentItems.length) {
          form.setFieldsValue({ items: filled });
        }
      }

      const values = await form.validateFields();

      // The blank row can still come back from validateFields (its fields are only unmounted on the next
      // render), so drop it from the values that get saved too.
      const filledItems = (values.items || []).filter(
        (it) => it && (it.item_name || it.invoice_qty || it.rate),
      );
      if (filledItems.length > 0) values.items = filledItems;

      if (!values.items || values.items.length === 0) {
        message.warning("Please add at least one item");
        return;
      }

      // Duplicate check for purchase invoice number and e-waybill number when adding new
      if (!editingId) {
        const enteredInvoiceNo = String(values.invoice_no || "")
          .trim()
          .toLowerCase();
        if (enteredInvoiceNo) {
          const isDuplicateInvoice = data.some(
            (inv) =>
              inv.invoice_no &&
              String(inv.invoice_no).trim().toLowerCase() === enteredInvoiceNo,
          );
          if (isDuplicateInvoice) {
            message.error(
              `Purchase Invoice No "${values.invoice_no}" already exists!`,
            );
            return;
          }
        }

        const enteredEwaybillNo = String(values.ewaybill_no || "")
          .trim()
          .toLowerCase();
        if (enteredEwaybillNo && enteredEwaybillNo !== "pending") {
          const isDuplicateEwaybill = data.some(
            (inv) =>
              inv.ewaybill_no &&
              String(inv.ewaybill_no).trim().toLowerCase() ===
                enteredEwaybillNo,
          );
          if (isDuplicateEwaybill) {
            message.error(
              `E-waybill No "${values.ewaybill_no}" already exists!`,
            );
            return;
          }
        }
      }

      setSubmitting(true);

      const formatFormDate = (val) => {
        if (!val) return null;
        if (dayjs.isDayjs(val)) return val.format("DD-MM-YYYY");
        const parsed = parseApiDate(val);
        return parsed && parsed.isValid() ? parsed.format("DD-MM-YYYY") : null;
      };

      const suppliersPool =
        invoiceCreationMode === "by_contract" && allVendorsList.length > 0
          ? allVendorsList
          : suppliers;
      const matchedSup = suppliersPool.find(
        (s) => String(s.id) === String(values.vendor),
      );
      const resolvedSupplierName =
        values.supplier_name ||
        matchedSup?.name ||
        matchedSup?.company_name ||
        "";

      const totalNetWtVal = roundTon(form.getFieldValue("total_net_wt"), NET_WT_SAVE_DECIMALS);
      const totalCgstVal = Number(form.getFieldValue("total_cgst") || 0);
      const totalSgstVal = Number(form.getFieldValue("total_sgst") || 0);
      const totalIgstVal = Number(form.getFieldValue("total_igst") || 0);
      const totalTaxableVal = Number(
        form.getFieldValue("total_taxable_amount") || 0,
      );
      const totalAmtVal = Number(form.getFieldValue("total_amount") || 0);
      const grandTotalVal = Number(form.getFieldValue("grand_total") || 0);
      const roundOffVal = Number(form.getFieldValue("round_off_amount") || 0);

      // "SR/HLD/" alone means the user never typed a number - do not save the bare prefix as an LR No
      const lrNoVal = String(values.lr_no || "").trim();
      const lrNoToSave = lrNoVal && !isBareLrPrefix(lrNoVal) ? lrNoVal : null;

      const formattedPayload = {
        invoice_type: invoiceCreationMode,
        vendor: values.vendor,
        supplier_name: resolvedSupplierName,
        supplier_gst: values.supplier_gst || null,
        place: values.place,
        lr_no: lrNoToSave,
        lr_date: formatFormDate(values.lr_date),
        transport_name: values.transport_name || null,
        vehicle_no: values.vehicle_no,
        ewaybill_no: values.ewaybill_no || null,
        ewaybill_date: formatFormDate(values.ewaybill_date),
        invoice_no: values.invoice_no,
        invoice_date: formatFormDate(values.invoice_date),
        payment_due_date: formatFormDate(values.payment_due_date),
        dispatch_from: values.dispatch_from || "Haldia",
        ship_to: values.ship_to || null,
        ...(invoiceCreationMode === "by_contract" &&
        values.distance_km !== null &&
        values.distance_km !== undefined
          ? { distance_km: values.distance_km }
          : {}),
        ...(invoiceCreationMode === "by_contract" && values.dispatch_from_pincode
          ? { dispatch_from_pincode: values.dispatch_from_pincode }
          : {}),
        // The destination pincode goes under both names the backend knows (dispatch_to_* and ship_to_*)
        ...(invoiceCreationMode === "by_contract" && values.ship_to_pincode
          ? {
              dispatch_to_pincode: values.ship_to_pincode,
              ship_to_pincode: values.ship_to_pincode,
            }
          : {}),
        gross_weight: roundTon(values.gross_weight, NET_WT_SAVE_DECIMALS),
        total_gross_weight: roundTon(values.gross_weight, NET_WT_SAVE_DECIMALS),
        total_net_wt: totalNetWtVal,
        total_net_weight: totalNetWtVal,
        total_qty: Number(form.getFieldValue("total_qty") || 0),
        total_taxable_amount: totalTaxableVal,
        total_cgst: totalCgstVal,
        total_sgst: totalSgstVal,
        total_igst: totalIgstVal,
        total_amount: totalAmtVal,
        round_off_amount: String(roundOffVal),
        grand_total: grandTotalVal,
        items: (values.items || []).map((item) => ({
          sale_contract: item.sale_contract || null,
          sale_contract_item: item.sale_contract_item || null,
          purchase_contract: item.purchase_contract || null,
          purchase_contract_item: item.purchase_contract_item || null,
          product: item.product || null,
          item_name: item.item_name,
          qty: Number(item.qty || item.available_qty || item.invoice_qty || 0),
          invoice_qty: Number(item.invoice_qty || item.qty || 0),
          unit: item.unit || "MT",
          net_wt: roundTon(item.net_wt, NET_WT_SAVE_DECIMALS),
          net_weight_kg: Number(
            item.net_weight_kg || (item.net_wt ? Number(item.net_wt) * 1000 : 0),
          ),
          gross_weight_kg: Number(item.gross_weight_kg || 0),
          gst_percent: Number(item.gst_percent || 0),
          sgst_amount: Number(item.sgst_amount || 0),
          cgst_amount: Number(item.cgst_amount || 0),
          igst_amount: Number(item.igst_amount || 0),
          taxable_amount: Number(item.taxable_amount || 0),
          total_amount: Number(item.total_amount || 0),
          rate: Number(item.rate || 0),
        })),
      };

      if (fileList[0]) {
        formattedPayload.invoice_copy = fileList[0];
      }
      if (lrFileList[0]) {
        formattedPayload.lr_copy = lrFileList[0];
      }

      console.log("Submitting purchase invoice payload:", formattedPayload);

      if (editingId) {
        await updatePurchaseInvoice(editingId, formattedPayload);
        message.success("Purchase Invoice updated successfully!");
      } else {
        await createPurchaseInvoice(formattedPayload);
        message.success("Purchase Invoice created successfully!");
      }

      setModalOpen(false);
      setEditingId(null);
      setEditingRecordDocUrl(null);
      fetchInvoices();
    } catch (error) {
      console.error("Submit Error:", error);
      if (error && error.errorFields && error.errorFields.length > 0) {
        const firstError =
          error.errorFields[0]?.errors?.[0] || "Please fill all required fields";
        const fieldNames = error.errorFields
          .map((f) => (Array.isArray(f.name) ? f.name.join(".") : f.name))
          .join(", ");
        console.warn(
          "Form validation failed on fields:",
          fieldNames,
          error.errorFields,
        );
        message.warning(`Please fill required field: ${firstError}`);
        return;
      }
      message.error(
        error.response?.data?.message ||
          error.message ||
          (editingId
            ? "Failed to update Purchase Invoice"
            : "Failed to create Purchase Invoice"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSearch = (value) => {
    setSearchText(value);
    fetchInvoices({ search: value });
  };

  const handleReset = () => {
    setSearchText("");
    fetchInvoices();
  };

  const handleExport = () => {
    const rows = data.map((item) => ({
      "Supplier Name": item.supplier_name,
      Place: item.place,
      "LR No": item.lr_no,
      "LR Date": fmtDate(item.lr_date),
      "Transport Name": item.transport_name,
      "Vehicle No": item.vehicle_no,
      "E-waybill No": item.ewaybill_no || "Pending",
      "E-waybill Date": item.ewaybill_date
        ? fmtDate(item.ewaybill_date)
        : "Pending",
      "Invoice No": item.invoice_no,
      "Invoice Date": fmtDate(item.invoice_date),
      "Total Qty": item.total_qty,
      "Grand Total": invoiceGrandTotal(item),
      "Net Weight": item.total_net_weight,
      "Payment Due Date": fmtDate(item.payment_due_date),
      Status: hasInvoiceCopy(item) ? "Uploaded" : "Pending",
    }));
    exportToExcel(rows, "Purchase_Invoices", "Invoices");
  };

  const baseColumns = [
    {
      title: (
        <span className="text-amber-700 font-semibold">Supplier Name</span>
      ),
      dataIndex: "supplier_name",
      render: (text, record) => {
        const firstName =
          String(text || "")
            .trim()
            .split(" ")[0] || "-";
        if (record.isMergedRow) {
          return (
            <Tooltip title={`Supplier: ${text} (Double-click row to view all)`}>
              <span
                className="cursor-pointer font-bold text-amber-900 hover:text-amber-600"
                onClick={() => {
                  setSelectedMergedSupplier(record);
                  setSupplierInvoicesModalOpen(true);
                }}
              >
                {firstName}
              </span>
            </Tooltip>
          );
        }
        return (
          <Tooltip title={text}>
            <span className="text-amber-900 font-medium">{firstName}</span>
          </Tooltip>
        );
      },
    },
    {
      // LR No and LR Date share one column (date under the number) to keep the table narrow
      title: <span className="text-amber-700 font-semibold">LR No / Date</span>,
      dataIndex: "lr_no",
      render: (text, record) => (
        <div className="leading-tight">
          <div>{text || "-"}</div>
          <div className="text-[11px] text-gray-500">{fmtDate(record.lr_date)}</div>
        </div>
      ),
    },
    {
      title: <span className="text-amber-700 font-semibold">Place</span>,
      dataIndex: "place",
      render: (text) => (
        <span className="whitespace-nowrap font-medium text-gray-700">
          {text || "-"}
        </span>
      ),
    },
    {
      title: <span className="text-amber-700 font-semibold">LR Copy</span>,
      key: "lr_copy",
      render: (_, record) => {
        const key = lrGroupKey(record);
        const records = record.isMergedRow ? record.underlyingRecords : [record];
        const url = (key && lrCopyByGroup.get(key)) || records.map(lrCopyUrl).find(Boolean);
        return url ? (
          <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
            <Tag color="success" className="m-0 cursor-pointer">Uploaded</Tag>
          </a>
        ) : (
          <Tag color="error" className="m-0">Pending</Tag>
        );
      },
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Transport Name</span>
      ),
      dataIndex: "transport_name",
      render: (text) => (text ? String(text).trim().split(/\s+/)[0] : "-"),
    },
    {
      title: <span className="text-amber-700 font-semibold">Vehicle No</span>,
      dataIndex: "vehicle_no",
      render: (text, record) =>
        text && text !== "-" ? (
          <Tag
            color="success"
            className="font-bold text-xs px-1.5 py-0 m-0 leading-normal bg-emerald-50 text-emerald-900 border border-emerald-400"
          >
            {text}
          </Tag>
        ) : (
          <span className="text-gray-400 font-medium">-</span>
        ),
    },
    {
      // E-waybill No and its date share one column (date under the number)
      title: <span className="text-amber-700 font-semibold">E-waybill No / Date</span>,
      dataIndex: "ewaybill_no",
      render: (text, record) => {
        if (record.isMergedRow) {
          return <Tag color="success" className="m-0">All Updated</Tag>;
        }
        return text ? (
          <div className="leading-tight">
            <div className="font-medium text-gray-800">{text}</div>
            <div className="text-[11px] text-gray-500">
              {record.ewaybill_date ? fmtDate(record.ewaybill_date) : "-"}
            </div>
          </div>
        ) : (
          <Tag color="error" className="m-0">Pending</Tag>
        );
      },
    },
    {
      // The invoice date sits under the invoice number
      title: <span className="text-amber-700 font-semibold">Invoice No / Date</span>,
      dataIndex: "invoice_no",
      render: (text, record) => {
        const dateLine = (
          <div className="text-[11px] text-gray-500 leading-tight">
            {fmtDate(record.invoice_date)}
          </div>
        );
        // A single invoice shows only its own copy status
        if (!record.isMergedRow) {
          const uploadedCopy = hasInvoiceCopy(record);
          return (
            <div>
              <Space size={4}>
                <span>{text}</span>
                <Tag color={uploadedCopy ? "success" : "error"} className="m-0 text-[11px] px-1">
                  {uploadedCopy ? "Uploaded" : "Pending"}
                </Tag>
              </Space>
              {dateLine}
            </div>
          );
        }
        // A consolidated row counts the copies of every invoice under its LR No
        const key = lrGroupKey(record);
        const { uploaded, pending } =
          (key && lrCopyCounts.get(key)) || countInvoiceCopies(record.underlyingRecords);
        return (
          <div>
            <Space size={4}>
              <Tag color="purple" className="m-0">{text}</Tag>
              <Tooltip title="Invoice copies under this LR No">
                <Space size={4}>
                  {uploaded > 0 && (
                    <Tag color="success" className="m-0 text-[11px] px-1">Uploaded - {uploaded}</Tag>
                  )}
                  {pending > 0 && (
                    <Tag color="error" className="m-0 text-[11px] px-1">Pending - {pending}</Tag>
                  )}
                </Space>
              </Tooltip>
            </Space>
            {dateLine}
          </div>
        );
      },
    },
    {
      title: <span className="text-amber-700 font-semibold">Total Qty</span>,
      dataIndex: "total_qty",
    },
    {
      title: <span className="text-amber-700 font-semibold">Grand Total</span>,
      dataIndex: "grand_total",
      render: (_, record) =>
        `₹${invoiceGrandTotal(record).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
    },
    {
      title: twoLineTitle("Total Net Wt", "(Ton)"),
      dataIndex: "total_net_weight",
      render: (val) => (val === null || val === undefined || val === "" ? "-" : val),
    },
    {
      title: twoLineTitle("Payment", "Due Date"),
      dataIndex: "payment_due_date",
      render: (val) => fmtDate(val),
    },
    {
      title: <span className="text-amber-700 font-semibold">Status</span>,
      dataIndex: "invoice_upload_status",
      render: (_, record) => {
        if (record.isMergedRow) {
          return (
            <Tag color="success">
              Consolidated ({record.underlyingRecords?.length || 0})
            </Tag>
          );
        }
        // From the file itself: the server says "Uploaded" even when no copy was attached
        return (
          <Tag color={hasInvoiceCopy(record) ? "success" : "default"}>
            {hasInvoiceCopy(record) ? "Uploaded" : "Pending"}
          </Tag>
        );
      },
    },
    {
      title: <span className="text-amber-700 font-semibold">Actions</span>,
      key: "actions",
      fixed: "right",
      width: 160,
      render: (_, record) => {
        if (record.isMergedRow) {
          return (
            <Button
              size="small"
              type="primary"
              icon={<EyeOutlined />}
              className="bg-amber-500! hover:bg-amber-600! border-none! text-white!"
              onClick={() => {
                setSelectedMergedSupplier(record);
                setSupplierInvoicesModalOpen(true);
              }}
            >
              View Invoices ({record.underlyingRecords?.length || 0})
            </Button>
          );
        }
        return (
          <Space size="small">
            <Tooltip title="Edit Invoice">
              <Button
                type="primary"
                size="small"
                icon={<EditOutlined />}
                className="bg-amber-500! hover:bg-amber-600! border-none! text-white!"
                onClick={() => handleEdit(record)}
              >
                Edit
              </Button>
            </Tooltip>
            <Tooltip title="View details">
              <Button
                size="small"
                icon={<EyeOutlined />}
                className="text-blue-500 hover:text-blue-700 border-blue-300!"
                onClick={() => {
                  setViewRecord(record);
                  setViewModal(true);
                }}
              />
            </Tooltip>
            <Tooltip title="Print/Download Invoice Copy">
              <Button
                size="small"
                icon={<PrinterOutlined />}
                className="text-amber-600 hover:text-amber-800 border-amber-300!"
                onClick={() => handlePrint(record)}
              />
            </Tooltip>
          </Space>
        );
      },
    },
  ];

  // Every value stays on ONE line (dates, LR numbers, amounts used to wrap onto two lines); the table scrolls sideways instead
  const columns = withNoWrap(baseColumns);

  const supplierDetailColumns = [
    {
      title: (
        <span className="text-amber-700 font-semibold">Supplier Name</span>
      ),
      dataIndex: "supplier_name",
      render: (text) => {
        const firstName =
          String(text || "")
            .trim()
            .split(" ")[0] || "-";
        return (
          <Tooltip title={text}>
            <span className="text-amber-900 font-medium">{firstName}</span>
          </Tooltip>
        );
      },
    },
    {
      title: <span className="text-amber-700 font-semibold">LR No</span>,
      dataIndex: "lr_no",
    },
    {
      title: <span className="text-amber-700 font-semibold">LR Date</span>,
      dataIndex: "lr_date",
      render: (val) => fmtDate(val),
    },
    {
      title: <span className="text-amber-700 font-semibold">Place</span>,
      dataIndex: "place",
      render: (text) => (
        <span className="whitespace-nowrap font-medium text-gray-700">
          {text || "-"}
        </span>
      ),
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Transport Name</span>
      ),
      dataIndex: "transport_name",
      render: (text) => (text ? String(text).trim().split(/\s+/)[0] : "-"),
    },
    {
      title: <span className="text-amber-700 font-semibold">Vehicle No</span>,
      dataIndex: "vehicle_no",
      render: (text) =>
        text && text !== "-" ? (
          <Tag
            color="success"
            className="font-bold text-xs px-2.5 py-0.5 bg-emerald-50 text-emerald-900 border border-emerald-400 shadow-2xs"
          >
            {text}
          </Tag>
        ) : (
          <span className="text-gray-400 font-medium">-</span>
        ),
    },
    {
      title: <span className="text-amber-700 font-semibold">E-waybill No</span>,
      dataIndex: "ewaybill_no",
      render: (text) =>
        text ? (
          <span className="font-medium text-gray-800">{text}</span>
        ) : (
          <Tag color="error">Pending</Tag>
        ),
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">E-waybill Date</span>
      ),
      dataIndex: "ewaybill_date",
      render: (val) =>
        val ? <span>{fmtDate(val)}</span> : <Tag color="error">Pending</Tag>,
    },
    {
      title: <span className="text-amber-700 font-semibold">Invoice No</span>,
      dataIndex: "invoice_no",
      render: (text) => (
        <span className="font-semibold text-gray-800">{text}</span>
      ),
    },
    {
      title: <span className="text-amber-700 font-semibold">Invoice Date</span>,
      dataIndex: "invoice_date",
      render: (val) => fmtDate(val),
    },
    {
      title: <span className="text-amber-700 font-semibold">Total Qty</span>,
      dataIndex: "total_qty",
    },
    {
      title: <span className="text-amber-700 font-semibold">Grand Total</span>,
      dataIndex: "grand_total",
      render: (_, record) =>
        `₹${invoiceGrandTotal(record).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
    },
    {
      title: twoLineTitle("Total Net Wt", "(Ton)"),
      dataIndex: "total_net_weight",
    },
    {
      title: twoLineTitle("Payment", "Due Date"),
      dataIndex: "payment_due_date",
      render: (val) => fmtDate(val),
    },
    {
      title: <span className="text-amber-700 font-semibold">Status</span>,
      dataIndex: "invoice_upload_status",
      render: (_, record) => (
        <Tag color={hasInvoiceCopy(record) ? "success" : "default"}>
          {hasInvoiceCopy(record) ? "Uploaded" : "Pending"}
        </Tag>
      ),
    },
    {
      title: <span className="text-amber-700 font-semibold">Actions</span>,
      key: "actions",
      fixed: "right",
      width: 140,
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Edit Invoice">
            <Button
              type="primary"
              size="small"
              icon={<EditOutlined />}
              className="bg-amber-500! hover:bg-amber-600! border-none! text-white!"
              onClick={() => {
                setSupplierInvoicesModalOpen(false);
                handleEdit(record);
              }}
            >
              Edit
            </Button>
          </Tooltip>
          <Tooltip title="View details">
            <Button
              size="small"
              icon={<EyeOutlined />}
              className="text-blue-500 hover:text-blue-700 border-blue-300!"
              onClick={() => {
                setViewRecord(record);
                setViewModal(true);
              }}
            />
          </Tooltip>
          <Tooltip title="Print/Download Invoice Copy">
            <Button
              size="small"
              icon={<PrinterOutlined />}
              className="text-amber-600 hover:text-amber-800 border-amber-300!"
              onClick={() => handlePrint(record)}
            />
          </Tooltip>
        </Space>
      ),
    },
  ];

  const vehicleCountMap = useMemo(() => {
    const map = {};
    (processedTableData || []).forEach((row) => {
      const v = String(row.vehicle_no || "").trim().toUpperCase();
      if (v && v !== "-" && v !== "NULL" && v !== "UNDEFINED") {
        map[v] = (map[v] || 0) + 1;
      }
    });
    return map;
  }, [processedTableData]);

  return (
    <div style={{ minWidth: 0, maxWidth: "100%" }}>
      {/* SCOPED CSS FOR COMPACT ROWS & VEHICLE GREEN BORDER HIGHLIGHT */}
      <style>{`
        .ant-table-tbody > tr > td {
          padding: 6px 7px !important;
        }
        .ant-table-thead > tr > th {
          padding: 8px 7px !important;
        }
        /* Item rows of the entry form: slim inner padding so every field fits one line (no side scroll bar) */
        .item-entry-grid .ant-input-number-input {
          padding-inline: 6px !important;
        }
        .item-entry-grid .ant-input,
        .item-entry-grid .ant-input-disabled {
          padding-inline: 6px !important;
        }
        .item-entry-grid .ant-select-selector {
          padding-inline: 6px !important;
        }
        .ant-table-row.vehicle-highlight-row > td {
          background-color: #f0fdf4 !important;
          border-top: 1.5px solid #22c55e !important;
          border-bottom: 1.5px solid #22c55e !important;
          padding-top: 5px !important;
          padding-bottom: 5px !important;
        }
        .ant-table-row.vehicle-highlight-row > td:first-child {
          border-left: 3.5px solid #16a34a !important;
          border-top-left-radius: 4px !important;
          border-bottom-left-radius: 4px !important;
        }
        .ant-table-row.vehicle-highlight-row > td:last-child {
          border-right: 2px solid #16a34a !important;
          border-top-right-radius: 4px !important;
          border-bottom-right-radius: 4px !important;
        }
        .ant-table-row.vehicle-highlight-row:hover > td {
          background-color: #dcfce7 !important;
        }
        /* Drill-down list: tighter cells and two-line headings so a whole invoice fits in one row */
        .supplier-invoices-table .ant-table-tbody > tr > td {
          padding: 6px 5px !important;
          font-size: 12px;
        }
        .supplier-invoices-table .ant-table-thead > tr > th {
          padding: 6px 5px !important;
          font-size: 12px;
          white-space: normal !important;
        }
      `}</style>

      {/* FILTER HEADER CARD */}
      <Row justify="space-between" gutter={[0, 8]} style={{ marginBottom: 16 }}>
        <Col>
          <Input
            placeholder="Search invoice no..."
            value={searchText}
            prefix={<SearchOutlined className="text-amber-600!" />}
            style={{ width: 250, marginRight: 10 }}
            className="border-amber-300! focus:border-amber-500!"
            onChange={(e) => handleSearch(e.target.value)}
          />
          <Button
            icon={<FilterOutlined />}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
            onClick={handleReset}
          >
            Reset
          </Button>
        </Col>
        <Col>
          <Button
            icon={<DownloadOutlined />}
            style={{ marginRight: 10 }}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
            onClick={handleExport}
          >
            Export
          </Button>
          <Dropdown
            menu={{
              items: [
                {
                  key: "with_flow",
                  icon: <TruckOutlined className="text-amber-600" />,
                  label: (
                    <div className="py-1">
                      <div className="font-semibold text-gray-800">
                        With Flow (Standard PO)
                      </div>
                      <div className="text-xs text-gray-500">
                        From Vehicle Placement & Loading Advice
                      </div>
                    </div>
                  ),
                  onClick: () => openAddModal("with_flow"),
                },
                {
                  type: "divider",
                },
                {
                  key: "by_contract",
                  icon: <FileTextOutlined className="text-amber-600" />,
                  label: (
                    <div className="py-1">
                      <div className="font-semibold text-gray-800">
                        By Contract (Direct)
                      </div>
                      <div className="text-xs text-gray-500">
                        Direct Entry against Purchase Contract
                      </div>
                    </div>
                  ),
                  onClick: () => openAddModal("by_contract"),
                },
              ],
            }}
            trigger={["click"]}
            placement="bottomRight"
          >
            <Button
              type="primary"
              icon={<PlusOutlined />}
              className="bg-amber-500! hover:bg-amber-600! border-none!"
            >
              Add New <DownOutlined className="text-xs ml-1" />
            </Button>
          </Dropdown>
        </Col>
      </Row>

      {/* TABLE VIEW */}
      {/* The wide table scrolls INSIDE this card (contain: inline-size stops it from stretching the whole
          page sideways, which pushed Search / Export / Add New off the right edge of the screen) */}
      <div
        className="border border-amber-300 rounded-lg p-3 shadow-md bg-white"
        style={{ width: "100%", maxWidth: "100%", minWidth: 0, contain: "inline-size" }}
      >
        <h2 className="text-lg font-semibold text-amber-700 mb-0">
          Purchase Invoices
        </h2>
        <p className="text-amber-600 mb-2">
          Manage and verify your purchase invoice logs
        </p>

        <Table
          size="small"
          columns={columns}
          dataSource={processedTableData}
          loading={loading}
          rowKey="id"
          pagination={{ pageSize: 10 }}
          className="border-amber-100"
          scroll={{ x: "max-content" }}
          onRow={(record) => {
            const vKey = String(record.vehicle_no || "").trim().toUpperCase();
            const isSameVehicle =
              record.isMergedRow || (vKey && (vehicleCountMap[vKey] || 0) > 1);

            return {
              onDoubleClick: () => {
                if (record.isMergedRow) {
                  setSelectedMergedSupplier(record);
                  setSupplierInvoicesModalOpen(true);
                }
              },
              className: isSameVehicle
                ? "vehicle-highlight-row cursor-pointer font-medium"
                : "hover:bg-amber-50/40 transition-colors",
            };
          }}
        />
      </div>

      {/* CREATE / EDIT PURCHASE ENTRY MODAL */}
      <Modal
        title={
          <div className="flex items-center gap-3">
            <span className="text-amber-800 text-2xl font-semibold">
              {editingId
                ? "Edit Purchase Entry Form"
                : invoiceCreationMode === "by_contract"
                ? "Purchase Entry Form (By Contract)"
                : "Purchase Entry Form (With Flow)"}
            </span>
            {!editingId && (
              <Tag
                color={invoiceCreationMode === "by_contract" ? "purple" : "gold"}
                className="font-bold uppercase text-xs"
              >
                {invoiceCreationMode === "by_contract" ? "By Contract" : "With Flow"}
              </Tag>
            )}
          </div>
        }
        open={modalOpen}
        // Once the form has opened (its animation done) a NEW invoice starts on the Supplier Name with its list open;
        // opening an existing invoice does not
        afterOpenChange={(opened) => {
          if (opened && !editingId) {
            supplierSelectRef.current?.focus();
            setSupplierOpen(true);
          } else if (!opened) {
            setSupplierOpen(false);
          }
        }}
        onCancel={() => {
          setModalOpen(false);
          setEditingId(null);
        }}
        footer={[
          <Button
            key="cancel"
            onClick={() => {
              setModalOpen(false);
              setEditingId(null);
            }}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Cancel
          </Button>,
          <Button
            key="save"
            type="primary"
            loading={submitting}
            onClick={handleSubmit}
            className="bg-amber-500! hover:bg-amber-600! border-none!"
          >
            {editingId ? "Update Entry" : "Save Entry"}
          </Button>,
        ]}
        width="98vw"
        style={{ maxWidth: 1720, top: 12 }}
        destroyOnClose
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ dispatch_from: "Haldia" }}
          onValuesChange={(changedValues) => {
            // E-waybill Date follows LR Date (By Contract, new invoice) until the user types their own
            if ("ewaybill_date" in changedValues) {
              ewaybillFollowsLrRef.current = false;
            }
            if (
              "lr_date" in changedValues &&
              invoiceCreationMode === "by_contract" &&
              !editingId &&
              ewaybillFollowsLrRef.current
            ) {
              form.setFieldsValue({ ewaybill_date: changedValues.lr_date });
            }
            // Invoice Date follows LR Date as well (and Payment Due Date = Invoice Date + 10 days),
            // until the user picks their own Invoice Date
            if ("invoice_date" in changedValues) {
              invoiceFollowsLrRef.current = false;
            }
            if (
              "lr_date" in changedValues &&
              invoiceCreationMode === "by_contract" &&
              !editingId &&
              invoiceFollowsLrRef.current
            ) {
              const lrDate = parseApiDate(changedValues.lr_date);
              if (lrDate && lrDate.isValid()) {
                form.setFieldsValue({
                  invoice_date: lrDate,
                  payment_due_date: addDueDays(lrDate),
                });
              }
            }
            if (changedValues.invoice_date) {
              const invDate = parseApiDate(changedValues.invoice_date);
              if (invDate && invDate.isValid()) {
                form.setFieldsValue({
                  payment_due_date: addDueDays(invDate),
                });
              }
            }
          }}
        >
          {/* Header Info Block */}
          <Card
            size="small"
            style={{ marginBottom: 16, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "12px 16px" } }}
          >
            <h6 className="text-amber-600 font-bold mb-3">Header Details</h6>
            <Row gutter={[12, 12]}>
              <Col span={5}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      Supplier Name
                    </span>
                  }
                  name="vendor"
                  rules={[{ required: true, message: "Supplier is required" }]}
                >
                  <Select
                    ref={supplierSelectRef}
                    // Add New: the supplier list is already open, nothing to click first
                    open={supplierOpen}
                    onDropdownVisibleChange={setSupplierOpen}
                    placeholder="Select Supplier"
                    showSearch
                    optionFilterProp="children"
                    onChange={handleSupplierChange}
                  >
                    {(invoiceCreationMode === "by_contract" &&
                    allVendorsList.length > 0
                      ? allVendorsList
                      : suppliers
                    ).map((s) => (
                      <Option key={s.id} value={s.id}>
                        {s.name}
                      </Option>
                    ))}
                  </Select>
                </Form.Item>
                <Form.Item name="supplier_name" hidden>
                  <Input />
                </Form.Item>
              </Col>

              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      Supplier GST
                    </span>
                  }
                  name="supplier_gst"
                >
                  <Input
                    placeholder="e.g. 21AAECP1234F1Z5"
                    className="font-bold text-gray-900 border-amber-300!"
                    style={{
                      color: "#111827",
                      WebkitTextFillColor: "#111827",
                      fontWeight: 700,
                    }}
                    onChange={handleSupplierGstChange}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">Place</span>
                  }
                  name="place"
                >
                  <Input
                    disabled={invoiceCreationMode !== "by_contract"}
                    className={
                      invoiceCreationMode === "by_contract"
                        ? "font-bold text-gray-900 border-amber-300!"
                        : "bg-gray-50! font-bold text-gray-900"
                    }
                    style={{
                      color: "#111827",
                      WebkitTextFillColor: "#111827",
                      fontWeight: 700,
                    }}
                    placeholder="Supplier City"
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">LR No</span>
                  }
                  name="lr_no"
                >
                  <Input
                    ref={lrNoRef}
                    // Moves on when Enter is RELEASED: the key-up must not land on the date box, which
                    // already holds today's date and would treat it as "date complete" and skip ahead.
                    onKeyDown={enterDown("lr")}
                    onKeyUp={(e) => {
                      if (enterUp("lr", e)) lrDateRef.current?.focus();
                    }}
                    // 53 / 053 typed after the prefix is written as 0053
                    onBlur={(e) => {
                      const typed = e.target.value;
                      if (
                        invoiceCreationMode === "by_contract" &&
                        typed !== lrFocusValueRef.current
                      ) {
                        const padded = padLrNo(typed);
                        if (padded !== typed) form.setFieldsValue({ lr_no: padded });
                      }
                    }}
                    disabled={invoiceCreationMode !== "by_contract"}
                    placeholder={
                      invoiceCreationMode === "by_contract" ? "Enter LR No" : "-"
                    }
                    // Tabbing into an input selects its text; typing would then wipe the supplier's prefix
                    // ("SR/HLD/", "LR/BHD/"...). Keep the prefix and put the cursor after it instead.
                    onFocus={(e) => {
                      const el = e.target;
                      lrFocusValueRef.current = el.value;
                      if (
                        invoiceCreationMode === "by_contract" &&
                        /^[A-Za-z0-9 _-]+\//.test(String(el.value || ""))
                      ) {
                        setTimeout(() => {
                          try {
                            el.setSelectionRange(el.value.length, el.value.length);
                          } catch {
                            /* element unmounted */
                          }
                        }, 0);
                      }
                    }}
                    className={
                      invoiceCreationMode === "by_contract"
                        ? "font-bold text-gray-900 border-amber-300!"
                        : "bg-gray-50! font-bold text-gray-900"
                    }
                    style={{
                      color: "#111827",
                      WebkitTextFillColor: "#111827",
                      fontWeight: 700,
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      LR Date
                    </span>
                  }
                  name="lr_date"
                >
                  <AppDatePicker
                    ref={lrDateRef}
                    onTabComplete={() => {
                      // On to Transport Name with its list already open
                      setTimeout(() => {
                        transportSelectRef.current?.focus();
                        setTransportOpen(true);
                      }, 50);
                    }}
                    disabled={invoiceCreationMode !== "by_contract"}
                    placeholder={
                      invoiceCreationMode === "by_contract"
                        ? "Select LR Date"
                        : "-"
                    }
                    className={`w-full ${
                      invoiceCreationMode === "by_contract"
                        ? "font-bold text-gray-900 border-amber-300!"
                        : "bg-gray-50! font-bold text-gray-900"
                    }`}
                    style={{
                      color: "#111827",
                      WebkitTextFillColor: "#111827",
                      fontWeight: 700,
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={5}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      Transport Name
                    </span>
                  }
                  name="transport_name"
                >
                  {invoiceCreationMode === "by_contract" ? (
                    <Select
                      ref={transportSelectRef}
                      open={transportOpen}
                      onDropdownVisibleChange={setTransportOpen}
                      placeholder="Select or Search Transporter"
                      showSearch
                      allowClear
                      optionFilterProp="children"
                      // The box shows the plain value; the dropdown still shows `Use "..."` for typed text
                      optionLabelProp="label"
                      className="w-full font-bold text-gray-900"
                      onChange={(val) => {
                        form.setFieldsValue({ transport_name: val });
                        // Moving to / from One Time Transport swaps the Vehicle No between a list and a typed
                        // box, so the vehicle of the other kind of transport is dropped
                        if (isOneTimeTransport(val) !== isOneTimeTransportSelected) {
                          form.setFieldsValue({ vehicle_no: undefined });
                        }
                        // antd clears its own search box on select but never calls onSearch(""), so the
                        // typed text must be dropped here or onBlur would overwrite the picked option.
                        setCustomTransporterInput("");
                        if (val) setTimeout(() => vehicleSelectRef.current?.focus(), 50);
                      }}
                      onSearch={(val) => setCustomTransporterInput(val)}
                      filterOption={(input, option) =>
                        String(option?.children || "")
                          .toLowerCase()
                          .includes(String(input || "").toLowerCase())
                      }
                      onBlur={() => {
                        if (customTransporterInput) {
                          form.setFieldsValue({
                            transport_name: customTransporterInput,
                          });
                          setCustomTransporterInput("");
                        }
                      }}
                    >
                      {allKnownTransporters.map((t) => (
                        <Option key={t.value} value={t.value} label={t.label}>
                          {t.label}
                        </Option>
                      ))}
                      {customTransporterInput &&
                      !allKnownTransporters.some(
                        (t) =>
                          t.value.toLowerCase() ===
                          customTransporterInput.toLowerCase(),
                      ) ? (
                        <Option
                          key={customTransporterInput}
                          value={customTransporterInput}
                          label={customTransporterInput}
                        >
                          Use "{customTransporterInput}"
                        </Option>
                      ) : null}
                    </Select>
                  ) : (
                    <Input
                      disabled
                      className="bg-gray-50! font-bold text-gray-900"
                      style={{
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        fontWeight: 700,
                      }}
                    />
                  )}
                </Form.Item>
              </Col>

              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      Vehicle No
                    </span>
                  }
                  name="vehicle_no"
                  rules={[
                    { required: true, message: "Vehicle No is required" },
                  ]}
                  normalize={
                    invoiceCreationMode === "by_contract" && isOneTimeTransportSelected
                      ? (v) => String(v ?? "").toUpperCase()
                      : undefined
                  }
                >
                  {invoiceCreationMode === "by_contract" && isOneTimeTransportSelected ? (
                    // One Time Transport has no vehicles of its own: the number is typed in
                    <Input
                      ref={vehicleSelectRef}
                      placeholder="Type Vehicle No"
                      allowClear
                      maxLength={20}
                      className="font-bold text-gray-900 border-amber-300!"
                      style={{ color: "#111827", WebkitTextFillColor: "#111827", fontWeight: 700 }}
                      disabled={!form.getFieldValue("vendor")}
                      // Enter moves on when released (key-up): E-waybill No itself moves on at Enter key-up, so
                      // advancing on key-down would carry straight through to E-waybill Date
                      onKeyDown={enterDown("vehicle")}
                      onKeyUp={(e) => {
                        if (enterUp("vehicle", e) && String(e.target.value || "").trim()) {
                          ewaybillNoRef.current?.focus();
                        }
                      }}
                    />
                  ) : invoiceCreationMode === "by_contract" ? (
                    <Select
                      ref={vehicleSelectRef}
                      placeholder="Select or Search Vehicle No"
                      showSearch
                      allowClear
                      optionFilterProp="children"
                      // The box shows the plain value; the dropdown still shows `Use "..."` for typed text
                      optionLabelProp="label"
                      className="w-full font-bold text-gray-900"
                      onChange={(val) => {
                        form.setFieldsValue({ vehicle_no: val });
                        // antd clears its own search box on select but never calls onSearch(""), so the
                        // typed text (e.g. "1234") must be dropped here, otherwise onBlur would overwrite
                        // the picked vehicle (OD09F1234) with it.
                        setCustomVehicleInput("");
                        if (val) setTimeout(() => ewaybillNoRef.current?.focus(), 50);
                      }}
                      onSearch={(val) => setCustomVehicleInput(val)}
                      filterOption={(input, option) =>
                        String(option?.children || "")
                          .toLowerCase()
                          .includes(String(input || "").toLowerCase())
                      }
                      onBlur={() => {
                        if (customVehicleInput) {
                          form.setFieldsValue({
                            vehicle_no: customVehicleInput,
                          });
                          setCustomVehicleInput("");
                        }
                      }}
                      disabled={!form.getFieldValue("vendor")}
                    >
                      {allKnownVehicles.map((v) => (
                        <Option key={v.value} value={v.value} label={v.label}>
                          {v.label}
                        </Option>
                      ))}
                      {customVehicleInput &&
                        !allKnownVehicles.some(
                          (v) =>
                            v.value.toLowerCase() ===
                            customVehicleInput.toLowerCase(),
                        ) && (
                          <Option
                            key={customVehicleInput}
                            value={customVehicleInput}
                            label={customVehicleInput}
                          >
                            Use "{customVehicleInput}"
                          </Option>
                        )}
                    </Select>
                  ) : (
                    <Select
                      ref={vehicleSelectRef}
                      placeholder="Select Pending Vehicle"
                      showSearch
                      allowClear
                      open={vehicleDropdownOpen}
                      onDropdownVisibleChange={(open) =>
                        setVehicleDropdownOpen(open)
                      }
                      optionFilterProp="children"
                      onChange={handleVehicleChange}
                      disabled={!form.getFieldValue("vendor")}
                    >
                      {availableVehicles.map((v) => (
                        <Option key={v.vehicle_no} value={v.vehicle_no}>
                          {v.vehicle_no}
                        </Option>
                      ))}
                    </Select>
                  )}
                </Form.Item>
              </Col>

              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      E-waybill No
                    </span>
                  }
                  name="ewaybill_no"
                >
                  <Input
                    ref={ewaybillNoRef}
                    placeholder="Enter E-waybill No"
                    // A complete 12 digit E-waybill number: go straight to the date. Done on key-up so the
                    // released key is not delivered to the date box (it may already hold a date).
                    // Enter moves on when RELEASED: E-waybill Date is already filled, and a key-up that
                    // lands on it would count as "date complete" and skip straight past it.
                    onKeyDown={enterDown("ewaybill")}
                    onKeyUp={(e) => {
                      if (enterUp("ewaybill", e)) {
                        ewaybillDateRef.current?.focus();
                        return;
                      }
                      if (
                        /^\d$/.test(e.key) &&
                        /^\d{12}$/.test(String(e.target.value).trim())
                      ) {
                        ewaybillDateRef.current?.focus();
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      E-waybill Date
                    </span>
                  }
                  name="ewaybill_date"
                >
                  <AppDatePicker
                    ref={ewaybillDateRef}
                    className="w-full"
                    disabledDate={(current) =>
                      createFinancialYearDisabledDate(selectedFY)(current)
                    }
                    onTabComplete={() => {
                      setTimeout(() => invoiceNoRef.current?.focus(), 50);
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      Invoice No
                    </span>
                  }
                  name="invoice_no"
                  rules={[
                    { required: true, message: "Invoice No is required" },
                  ]}
                >
                  <Input
                    ref={invoiceNoRef}
                    placeholder="Enter Invoice No"
                    // A complete 10 digit invoice number: go straight to the date (on key-up, see E-waybill No)
                    // Enter also moves on when released: Invoice Date is already filled from LR Date
                    onKeyUp={(e) => {
                      if (
                        enterUp("invoice", e) ||
                        (/^\d$/.test(e.key) &&
                          /^\d{10}$/.test(String(e.target.value).trim()))
                      ) {
                        invoiceDateRef.current?.focus();
                      }
                    }}
                    onKeyDown={enterDown("invoice")}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      Invoice Date
                    </span>
                  }
                  name="invoice_date"
                  rules={[
                    { required: true, message: "Invoice Date is required" },
                  ]}
                >
                  <AppDatePicker
                    ref={invoiceDateRef}
                    className="w-full"
                    disabledDate={(current) =>
                      createFinancialYearDisabledDate(selectedFY)(current)
                    }
                    onChange={(date) => {
                      if (date) {
                        const parsed = parseApiDate(date);
                        if (parsed && parsed.isValid()) {
                          form.setFieldsValue({
                            payment_due_date: addDueDays(parsed),
                          });
                        }
                      }
                    }}
                    onTabComplete={() => {
                      if (invoiceCreationMode === "by_contract") {
                        // Payment Due Date fills itself (+10 days): straight into the first item, list open
                        setTimeout(() => {
                          itemSelectRefs.current[0]?.focus();
                          setOpenItemIdx(0);
                        }, 50);
                      } else {
                        setTimeout(() => paymentDueDateRef.current?.focus(), 50);
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      Payment Due Date
                    </span>
                  }
                  name="payment_due_date"
                >
                  <AppDatePicker
                    ref={paymentDueDateRef}
                    className="w-full"
                    disabledDate={(current) =>
                      createFinancialYearDisabledDate(selectedFY)(current)
                    }
                    onTabComplete={() => {
                      if (invoiceCreationMode === "by_contract") {
                        // Straight into the first item, with its list already open
                        setTimeout(() => {
                          itemSelectRefs.current[0]?.focus();
                          setOpenItemIdx(0);
                        }, 50);
                      } else {
                        setTimeout(() => rateSelectRefs.current[0]?.focus(), 50);
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              {/* Filled by the In-Transit screen when the invoice is received; never typed here */}
              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold">
                      Receiving Date
                    </span>
                  }
                  name="invoice_receiving_date"
                  tooltip="Set when the invoice is received in Purchase In-Transit"
                >
                  <Input
                    disabled
                    placeholder="Not received yet"
                    className="bg-gray-50! font-bold text-gray-900"
                    style={{ color: "#111827", WebkitTextFillColor: "#111827", fontWeight: 700 }}
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* Items Card */}
          <Card
            size="small"
            style={{
              marginBottom: 16,
              border: "1px solid #FDE68A",
              overflowX: "auto",
            }}
            styles={{ body: { padding: "12px 16px" } }}
          >
            <div className="item-entry-grid" style={{ minWidth: 1100 }}>
              <div className="flex justify-between items-center mb-2">
                <h6 className="text-amber-600 font-bold mb-0">
                  Items Information
                </h6>
              </div>

              {/* Table Header */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: ITEM_GRID_COLUMNS,
                  gap: "6px",
                  alignItems: "center",
                  paddingBottom: "6px",
                  marginBottom: "6px",
                  fontWeight: "bold",
                  fontSize: "12px",
                  color: "#92400E",
                  borderBottom: "1px solid #FEF3C7",
                }}
              >
                <div className="text-left">Item Name</div>
                <div className="text-center">Avail Qty</div>
                <div className="text-center">Invoice Qty</div>
                <div className="text-center">Unit</div>
                <div className="text-center">Net Wt (Kg)</div>
                <div className="text-center">GST %</div>
                <div className="text-left">Rate (Souda)</div>
                <div className="text-center">Taxable Amt</div>
                <div className="text-center">SGST</div>
                <div className="text-center">CGST</div>
                <div className="text-center">IGST</div>
                <div className="text-center">Total Amount (₹)</div>
                <div className="text-center">Action</div>
              </div>

              {/* Items List Rows */}
              <Form.List name="items">
                {(fields) => (
                  <>
                    {fields.map((field) => {
                      const itemName = form.getFieldValue([
                        "items",
                        field.name,
                        "item_name",
                      ]);
                      const availableRates =
                        soudaRatesMap[itemName] ||
                        soudaRatesMap[field.name] ||
                        [];
                      // the contract (item) this row's rate was picked from: the Rate list shows exactly that one
                      const rowContractItemId = form.getFieldValue([
                        "items",
                        field.name,
                        "purchase_contract_item",
                      ]);
                      const pickedRateOption = rowContractItemId
                        ? availableRates.find(
                            (r) =>
                              String(r.purchase_contract_item_id) ===
                              String(rowContractItemId),
                          )
                        : null;

                      return (
                        <div
                          key={field.key}
                          style={{
                            display: "grid",
                            gridTemplateColumns: ITEM_GRID_COLUMNS,
                            gap: "6px",
                            alignItems: "center",
                            marginBottom: "6px",
                          }}
                        >
                          {/* 1. Item Name */}
                          {/* Tab on the waiting blank row (its Item list open, nothing picked) skips the row and goes on to the
                              Despatch / Ship To section. It is caught here, in the capture phase, because the list itself would
                              take the Tab as "pick the highlighted item" before the Select's own onKeyDown ever runs. */}
                          <div
                            onKeyDownCapture={(e) => {
                              if (
                                e.key === "Tab" &&
                                !e.shiftKey &&
                                isWaitingBlankRow(field.name)
                              ) {
                                e.preventDefault();
                                e.stopPropagation();
                                goDispatchSection();
                              }
                            }}
                          >
                            {invoiceCreationMode === "by_contract" ? (
                              <Form.Item
                                name={[field.name, "item_name"]}
                                style={{ marginBottom: 0 }}
                                rules={[
                                  {
                                    required: true,
                                    message: "Select item",
                                  },
                                ]}
                              >
                                <Select
                                  ref={(el) =>
                                    (itemSelectRefs.current[field.name] = el)
                                  }
                                  open={openItemIdx === field.name}
                                  onDropdownVisibleChange={(open) =>
                                    setOpenItemIdx(open ? field.name : null)
                                  }
                                  placeholder="Select Item"
                                  showSearch
                                  optionFilterProp="children"
                                  className="w-full font-bold text-xs"
                                  onChange={(val, opt) => {
                                    handleByContractItemSelect(
                                      field.name,
                                      val,
                                      opt,
                                    );
                                    // Item chosen: on to its quantity
                                    setTimeout(
                                      () => qtyInputRefs.current[field.name]?.focus(),
                                      50,
                                    );
                                  }}
                                >
                                  {vendorProducts.map((p) => {
                                    const pName = p.name || p.product_name;
                                    return (
                                      <Option
                                        key={p.id || p.product_id || pName}
                                        value={pName}
                                        data={p}
                                      >
                                        {pName}
                                      </Option>
                                    );
                                  })}
                                </Select>
                              </Form.Item>
                            ) : (
                              <Tooltip
                                title={
                                  itemName ||
                                  form.getFieldValue([
                                    "items",
                                    field.name,
                                    "item_name",
                                  ]) ||
                                  "Item Name"
                                }
                                placement="topLeft"
                              >
                                <Form.Item
                                  name={[field.name, "item_name"]}
                                  style={{ marginBottom: 0 }}
                                >
                                  <Input
                                    disabled
                                    className="bg-gray-50! font-bold text-gray-900 text-xs"
                                    style={{
                                      color: "#111827",
                                      WebkitTextFillColor: "#111827",
                                      fontWeight: 700,
                                    }}
                                  />
                                </Form.Item>
                              </Tooltip>
                            )}
                            <Form.Item
                              name={[field.name, "sale_contract"]}
                              hidden
                            >
                              <Input />
                            </Form.Item>
                            <Form.Item
                              name={[field.name, "sale_contract_item"]}
                              hidden
                            >
                              <Input />
                            </Form.Item>
                            <Form.Item name={[field.name, "product"]} hidden>
                              <Input />
                            </Form.Item>
                            <Form.Item
                              name={[field.name, "unit_net_wt"]}
                              hidden
                            >
                              <InputNumber />
                            </Form.Item>
                          </div>

                        {/* 2. Avail Qty */}
                        <div>
                          <Form.Item
                            name={[field.name, "qty"]}
                            style={{ marginBottom: 0 }}
                          >
                            <Input
                              disabled
                              className="w-full bg-gray-50! font-bold text-center text-gray-900 text-xs"
                              style={{
                                color: "#111827",
                                fontWeight: 700,
                                WebkitTextFillColor: "#111827",
                              }}
                            />
                          </Form.Item>
                          <Form.Item name={[field.name, "available_qty"]} hidden>
                            <Input />
                          </Form.Item>
                          <Form.Item name={[field.name, "original_qty"]} hidden>
                            <InputNumber />
                          </Form.Item>
                          <Form.Item
                            name={[field.name, "already_invoiced_qty"]}
                            hidden
                          >
                            <InputNumber />
                          </Form.Item>
                        </div>

                        {/* 3. Invoice Qty */}
                        <div>
                          <Form.Item
                            name={[field.name, "invoice_qty"]}
                            style={{ marginBottom: 0 }}
                            rules={[{ required: true, message: "Required" }]}
                          >
                            <InputNumber
                              min={0.01}
                              max={
                                invoiceCreationMode === "by_contract"
                                  ? undefined
                                  : (() => {
                                      const allItems = form.getFieldValue("items") || [];
                                      const current = allItems[field.name] || {};
                                      const totalAv = Number(
                                        current.available_qty !== undefined
                                          ? current.available_qty
                                          : (current.original_qty !== undefined
                                              ? current.original_qty
                                              : (current.qty || 0))
                                      );
                                      const otherAlloc = allItems
                                        .filter(
                                          (it, idx) =>
                                            idx !== field.name &&
                                            ((it.product && it.product === current.product) ||
                                              (it.item_name && it.item_name === current.item_name))
                                        )
                                        .reduce(
                                          (sum, it) =>
                                            sum +
                                            Number(
                                              it.invoice_qty !== undefined
                                                ? it.invoice_qty
                                                : it.qty || 0
                                            ),
                                          0
                                        );
                                      return Math.max(0.01, Number((totalAv - otherAlloc).toFixed(3)));
                                    })()
                              }
                              precision={2}
                              ref={(el) => (qtyInputRefs.current[field.name] = el)}
                              // Quantity done (Enter or Tab): to the Rate Selection (Souda) with its list open
                              onPressEnter={() => goToRateSelect(field.name)}
                              onKeyDown={(e) => {
                                if (e.key === "Tab" && !e.shiftKey) {
                                  e.preventDefault();
                                  goToRateSelect(field.name);
                                }
                              }}
                              className="w-full border-amber-400! font-bold text-center text-gray-900 text-xs"
                              placeholder="Qty"
                              onChange={(val) =>
                                handleInvoiceQtyChange(field.name, val)
                              }
                            />
                          </Form.Item>
                        </div>

                        {/* 4. Unit */}
                        <div>
                          <Form.Item
                            name={[field.name, "unit"]}
                            style={{ marginBottom: 0 }}
                          >
                            <Input
                              disabled
                              className="w-full bg-gray-50! text-center px-1 font-bold text-gray-900 text-xs"
                              style={{
                                color: "#111827",
                                WebkitTextFillColor: "#111827",
                                fontWeight: 700,
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 5. Net Wt - stored and calculated in Ton, shown in Kg (the Total row below stays in Ton) */}
                        <div>
                          <Form.Item
                            name={[field.name, "net_wt"]}
                            style={{ marginBottom: 0 }}
                            getValueProps={(tonValue) => ({ value: tonToKgText(tonValue) })}
                          >
                            <Input
                              disabled
                              className="w-full bg-gray-50! text-center font-bold text-gray-900 text-xs"
                              style={{
                                color: "#111827",
                                WebkitTextFillColor: "#111827",
                                fontWeight: 700,
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 6. GST % */}
                        <div>
                          <Form.Item
                            name={[field.name, "gst_percent"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              disabled
                              controls={false}
                              className="w-full bg-gray-50! text-center p-0 font-bold text-gray-900 text-xs"
                              style={{
                                color: "#111827",
                                WebkitTextFillColor: "#111827",
                                fontWeight: 700,
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 7. Rate Selection */}
                        <div>
                          <Form.Item
                            name={[field.name, "rate"]}
                            style={{ marginBottom: 0 }}
                            rules={[{ required: true, message: "Select rate" }]}
                            // The row keeps the rate (a number), the list works with the contract item: the option shown as
                            // picked is the contract this row was linked to, and a click hands over that option's rate.
                            // (null, not undefined, when there is no rate: an undefined value makes the Select keep the
                            // clicked option by itself, and an expired contract's rate would show up in the box)
                            getValueProps={(rate) => ({
                              value: pickedRateOption
                                ? rateOptionId(pickedRateOption)
                                : (rate ?? null),
                            })}
                            // an expired contract gives nothing: the row keeps the rate it had (handleRateChange shows the message)
                            getValueFromEvent={(val, option) =>
                              option?.data?.is_expired
                                ? form.getFieldValue(["items", field.name, "rate"])
                                : (option?.data?.rate ?? val)
                            }
                          >
                            <Select
                              ref={(el) =>
                                (rateSelectRefs.current[field.name] = el)
                              }
                              open={openRateIdx === field.name}
                              onDropdownVisibleChange={(open) => {
                                // a click on an expired contract keeps the list open, to pick another contract
                                if (!open && Date.now() - expiredPickAtRef.current < 400) return;
                                setOpenRateIdx(open ? field.name : null);
                              }}
                              placeholder="Select Rate"
                              frequentFirst={false} // oldest contract first
                              className="w-full font-bold text-xs"
                              optionLabelProp="label"
                              // a saved rate whose souda list is not loaded still shows with 2 decimals (₹120.90)
                              labelRender={({ label, value }) =>
                                label ??
                                (value === undefined || value === null || value === ""
                                  ? null
                                  : `₹${Number(value).toFixed(2)}`)
                              }
                              popupMatchSelectWidth={false}
                              dropdownStyle={{
                                minWidth: 720,
                                borderRadius: 8,
                                padding: 4,
                              }}
                              onChange={(val, option) =>
                                handleRateChange(
                                  field.name,
                                  option.data?.rate,
                                  option.data,
                                )
                              }
                              dropdownRender={(menu) => (
                                <div>
                                  <div
                                    style={{
                                      display: "grid",
                                      gridTemplateColumns:
                                        "1.9fr 1fr 1fr 0.8fr 1fr 0.8fr 1fr",
                                      gap: "8px",
                                      padding: "8px 12px",
                                      background: "#FEF3C7",
                                      fontWeight: "bold",
                                      fontSize: "12px",
                                      borderBottom: "1px solid #FDE68A",
                                      color: "#78350F",
                                    }}
                                  >
                                    <span>Souda No</span>
                                    <span>Date</span>
                                    <span>Souda Qty</span>
                                    <span>Used</span>
                                    <span>Balance</span>
                                    <span>Unit</span>
                                    <span>Rate</span>
                                  </div>
                                  {menu}
                                  {availableRates.some((r) => r.is_expired) && (
                                    <div
                                      style={{
                                        padding: "6px 12px",
                                        fontSize: "11px",
                                        color: "#9F1239",
                                        background: "#FFE4E6",
                                        borderTop: "1px solid #FECDD3",
                                      }}
                                    >
                                      Red row = this contract is already expired
                                    </div>
                                  )}
                                </div>
                              )}
                            >
                              {availableRates.map((r) => (
                                <Option
                                  key={rateOptionId(r)}
                                  value={rateOptionId(r)}
                                  label={`₹${Number(r.rate || 0).toFixed(2)}`}
                                  data={r}
                                  className={r.is_expired ? "rate-option-expired" : undefined}
                                  title={
                                    r.is_expired
                                      ? `Contract expired${r.valid_till ? ` on ${fmtDate(r.valid_till)}` : ""}`
                                      : undefined
                                  }
                                >
                                  <div
                                    style={{
                                      display: "grid",
                                      gridTemplateColumns:
                                        "1.9fr 1fr 1fr 0.8fr 1fr 0.8fr 1fr",
                                      gap: "8px",
                                      fontSize: "12px",
                                      padding: "4px 0",
                                      alignItems: "center",
                                      color: "#374151",
                                    }}
                                  >
                                    <span className="font-semibold text-amber-900">
                                      {r.souda_no}
                                      {r.is_expired ? (
                                        <span className="rate-expired-tag">Expired</span>
                                      ) : null}
                                    </span>
                                    <span>{fmtDate(r.souda_date)}</span>
                                    <span>{r.souda_qty}</span>
                                    <span>{r.used_qty ?? 0}</span>
                                    <span className="text-amber-700 font-semibold">
                                      {r.balance_qty}
                                    </span>
                                    <span>{r.unit || "-"}</span>
                                    <span className="font-bold text-green-700">
                                      ₹{Number(r.rate || 0).toFixed(2)}
                                    </span>
                                  </div>
                                </Option>
                              ))}
                            </Select>
                          </Form.Item>
                          <Form.Item
                            name={[field.name, "purchase_contract"]}
                            hidden
                          >
                            <Input />
                          </Form.Item>
                          <Form.Item
                            name={[field.name, "purchase_contract_item"]}
                            hidden
                          >
                            <Input />
                          </Form.Item>
                        </div>

                        {/* 8. Taxable Amt */}
                        <div>
                          <Form.Item
                            name={[field.name, "taxable_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              disabled
                              className="w-full bg-gray-50! text-center font-bold text-gray-900 text-xs"
                              precision={2}
                              style={{
                                width: "100%",
                                color: "#111827",
                                WebkitTextFillColor: "#111827",
                                fontWeight: 700,
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 9. SGST */}
                        <div>
                          <Form.Item
                            name={[field.name, "sgst_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              controls={false}
                              className="w-full text-center px-1 text-xs border-amber-300! font-semibold"
                              precision={2}
                              placeholder="0.00"
                              onChange={(val) =>
                                handleTaxChange(field.name, "sgst_amount", val)
                              }
                            />
                          </Form.Item>
                        </div>

                        {/* 10. CGST */}
                        <div>
                          <Form.Item
                            name={[field.name, "cgst_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              controls={false}
                              className="w-full text-center px-1 text-xs border-amber-300! font-semibold"
                              precision={2}
                              placeholder="0.00"
                              onChange={(val) =>
                                handleTaxChange(field.name, "cgst_amount", val)
                              }
                            />
                          </Form.Item>
                        </div>

                        {/* 11. IGST */}
                        <div>
                          <Form.Item
                            name={[field.name, "igst_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              controls={false}
                              className="w-full text-center px-1 text-xs border-amber-300! font-semibold"
                              precision={2}
                              placeholder="0.00"
                              onChange={(val) =>
                                handleTaxChange(field.name, "igst_amount", val)
                              }
                            />
                          </Form.Item>
                        </div>

                        {/* 12. Total Amount */}
                        <div>
                          <Form.Item
                            name={[field.name, "total_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              disabled
                              className="w-full bg-amber-50! font-bold text-center text-amber-950 border-amber-300!"
                              precision={2}
                              style={{
                                width: "100%",
                                color: "#78350F",
                                WebkitTextFillColor: "#78350F",
                                fontWeight: 700,
                                fontSize: "13px",
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 13. Action */}
                        <div className="text-center flex justify-center items-center gap-1">
                          {invoiceCreationMode === "by_contract" ? (
                            <Tooltip title="Remove this item row">
                              <Button
                                type="text"
                                danger
                                size="small"
                                icon={<DeleteOutlined />}
                                onClick={() => handleRemoveItem(field.name)}
                                disabled={
                                  (form.getFieldValue("items") || []).length <= 1
                                }
                              />
                            </Tooltip>
                          ) : (
                            <>
                              {(() => {
                                const allItems =
                                  form.getFieldValue("items") || [];
                                const rowItem = allItems[field.name] || {};
                                const rowTotalAvail = Number(
                                  rowItem.available_qty !== undefined
                                    ? rowItem.available_qty
                                    : rowItem.original_qty !== undefined
                                    ? rowItem.original_qty
                                    : rowItem.qty || 0,
                                );
                                const totalAlloc = allItems
                                  .filter(
                                    (it) =>
                                      (it.product &&
                                        it.product === rowItem.product) ||
                                      (it.item_name &&
                                        it.item_name === rowItem.item_name),
                                  )
                                  .reduce(
                                    (sum, it) =>
                                      sum +
                                      Number(
                                        it.invoice_qty !== undefined
                                          ? it.invoice_qty
                                          : it.qty || 0,
                                      ),
                                    0,
                                  );
                                const remaining = Number(
                                  (rowTotalAvail - totalAlloc).toFixed(3),
                                );
                                if (rowTotalAvail > 0 && remaining > 0.001) {
                                  return (
                                    <Tooltip
                                      title={`Add another row for this item (Remaining: ${remaining} ${
                                        rowItem.unit || ""
                                      })`}
                                    >
                                      <Button
                                        type="text"
                                        size="small"
                                        icon={
                                          <PlusOutlined
                                            style={{
                                              color: "#d97706",
                                              fontWeight: "bold",
                                            }}
                                          />
                                        }
                                        onClick={() =>
                                          handleAddSplitItem(field.name)
                                        }
                                      />
                                    </Tooltip>
                                  );
                                }
                                return null;
                              })()}
                              <Tooltip title="Remove item from this invoice">
                                <Button
                                  type="text"
                                  danger
                                  size="small"
                                  icon={<DeleteOutlined />}
                                  onClick={() => handleRemoveItem(field.name)}
                                  disabled={
                                    form.getFieldValue("items")?.length <= 1
                                  }
                                />
                              </Tooltip>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {invoiceCreationMode === "by_contract" && (
                    <div className="mt-3 flex justify-start">
                      <Button
                        type="dashed"
                        icon={<PlusOutlined />}
                        onClick={handleAddByContractItemRow}
                        className="border-amber-400! text-amber-700! hover:text-amber-800! hover:border-amber-500! font-semibold text-xs"
                      >
                        + Add Another Item
                      </Button>
                    </div>
                  )}
                </>
              )}
            </Form.List>

              {/* Total Row */}
              <Divider style={{ margin: "10px 0 6px 0" }} />
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: ITEM_GRID_COLUMNS,
                  gap: "6px",
                  alignItems: "center",
                }}
              >
                {/* 1. Item Name / Total Label */}
                <div>
                  <span className="font-bold text-amber-800 text-xs">Total:</span>
                </div>

                {/* 2. Avail Qty spacer */}
                <div></div>

                {/* 3. Total Qty */}
                <div>
                  <Form.Item name="total_qty" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      precision={2}
                      className="w-full bg-gray-100! font-bold text-center text-gray-900 text-xs"
                      style={{
                        width: "100%",
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        fontWeight: 700,
                        fontSize: "13px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 4. Unit spacer */}
                <div></div>

                {/* 5. Total Net Wt - kept in Ton in the form (and sent in Ton), shown in Kg like the rows above */}
                <div>
                  <Form.Item
                    name="total_net_wt"
                    style={{ marginBottom: 0 }}
                    getValueProps={(tonValue) => ({ value: tonToKgText(tonValue || 0) })}
                  >
                    <InputNumber
                      disabled
                      stringMode
                      precision={3}
                      className="w-full bg-gray-100! font-bold text-center text-gray-900 text-xs"
                      placeholder="0"
                      style={{
                        width: "100%",
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        fontWeight: 700,
                        fontSize: "13px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 6. GST spacer */}
                <div></div>

                {/* 7. Rate spacer */}
                <div></div>

                {/* 8. Total Taxable Amount */}
                <div>
                  <Form.Item
                    name="total_taxable_amount"
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      disabled
                      className="w-full bg-gray-100! font-bold text-center text-gray-900 text-xs"
                      precision={2}
                      style={{
                        width: "100%",
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        fontWeight: 700,
                        fontSize: "13px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 9. Total SGST */}
                <div>
                  <Form.Item name="total_sgst" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      className="w-full bg-gray-100! font-bold text-center text-xs text-gray-900"
                      precision={2}
                      placeholder="0.00"
                      style={{
                        width: "100%",
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        fontWeight: 700,
                        fontSize: "13px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 10. Total CGST */}
                <div>
                  <Form.Item name="total_cgst" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      className="w-full bg-gray-100! font-bold text-center text-xs text-gray-900"
                      precision={2}
                      placeholder="0.00"
                      style={{
                        width: "100%",
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        fontWeight: 700,
                        fontSize: "13px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 11. Total IGST */}
                <div>
                  <Form.Item name="total_igst" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      className="w-full bg-gray-100! font-bold text-center text-xs text-gray-900"
                      precision={2}
                      placeholder="0.00"
                      style={{
                        width: "100%",
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        fontWeight: 700,
                        fontSize: "13px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 12. Total Amount */}
                <div>
                  <Form.Item name="total_amount" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      className="w-full bg-amber-100! font-bold text-amber-950 text-center border border-amber-400!"
                      precision={2}
                      style={{
                        width: "100%",
                        color: "#78350F",
                        WebkitTextFillColor: "#78350F",
                        fontWeight: 800,
                        fontSize: "14px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 13. Action spacer */}
                <div></div>
              </div>
            </div>
          </Card>

          {/* Bottom summaries */}
          <Card
            size="small"
            style={{ border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "10px 14px" } }}
          >
            <Row gutter={[12, 12]} align="middle">
              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">Total Gr. Wt (Kg)</span>
                  }
                  name="gross_weight"
                  // held and sent in Ton, shown and typed in Kg
                  getValueProps={(tonValue) => ({
                    value:
                      tonValue === undefined || tonValue === null ? tonValue : tonToKgText(tonValue),
                  })}
                  normalize={(kgValue) =>
                    kgValue === undefined || kgValue === null || kgValue === ""
                      ? kgValue
                      : roundTon(Number(kgValue) / 1000)
                  }
                >
                  <InputNumber
                    stringMode
                    disabled={invoiceCreationMode !== "by_contract"}
                    className={`w-full font-bold text-gray-900 text-xs ${
                      invoiceCreationMode === "by_contract"
                        ? "border-amber-300!"
                        : "bg-gray-50!"
                    }`}
                    precision={3}
                    style={{
                      color: "#111827",
                      WebkitTextFillColor: "#111827",
                      fontWeight: 700,
                      height: "32px",
                    }}
                  />
                </Form.Item>
              </Col>
              <Col span={invoiceCreationMode === "by_contract" ? 3 : 4}>
                <Form.Item
                  label={<span className="text-amber-700 font-semibold text-xs">Despatch From</span>}
                  name="dispatch_from"
                >
                  {invoiceCreationMode === "by_contract" ? (
                    <Select
                      ref={dispatchFromRef}
                      showSearch
                      allowClear
                      placeholder="Select Despatch From"
                      className="text-xs"
                      options={dispatchFromOptions.map((v) => ({ value: v, label: v }))}
                      open={dispatchFromOpen}
                      onOpenChange={setDispatchFromOpen}
                      onChange={handleDispatchFromChange}
                    />
                  ) : (
                    <Input placeholder="Despatch plant location" className="text-xs" style={{ height: "32px" }} />
                  )}
                </Form.Item>
              </Col>
              {invoiceCreationMode === "by_contract" && (
                <Col span={2}>
                  <Form.Item
                    label={<span className="text-amber-700 font-semibold text-xs">From Pincode</span>}
                    name="dispatch_from_pincode"
                  >
                    <Input
                      placeholder="Auto"
                      maxLength={6}
                      inputMode="numeric"
                      className="font-semibold text-xs border-amber-300!"
                      style={{ height: "32px" }}
                    />
                  </Form.Item>
                </Col>
              )}
              <Col span={invoiceCreationMode === "by_contract" ? 3 : 4}>
                <Form.Item
                  label={<span className="text-amber-700 font-semibold text-xs">Ship To</span>}
                  name="ship_to"
                >
                  {invoiceCreationMode === "by_contract" ? (
                    <Select
                      ref={shipToRef}
                      showSearch
                      allowClear
                      placeholder="Select Ship To"
                      className="text-xs"
                      options={dispatchToOptions.map((v) => ({ value: v, label: v }))}
                      open={shipToOpen}
                      onOpenChange={setShipToOpen}
                      onChange={handleDispatchToChange}
                    />
                  ) : (
                    <Input placeholder="Destination location" className="text-xs" style={{ height: "32px" }} />
                  )}
                </Form.Item>
              </Col>
              {invoiceCreationMode === "by_contract" && (
                <Col span={2}>
                  <Form.Item
                    label={<span className="text-amber-700 font-semibold text-xs">Ship To Pincode</span>}
                    name="ship_to_pincode"
                  >
                    <Input
                      placeholder="Auto"
                      maxLength={6}
                      inputMode="numeric"
                      className="font-semibold text-xs border-amber-300!"
                      style={{ height: "32px" }}
                    />
                  </Form.Item>
                </Col>
              )}
              {invoiceCreationMode === "by_contract" && (
                <Col span={2}>
                  <Form.Item
                    label={<span className="text-amber-700 font-semibold text-xs">Distance (KM)</span>}
                    name="distance_km"
                  >
                    <InputNumber
                      className="w-full font-semibold text-xs border-amber-300!"
                      min={0}
                      precision={2}
                      placeholder="Auto"
                      style={{ height: "32px" }}
                    />
                  </Form.Item>
                </Col>
              )}
              <Col span={invoiceCreationMode === "by_contract" ? 2 : 4}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      Upload Invoice Copy
                    </span>
                  }
                >
                  <div
                    style={
                      editingId && !fileList.length && !editingRecordDocUrl
                        ? {
                            border: "2px dashed #EF4444",
                            backgroundColor: "#FEF2F2",
                            borderRadius: "6px",
                            padding: "4px 6px",
                          }
                        : {}
                    }
                  >
                    {editingId && !fileList.length && !editingRecordDocUrl && (
                      <div className="flex items-center justify-between mb-1">
                        <Tag
                          color="error"
                          className="text-[10px] leading-tight px-1 py-0 m-0"
                        >
                          Pending Upload
                        </Tag>
                        <span className="text-red-500 font-semibold text-[10px]">
                          Required!
                        </span>
                      </div>
                    )}
                    <Upload
                      beforeUpload={(file) => {
                        if (!checkUploadSize(file, lrFileList[0])) return Upload.LIST_IGNORE;
                        setFileList([file]);
                        return false;
                      }}
                      onRemove={() => setFileList([])}
                      fileList={fileList}
                      maxCount={1}
                    >
                      <Button
                        size="middle"
                        icon={<UploadOutlined />}
                        className="w-full border-amber-300! text-xs"
                      >
                        {editingRecordDocUrl && !fileList.length
                          ? "Change File"
                          : "Choose File"}
                      </Button>
                    </Upload>
                    {editingRecordDocUrl && !fileList.length && (
                      <div className="mt-1 text-xs">
                        <a
                          href={editingRecordDocUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-600 font-semibold hover:underline"
                        >
                          View Current Document
                        </a>
                      </div>
                    )}
                  </div>
                </Form.Item>
              </Col>
              <Col span={invoiceCreationMode === "by_contract" ? 2 : 4}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      Upload LR Copy
                    </span>
                  }
                >
                  <Upload
                    accept=".pdf,.jpg,.jpeg,.png"
                    beforeUpload={(file) => {
                      if (!checkUploadSize(file, fileList[0])) return Upload.LIST_IGNORE;
                      setLrFileList([file]);
                      return false;
                    }}
                    onRemove={() => setLrFileList([])}
                    fileList={lrFileList}
                    maxCount={1}
                  >
                    <Button
                      size="middle"
                      icon={<UploadOutlined />}
                      className="w-full border-amber-300! text-xs"
                    >
                      {editingRecordLrUrl && !lrFileList.length
                        ? "Change File"
                        : "Choose File"}
                    </Button>
                  </Upload>
                  {editingRecordLrUrl && !lrFileList.length && (
                    <div className="mt-1 text-xs">
                      <a
                        href={editingRecordLrUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 font-semibold hover:underline"
                      >
                        View Current Document
                      </a>
                    </div>
                  )}
                </Form.Item>
              </Col>
              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700 font-semibold text-xs">Round Off</span>}
                  name="round_off_amount"
                >
                  <InputNumber
                    readOnly
                    controls={false}
                    className="w-full bg-gray-50! font-semibold text-xs border-amber-300!"
                    precision={2}
                    placeholder="0.00"
                    style={{ height: "32px" }}
                  />
                </Form.Item>
              </Col>
              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-900 font-extrabold text-xs tracking-wide">
                      Grand Total (₹)
                    </span>
                  }
                  name="grand_total"
                >
                  <InputNumber
                    disabled
                    className="w-full bg-amber-100! font-black text-amber-950 text-center border-2 border-amber-500!"
                    precision={2}
                    style={{
                      width: "100%",
                      color: "#78350F",
                      WebkitTextFillColor: "#78350F",
                      fontWeight: 800,
                      fontSize: "16px",
                      height: "36px",
                    }}
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* TDS: supplier cumulative purchases (Grand Total basis) vs TDS Master threshold */}
          <PurchaseTdsPanel form={form} invoiceId={editingId} />
        </Form>
      </Modal>

      {/* VIEW DETAILS MODAL */}
      <Modal
        title={
          <span className="text-amber-800 text-2xl font-bold">
            View Purchase Invoice Details
          </span>
        }
        open={viewModal}
        onCancel={() => setViewModal(false)}
        footer={[
          <Button
            key="edit"
            type="primary"
            icon={<EditOutlined />}
            className="bg-amber-500! hover:bg-amber-600! border-none!"
            onClick={() => {
              const rec = viewRecord;
              setViewModal(false);
              if (rec) handleEdit(rec);
            }}
          >
            Edit Invoice
          </Button>,
          <Button
            key="close"
            onClick={() => setViewModal(false)}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Close
          </Button>,
        ]}
        width={1000}
        destroyOnClose
      >
        {viewRecord && (
          <div>
            <Row gutter={[16, 12]}>
              <Col span={8}>
                <Text type="secondary">Supplier Name: </Text>
                <div className="font-bold text-amber-900 text-base">
                  {viewRecord.supplier_name}
                </div>
              </Col>
              <Col span={4}>
                <Text type="secondary">Supplier GST: </Text>
                <div className="font-semibold text-gray-800">
                  {viewRecord.supplier_gst || "-"}
                </div>
              </Col>
              <Col span={4}>
                <Text type="secondary">Place: </Text>
                <div className="font-semibold">{viewRecord.place || "-"}</div>
              </Col>
              <Col span={4}>
                <Text type="secondary">LR No: </Text>
                <div className="font-semibold">{viewRecord.lr_no || "-"}</div>
              </Col>
              <Col span={4}>
                <Text type="secondary">LR Date: </Text>
                <div className="font-semibold">
                  {fmtDate(viewRecord.lr_date)}
                </div>
              </Col>
              <Col span={4}>
                <Text type="secondary">Vehicle No: </Text>
                <div>
                  <Tag color="warning">{viewRecord.vehicle_no}</Tag>
                </div>
              </Col>

              <Col span={8}>
                <Text type="secondary">Transport Name: </Text>
                <div className="font-semibold">
                  {viewRecord.transport_name || "-"}
                </div>
              </Col>
              <Col span={4}>
                <Text type="secondary">Invoice No: </Text>
                <div className="font-bold text-gray-800">
                  {viewRecord.invoice_no || "-"}
                </div>
              </Col>
              <Col span={4}>
                <Text type="secondary">Invoice Date: </Text>
                <div className="font-semibold">
                  {fmtDate(viewRecord.invoice_date)}
                </div>
              </Col>
              <Col span={4}>
                <Text type="secondary">E-waybill No: </Text>
                <div className="font-semibold">
                  {viewRecord.ewaybill_no || <Tag color="error">Pending</Tag>}
                </div>
              </Col>
              <Col span={4}>
                <Text type="secondary">E-waybill Date: </Text>
                <div className="font-semibold">
                  {viewRecord.ewaybill_date ? (
                    fmtDate(viewRecord.ewaybill_date)
                  ) : (
                    <Tag color="error">Pending</Tag>
                  )}
                </div>
              </Col>
              <Col span={4}>
                <Text type="secondary">Receiving Date: </Text>
                <div className="font-semibold">
                  {fmtDate(viewRecord.invoice_receiving_date || viewRecord.stock_received_on)}
                </div>
              </Col>
            </Row>

            <Divider style={{ margin: "16px 0" }} />

            <h5 className="text-amber-800 font-bold mb-3">Invoice Items</h5>
            <Table
              dataSource={viewRecord.items || []}
              rowKey="id"
              pagination={false}
              size="small"
              className="border border-amber-100"
              columns={[
                { title: "Item Name", dataIndex: "item_name" },
                {
                  title: "Qty",
                  dataIndex: "qty",
                  render: (val, r) => `${r.invoice_qty || val} ${r.unit || ""}`,
                },
                { title: "Unit", dataIndex: "unit" },
                {
                  title: "Net Wt (Kg)",
                  dataIndex: "net_wt",
                  render: (val) => tonToKgText(val) || "-",
                },
                {
                  title: "GST %",
                  dataIndex: "gst_percent",
                  render: (val) => `${val}%`,
                },
                {
                  title: "Rate",
                  dataIndex: "rate",
                  render: (val) => `₹${Number(val || 0).toFixed(2)}`,
                },
                {
                  title: "Taxable Amount",
                  dataIndex: "taxable_amount",
                  render: (val) => `₹${Number(val || 0).toFixed(2)}`,
                },
                {
                  title: "SGST",
                  dataIndex: "sgst_amount",
                  render: (val) => (Number(val) > 0 ? `₹${Number(val).toFixed(2)}` : "-"),
                },
                {
                  title: "CGST",
                  dataIndex: "cgst_amount",
                  render: (val) => (Number(val) > 0 ? `₹${Number(val).toFixed(2)}` : "-"),
                },
                {
                  title: "IGST",
                  dataIndex: "igst_amount",
                  render: (val, r) =>
                    Number(val) > 0
                      ? `₹${Number(val).toFixed(2)}`
                      : Number(r.total_gst_amount) > 0
                        ? `₹${Number(r.total_gst_amount).toFixed(2)}`
                        : "-",
                },
                {
                  title: "Total Amount",
                  dataIndex: "total_amount",
                  render: (val) => `₹${Number(val || 0).toFixed(2)}`,
                },
              ]}
            />

            <Divider style={{ margin: "16px 0" }} />

            <Row gutter={16}>
              <Col span={5}>
                <Text type="secondary">Despatch From: </Text>
                <div className="font-medium">
                  {viewRecord.dispatch_from || "-"}
                  {viewRecord.dispatch_from_pincode
                    ? ` (${viewRecord.dispatch_from_pincode})`
                    : ""}
                </div>
              </Col>
              <Col span={5}>
                <Text type="secondary">Ship To: </Text>
                <div className="font-medium">
                  {viewRecord.ship_to || "-"}
                  {viewRecord.ship_to_pincode || viewRecord.dispatch_to_pincode
                    ? ` (${viewRecord.ship_to_pincode || viewRecord.dispatch_to_pincode})`
                    : ""}
                </div>
              </Col>
              <Col span={3}>
                <Text type="secondary">Total Qty: </Text>
                <div className="font-bold">{viewRecord.total_qty}</div>
              </Col>
              <Col span={4}>
                <Text type="secondary">Total Net Wt: </Text>
                <div className="font-bold">
                  {viewRecord.total_net_wt || viewRecord.total_net_weight || "-"} Ton
                </div>
              </Col>
              <Col span={3}>
                <Text type="secondary">Round Off: </Text>
                <div className="font-bold">
                  ₹{Number(viewRecord.round_off_amount || 0).toFixed(2)}
                </div>
              </Col>
              <Col span={4}>
                <Text type="secondary">Grand Total: </Text>
                <div className="font-bold text-lg text-amber-800">
                  ₹
                  {Number(viewRecord.grand_total || 0).toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </div>
              </Col>
            </Row>

            {viewRecord.tds_amount !== undefined &&
              viewRecord.tds_amount !== null && (
                <Row gutter={[16, 12]} style={{ marginTop: 12 }}>
                  <Col span={6}>
                    <Text type="secondary">TDS Applicable Amount: </Text>
                    <div className="font-bold">
                      ₹
                      {Number(viewRecord.tds_applicable_amount || 0).toLocaleString(
                        "en-IN",
                        { minimumFractionDigits: 2 },
                      )}
                    </div>
                  </Col>
                  <Col span={4}>
                    <Text type="secondary">TDS Rate: </Text>
                    <div className="font-bold">
                      {Number(viewRecord.tds_percentage || 0).toFixed(2)}%
                    </div>
                  </Col>
                  <Col span={6}>
                    <Text type="secondary">TDS Deducted: </Text>
                    <div className="font-bold text-red-600">
                      - ₹
                      {Number(viewRecord.tds_amount || 0).toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                      })}
                    </div>
                  </Col>
                  <Col span={6}>
                    <Text type="secondary">Net Payable: </Text>
                    <div className="font-bold text-lg text-amber-800">
                      {/* Grand Total - TDS: invoices saved before TDS existed have net_payable_amount = 0 */}
                      ₹
                      {(
                        Number(viewRecord.grand_total || 0) -
                        Number(viewRecord.tds_amount || 0)
                      ).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </div>
                  </Col>
                </Row>
              )}

            {viewRecord.invoice_copy_url && (
              <div style={{ marginTop: 16 }}>
                <Text type="secondary">Uploaded Invoice File: </Text>
                <div>
                  <a
                    href={viewRecord.invoice_copy_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 font-semibold hover:underline"
                  >
                    View Document
                  </a>
                </div>
              </div>
            )}

            {viewRecord.lr_copy_url && (
              <div style={{ marginTop: 16 }}>
                <Text type="secondary">Uploaded LR Copy: </Text>
                <div>
                  <a
                    href={viewRecord.lr_copy_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 font-semibold hover:underline"
                  >
                    View Document
                  </a>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* SUPPLIER MERGED INVOICES DRILL-DOWN MODAL */}
      <Modal
        title={
          <div className="flex items-center justify-between pr-8">
            <span className="text-amber-800 text-2xl font-bold">
              Supplier Invoices: {selectedMergedSupplier?.supplier_name}
            </span>
            <Tag color="orange" className="text-sm px-3 py-1 font-semibold">
              {selectedMergedSupplier?.underlyingRecords?.length || 0} Invoices
              Consolidated
            </Tag>
          </div>
        }
        open={supplierInvoicesModalOpen}
        onCancel={() => setSupplierInvoicesModalOpen(false)}
        footer={[
          <Button
            key="close"
            onClick={() => setSupplierInvoicesModalOpen(false)}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Close
          </Button>,
        ]}
        width="95vw"
        style={{ top: 20, maxWidth: 1650 }}
        styles={{ body: { padding: "16px 20px" } }}
        destroyOnClose
      >
        <div className="mb-4 text-sm text-gray-600 bg-amber-50/60 p-2.5 rounded border border-amber-200/70">
          Showing all underlying purchase invoice entries for{" "}
          <strong className="text-amber-900 text-base">
            {selectedMergedSupplier?.supplier_name}
          </strong>
        </div>
        <Table
          columns={withNoWrap(supplierDetailColumns)}
          dataSource={selectedMergedSupplier?.underlyingRecords || []}
          rowKey="id"
          pagination={{ pageSize: 10 }}
          size="small"
          className="supplier-invoices-table border border-amber-200 rounded-lg shadow-sm"
          scroll={{ x: "max-content" }}
        />
      </Modal>
    </div>
  );
}
