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
  Popconfirm,
  Dropdown,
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
  FilePdfOutlined,
  DownOutlined,
  TruckOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";

import { exportToExcel } from "../../../../../utils/exportToExcel";
import { balanceCgstSgst } from "../../../../../utils/gstSplit";
import {
  getNextSaleInvoiceNumber,
  getLrForVehicle,
  getCustomerBrokers,
  getSaleInvoiceCustomers,
  getSaleInvoicePlants,
  getSaleInvoiceBrokers,
  getSaleInvoiceIntransitVehicles,
  getPhysicalStockAvailability,
  getSaleInvoiceCustomerContractItems,
  createSaleInvoice,
  getSaleInvoices,
  updateSaleInvoice,
  deleteSaleInvoice,
  fetchSaleInvoicePDF,
} from "../../../../../api/sales";
import { getAllVehicles } from "../../../../../api/vehiclemaster";
import {
  getDispatchFromOptions,
  getDispatchToOptions,
  lookupDispatchRoute,
} from "../../../../../api/dispatchdistance";
import { getAllTransport } from "../../../../../api/transport";
import { getProducts } from "../../../../../api/product";
import {
  createFinancialYearDisabledDate,
  useSelectedFinancialYear,
} from "../../../../../utils/financialYearValidation";
import AppDatePicker from "../../../../../components/AppDatePicker";
import useSessionStore from "../../../../../store/sessionStore";
import { roundInvoiceTotal } from "../../../helpers/roundOff";

dayjs.extend(customParseFormat);

const { Option } = Select;
const { Text } = Typography;

const parseApiDate = (value) => {
  if (!value) return null;
  if (dayjs.isDayjs(value)) return value;
  const str = String(value).trim();
  if (!str) return null;

  const formats = [
    "DD-MM-YYYY",
    "YYYY-MM-DD",
    "DD-MM-YYYY HH:mm:ss",
    "YYYY-MM-DD HH:mm:ss",
    "DD/MM/YYYY",
    "YYYY/MM/DD",
    "DD/MM/YYYY HH:mm:ss",
    "YYYY-MM-DDTHH:mm:ss",
    "YYYY-MM-DDTHH:mm:ssZ",
    "YYYY-MM-DDTHH:mm:ss.SSSZ",
  ];
  for (const f of formats) {
    const d = dayjs(str, f, true);
    if (d.isValid()) return d;
  }

  const d = dayjs(str);
  return d.isValid() ? d : null;
};

// Invoice Date and E-waybill Date cannot be before the LR Date
const notBeforeLrDate = (label) => ({ getFieldValue }) => ({
  validator(_, value) {
    const d = parseApiDate(value);
    const lr = parseApiDate(getFieldValue("lr_date"));
    if (d && d.isValid() && lr && lr.isValid() && d.isBefore(lr, "day")) {
      return Promise.reject(
        new Error(`${label} cannot be before the LR Date (${lr.format("DD-MM-YYYY")})`),
      );
    }
    return Promise.resolve();
  },
});

// Despatch From follows the plant: the Distance Master place with the plant's name, else the place named inside the
// plant name ("Haldia Plant A" -> Haldia), else the plant's city. null when none of them is a place of the master.
const dispatchPlaceForPlant = (plant, places) => {
  const norm = (s) => String(s || "").trim().toLowerCase();
  const list = (places || []).filter((o) => norm(o));
  const name = norm(plant?.name || plant?.plant_name);
  if (!name) return null;
  const exact = list.find((o) => norm(o) === name);
  if (exact) return exact;
  const inside = list
    .filter((o) => name.includes(norm(o)))
    .sort((a, b) => b.length - a.length)[0];
  if (inside) return inside;
  const city = norm(plant?.city);
  return (city && list.find((o) => norm(o) === city)) || null;
};

const fmtDate = (value) => {
  if (!value) return "-";
  const d = parseApiDate(value);
  if (d && d.isValid()) {
    return d.format("DD-MM-YYYY");
  }
  const str = String(value).trim();
  if (/^\d{2}-\d{2}-\d{4}/.test(str)) {
    return str.substring(0, 10);
  }
  return str || "-";
};

const extractArray = (res) => {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data)) return res.data;
  if (Array.isArray(res?.results)) return res.results;
  if (Array.isArray(res?.data?.results)) return res.data.results;
  if (Array.isArray(res?.data?.data)) return res.data.data;
  return [];
};

const getCustomerBusinessName = (c) => {
  if (!c) return "";
  if (typeof c === "string") return c;
  return (
    c.business_name ||
    c.company_name ||
    c.trade_name ||
    c.customer_name ||
    c.name ||
    ""
  );
};

// "One Time Transport", however it is spelled in the Transport Master ("One-Time Transport", "ONE TIME"):
// its Vehicle No is typed by hand instead of picked from the Vehicle Master
const isOneTimeTransport = (name) => /one[\s_-]*time/i.test(String(name || ""));

// List view: a broker / transport is shown by its first name only ("Rajesh Kumar Mohanty" -> "Rajesh"), so the
// column stays narrow; the full name is in the hover title. A leading M/S, Mr., Dr. ... is not a name, it is skipped.
const NAME_PREFIX = /^(m\/s|mr|mrs|ms|miss|dr)\.?$/i;
const firstNameOf = (name) => {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  return words.find((w) => !NAME_PREFIX.test(w)) || words[0] || "";
};

const isIntraStateGst = (gstNo) => {
  if (!gstNo) return true;
  const cleanGst = String(gstNo).trim();
  return cleanGst.startsWith("21");
};

// 16 columns (Net Wt kg & Gr Wt kg hidden from visible grid to optimize horizontal space)
const ITEM_GRID_TEMPLATE =
  "3.2fr 1.1fr 1.0fr 1.0fr 0.8fr 0.8fr 1.0fr 0.8fr 0.8fr 1.0fr 1.25fr 0.95fr 0.95fr 0.95fr 1.35fr 60px";
// Direct invoice: no contract, so the Souda No and Contract Qty columns are left out (14 columns)
const ITEM_GRID_TEMPLATE_DIRECT =
  "3.6fr 1.0fr 0.8fr 0.8fr 1.0fr 0.8fr 0.8fr 1.0fr 1.25fr 0.95fr 0.95fr 0.95fr 1.35fr 60px";

// Digits only, at most `max` of them (E-waybill No is 12 digits, E-Invoice No is 15)
const digitsOnly = (max) => (value) => String(value ?? "").replace(/\D/g, "").slice(0, max);

// A new empty item row (Direct). Nothing is counted in the totals until an item is picked.
const blankItemRow = () => ({
  actual_qty: 0,
  free_qty: 0,
  discount_percent: 0,
  discount_amount: 0,
  taxable_amount: 0,
  sgst_amount: 0,
  cgst_amount: 0,
  igst_amount: 0,
  total_amount: 0,
  net_weight_kg: 0,
  gross_weight_kg: 0,
});

/* ---------------- STOCK CHECK (Physical Stock of the Stock Status report) ---------------- */
// Stock of one invoice item: the Physical Stock row of its product and unit, else of its product, else of its name
const stockForItem = (stockItems, it) => {
  const pid = it.product_id ? String(it.product_id) : "";
  const name = String(it.item_name || "").trim().toLowerCase();
  const unit = String(it.unit || "").trim().toUpperCase();
  const sameUnit = (r) => String(r.unit || "").trim().toUpperCase() === unit;
  const sameProduct = (r) => !!pid && String(r.product_id || "") === pid;
  const sameName = (r) => !!name && String(r.item_name || "").trim().toLowerCase() === name;
  const rows =
    [
      stockItems.filter((r) => sameProduct(r) && sameUnit(r)),
      stockItems.filter(sameProduct),
      stockItems.filter((r) => sameName(r) && sameUnit(r)),
      stockItems.filter(sameName),
    ].find((pool) => pool.length) || [];
  return rows.reduce((sum, r) => sum + Number(r.available_qty || 0), 0);
};

// Items whose qty on the invoice (all rows of the same item and unit together) is more than the Physical Stock.
// Each one has the rows it is on (`rows`), the qty asked for (`qty`) and what is in stock (`available`, never below 0).
const stockShortages = (stockItems, rows) => {
  const groups = new Map();
  (rows || []).forEach((it, idx) => {
    const qty = Number(it?.qty || 0);
    if (!it?.item_name || !(qty > 0)) return;
    const unit = String(it.unit || "").trim().toUpperCase();
    const key = `${it.product_id ? String(it.product_id) : String(it.item_name).trim().toLowerCase()}|${unit}`;
    const g = groups.get(key) || {
      item_name: it.item_name,
      product_id: it.product_id,
      unit: it.unit || "",
      qty: 0,
      rows: [],
    };
    g.qty += qty;
    g.rows.push(idx);
    groups.set(key, g);
  });
  const short = [];
  groups.forEach((g) => {
    const available = Math.max(0, stockForItem(stockItems, g));
    if (Number(g.qty.toFixed(3)) > Number(available.toFixed(3))) short.push({ ...g, available });
  });
  return short;
};
const fmtStockQty = (n) => String(Number(Number(n || 0).toFixed(3)));

// A sale contract's Contract Rate includes GST. Its "Rate" (shown next to it on the contract screen)
// is the rate without GST: Contract Rate / (1 + GST%), 2 decimals. The invoice Rate is that one,
// so Taxable Amt = Qty x Rate and the GST is added on top (Total = Qty x Contract Rate).
const contractTaxableRate = (ci) => {
  const contractRate = Number(ci?.rate || 0);
  const gst = Number(ci?.gst_percent ?? ci?.gst_percentage ?? 0);
  return gst > 0
    ? Number((contractRate / (1 + gst / 100)).toFixed(2))
    : Number(contractRate.toFixed(2));
};

// Rate list (Direct): what tells one contract's rate from another's. It is the value of every option, never the rate
// itself: two contracts can have the same rate (an expired one and its renewal, say), and antd finds the clicked option
// by its value, so with the rate as the value a click on one could pick the other.
const saleRateOptionId = (ci) =>
  String(ci.sale_contract_item_id || ci.id || `${ci.souda_no}_${ci.rate}`);

// Weight of one unit in Kg from the Item Master (the grams figure is more exact when both agree)
const productWeightKg = (product, kind) => {
  const kg = Number(product?.[`${kind}_weight`] || 0);
  const fromGram = Number(product?.[`${kind}_weight_gram`] || 0) / 1000;
  return fromGram > 0 && (!kg || Math.abs(fromGram - kg) < 0.001) ? fromGram : kg;
};
const BULK_UNITS = ["MT", "TON", "TONS"];
// Net / gross weight (Kg) of ONE unit of an Item Master product
const unitWeightsKg = (product, unit) => {
  const unitName = String(unit || "").trim().toUpperCase();
  const isBulk = BULK_UNITS.includes(unitName);
  const pick = (kind) => {
    const kg = productWeightKg(product, kind);
    // on a bulk unit a small figure such as 1 means "1 Ton", not 1 Kg
    return kg > 0 ? (isBulk && kg <= 5 ? kg * 1000 : kg) : 0;
  };
  const net = pick("net") || (isBulk ? 1000 : unitName === "KG" ? 1 : 0);
  const gross = pick("gross") || net;
  return { net, gross };
};

export default function SaleInvoice() {
  const [form] = Form.useForm();
  const selectedFY = useSelectedFinancialYear();
  const currentOrgId = useSessionStore((state) => state.currentOrgId);

  // Main list states
  const [invoices, setInvoices] = useState([]);
  // starts true: the list is fetched as soon as the page opens, so the table shows the loader from the first paint
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [searchText, setSearchText] = useState("");

  // Master Dropdown Data
  const [plants, setPlants] = useState([]);
  const [brokers, setBrokers] = useState([]);
  const [customers, setCustomers] = useState([]);

  // Cascaded Dynamic Data
  const [intransitVehicles, setIntransitVehicles] = useState([]);
  const [availableCustomers, setAvailableCustomers] = useState([]);
  const [availableBrokers, setAvailableBrokers] = useState([]);
  const [contractItems, setContractItems] = useState([]);

  // The brokers this customer was invoiced through before: { brokerId: position } (0 = the most repeated one).
  // The Broker list shows them first, in that order.
  const [brokerUsage, setBrokerUsage] = useState({});
  const brokerUsageSeqRef = useRef(0);
  const loadBrokerUsage = async (customerId) => {
    const seq = ++brokerUsageSeqRef.current;
    setBrokerUsage({});
    if (!customerId) return;
    try {
      const rows = await getCustomerBrokers(customerId);
      if (seq !== brokerUsageSeqRef.current) return; // another customer was picked meanwhile
      const usage = {};
      rows.forEach((r, i) => {
        usage[String(r.broker_id)] = i;
      });
      setBrokerUsage(usage);
    } catch (err) {
      console.error("Could not read the brokers of the customer:", err);
    }
  };
  // The Broker list of the form: the customer's own brokers (most repeated first), then the rest as they were
  const brokerOptions = useMemo(() => {
    const list = availableBrokers.length > 0 ? availableBrokers : brokers;
    const rankOf = (b) => brokerUsage[String(b.id || b.broker_id || b.pk)];
    if (!Object.keys(brokerUsage).length) return list;
    return list
      .map((b, i) => ({ b, i, r: rankOf(b) }))
      .sort((x, y) => (x.r ?? Infinity) - (y.r ?? Infinity) || x.i - y.i)
      .map((x) => x.b);
  }, [availableBrokers, brokers, brokerUsage]);

  // Selected Customer metadata
  const [selectedCustomerGst, setSelectedCustomerGst] = useState("");

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [viewRecord, setViewRecord] = useState(null);
  const [fileList, setFileList] = useState([]);
  const [editingDocUrl, setEditingDocUrl] = useState(null);

  // "with_flow": built from the in-transit vehicle and the customer's contracts (the standard flow).
  // "direct": vehicle picked from the Vehicle Master, customer / transport / items entered by hand.
  const [invoiceMode, setInvoiceMode] = useState("with_flow");
  const isDirect = invoiceMode === "direct";
  // Direct form: with One Time Transport selected the Vehicle No is typed by hand
  const watchedTransportName = Form.useWatch("transport_name", form);
  const isOneTimeTransportSelected =
    isDirect && isOneTimeTransport(watchedTransportName);
  const gridTemplate = isDirect ? ITEM_GRID_TEMPLATE_DIRECT : ITEM_GRID_TEMPLATE;
  // Masters used only by the Direct form
  const [vehicleMasterList, setVehicleMasterList] = useState([]);
  const [transportList, setTransportList] = useState([]);
  // Transport Name list: the transports used on most sale invoices come first, the rest keep the master's order
  const transportsByUse = useMemo(() => {
    const norm = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
    const nameOf = (t) => t.registered_name || t.name || t.transport_name || "";
    const used = new Map();
    invoices.forEach((inv) => {
      const key = norm(inv.transport_name);
      if (key) used.set(key, (used.get(key) || 0) + 1);
    });
    return transportList
      .map((t, i) => ({ t, i, n: used.get(norm(nameOf(t))) || 0 }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .map((x) => x.t);
  }, [transportList, invoices]);
  const [productList, setProductList] = useState([]);

  // Form field focus and navigation refs
  const invoiceDateRef = useRef(null);
  const plantSelectRef = useRef(null);
  const vehicleSelectRef = useRef(null);
  const customerSelectRef = useRef(null);
  const brokerSelectRef = useRef(null);
  // Direct form only: Transport Name (a list), LR No and LR Date (typed in)
  const transportSelectRef = useRef(null);
  const lrNoRef = useRef(null);
  // Direct form: the LR No filled in from the plant's supplier (so it is only replaced while untouched)
  const autoLrNoRef = useRef("");
  // Direct form: the LR No taken from the purchase that brought the vehicle (it is the user's to change)
  const lrFromPurchaseRef = useRef("");
  const lrLookupSeqRef = useRef(0);
  // Direct form (new invoice): the Physical Stock the item Qty is checked against. `loaded` is false until it is read.
  const stockRef = useRef({ loaded: false, items: [] });

  // Direct form keyboard flow: the next field takes the cursor and, if it is a list, opens it
  const [plantOpen, setPlantOpen] = useState(false);
  const [transportOpen, setTransportOpen] = useState(false);
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [brokerOpen, setBrokerOpen] = useState(false);
  // Direct form: the Item list of row 1 opens right after the Due Date
  const [itemOpenIdx, setItemOpenIdx] = useState(null);
  // Direct form: Despatch From / Ship To are lists from the Distance Master
  const [dispatchFromOptions, setDispatchFromOptions] = useState([]);
  const [dispatchToOptions, setDispatchToOptions] = useState([]);
  const [dispatchFromOpen, setDispatchFromOpen] = useState(false);
  const [shipToOpen, setShipToOpen] = useState(false);
  // Direct form: approved sale contract rates of the chosen customer, offered in each item row's Rate
  const [customerRates, setCustomerRates] = useState([]);
  const [openRateIdx, setOpenRateIdx] = useState(null);
  const customerRatesSeqRef = useRef(0);
  const loadCustomerRates = async (customerId) => {
    const seq = ++customerRatesSeqRef.current;
    setCustomerRates([]);
    if (!customerId) return;
    try {
      const res = await getSaleInvoiceCustomerContractItems(customerId, null, true);
      if (seq === customerRatesSeqRef.current) setCustomerRates(extractArray(res));
    } catch {
      if (seq === customerRatesSeqRef.current) setCustomerRates([]);
    }
  };
  // The contract rates that match the item of one row (oldest contract first)
  const ratesForRow = (rowIdx) => {
    const row = (form.getFieldValue("items") || [])[rowIdx] || {};
    return customerRates.filter((ci) =>
      row.product_id
        ? String(ci.product_id) === String(row.product_id)
        : row.item_name && (ci.item_name || ci.product_name) === row.item_name,
    );
  };
  const goTo = (ref, setOpen) =>
    setTimeout(() => {
      ref.current?.focus();
      setOpen?.(true);
    }, 60);
  const goPlant = () => goTo(plantSelectRef, setPlantOpen);
  const goTransport = () => goTo(transportSelectRef, setTransportOpen);
  // One Time Transport: the Vehicle No is a typed box (no list to open)
  const goVehicle = (oneTime) =>
    goTo(vehicleSelectRef, oneTime ? undefined : setVehicleOpen);
  const goCustomer = () => goTo(customerSelectRef, setCustomerOpen);
  const goBroker = () => goTo(brokerSelectRef, setBrokerOpen);
  const goLrNo = () => goTo(lrNoRef);
  // E-Invoice Date -> the items: Direct opens the Item list of row 1, With Flow lands on its Qty
  const goFirstItem = () => {
    if (isDirect) goItem();
    else focusItemField(0, "qty");
  };
  const goItem = () =>
    setTimeout(() => {
      itemSelectRefs.current[0]?.focus();
      setItemOpenIdx(0);
    }, 60);
  const goDispatchFrom = () => goTo(dispatchFromRef, setDispatchFromOpen);
  const goShipTo = () => goTo(shipToRef, setShipToOpen);
  // The waiting blank item row (Direct): the last row, after the first one, with no item picked
  const isWaitingBlankRow = (rowIdx) => {
    if (!isDirect || rowIdx < 1) return false;
    const rows = form.getFieldValue("items") || [];
    return rowIdx === rows.length - 1 && !rows[rowIdx]?.item_name;
  };
  // Items done: on to the Despatch / Ship To section - its Ship To list, or the Despatch From when that is still empty
  const goDispatchSection = () => {
    setItemOpenIdx(null);
    setOpenRateIdx(null);
    if (String(form.getFieldValue("dispatch_from") || "").trim()) goShipTo();
    else goDispatchFrom();
  };
  const goDistance = () => goTo(distanceKmRef);
  const closeAllLists = () => {
    setItemOpenIdx(null);
    setDispatchFromOpen(false);
    setShipToOpen(false);
    setOpenRateIdx(null);
    setCustomerRates([]);
    setPlantOpen(false);
    setTransportOpen(false);
    setVehicleOpen(false);
    setCustomerOpen(false);
    setBrokerOpen(false);
  };

  // Payment Due Date = Invoice Date + the customer's Days Limit (Customer Master).
  // A customer without a Days Limit leaves the date as it is.
  const applyCustomerDueDate = (customerId, invoiceDate, customerObj) => {
    const id = customerId ?? form.getFieldValue("customer_id");
    const c =
      customerObj ||
      [...availableCustomers, ...customers].find(
        (x) => String(x.id || x.customer_id || x.pk) === String(id),
      );
    const days = c?.days_limit;
    if (days === null || days === undefined || days === "" || !Number.isFinite(Number(days))) return;
    const d = parseApiDate(invoiceDate ?? form.getFieldValue("invoice_date"));
    if (d && d.isValid()) {
      form.setFieldsValue({ payment_due_date: d.add(Number(days), "day") });
    }
  };

  // LR Date / E-waybill Date / E-Invoice Date start on the Invoice Date and follow it, unless the user has typed a
  // date of his own in them. (With Flow takes the LR Date from the vehicle, so it is left out there.)
  const lastInvoiceDateRef = useRef(null);
  const syncDocDates = (newDate, direct = isDirect, force = false) => {
    const d = parseApiDate(newDate);
    if (!d || !d.isValid()) return;
    const prev = lastInvoiceDateRef.current;
    const update = {};
    for (const f of direct ? ["lr_date", "ewaybill_date", "einvoice_date"] : ["ewaybill_date", "einvoice_date"]) {
      const cur = parseApiDate(form.getFieldValue(f));
      const followsInvoiceDate = !cur || !cur.isValid() || (prev && prev.isValid() && cur.isSame(prev, "day"));
      if (force || followsInvoiceDate) update[f] = d;
    }
    lastInvoiceDateRef.current = d;
    form.setFieldsValue(update);
    // the dates moved: check them against the LR Date again
    form.validateFields(["invoice_date", "ewaybill_date"]).catch(() => {});
  };

  // Despatch From = the plant picked (when it is a place of the Distance Master)
  const applyPlantDispatchFrom = async (plant) => {
    let places = dispatchFromOptions;
    if (!places.length) {
      try {
        places = await getDispatchFromOptions();
        setDispatchFromOptions(places);
      } catch {
        return;
      }
    }
    const place = dispatchPlaceForPlant(plant, places);
    if (!place || place === form.getFieldValue("dispatch_from")) return;
    form.setFieldsValue({ dispatch_from: place });
    // another start place: its Ship To list, and the old Ship To / distance no longer apply
    if (isDirect) handleDispatchFromChange(place);
  };

  // Direct form: Despatch From / Ship To come from the Distance Master, and the distance of the pair too
  const loadDispatchOptions = async (dispatchFrom) => {
    try {
      const [fromList, toList] = await Promise.all([
        getDispatchFromOptions(),
        dispatchFrom ? getDispatchToOptions(dispatchFrom) : Promise.resolve([]),
      ]);
      setDispatchFromOptions(fromList);
      setDispatchToOptions(toList);
    } catch (err) {
      console.warn("Could not load dispatch options:", err);
    }
  };

  const handleDispatchFromChange = async (dispatchFrom) => {
    // A different start place means the old destination / distance no longer apply
    form.setFieldsValue({ ship_to: undefined, distance_km: undefined });
    setDispatchToOptions([]);
    if (!dispatchFrom) return;
    try {
      const list = await getDispatchToOptions(dispatchFrom);
      if (form.getFieldValue("dispatch_from") === dispatchFrom) setDispatchToOptions(list);
    } catch (err) {
      console.warn("Could not load dispatch-to options:", err);
    }
  };

  const handleShipToChange = async (shipTo) => {
    form.setFieldsValue({ distance_km: undefined });
    const dispatchFrom = form.getFieldValue("dispatch_from");
    if (!dispatchFrom || !shipTo) return;
    try {
      const route = await lookupDispatchRoute(dispatchFrom, shipTo);
      // The places may have been changed while the lookup was running
      if (
        form.getFieldValue("dispatch_from") !== dispatchFrom ||
        form.getFieldValue("ship_to") !== shipTo
      ) {
        return;
      }
      if (!route || route.distance_km === null) {
        message.warning(
          `No distance found for ${dispatchFrom} to ${shipTo}. Add it in Master Data > Group Master > Distance Master.`,
        );
        return;
      }
      form.setFieldsValue({ distance_km: route.distance_km });
    } catch (err) {
      console.warn("Could not look up distance:", err);
    }
  };
  const lrDateRef = useRef(null);

  const ewaybillNoRef = useRef(null);
  const ewaybillDateRef = useRef(null);
  const einvoiceNoRef = useRef(null);
  const einvoiceDateRef = useRef(null);
  const paymentDueDateRef = useRef(null);

  // Items table row refs
  const itemSelectRefs = useRef([]);
  const itemQtyRefs = useRef([]);
  const itemFreeQtyRefs = useRef([]);
  const itemRateRefs = useRef([]);
  const itemDiscPercentRefs = useRef([]);

  // Bottom card refs
  const dispatchFromRef = useRef(null);
  const shipToRef = useRef(null);
  const distanceKmRef = useRef(null);
  const roundOffRef = useRef(null);

  const focusItemField = (index, fieldType) => {
    setTimeout(() => {
      let targetEl = null;
      if (fieldType === "item_name") {
        targetEl = itemSelectRefs.current[index];
      } else if (fieldType === "qty") {
        targetEl = itemQtyRefs.current[index];
      } else if (fieldType === "free_qty") {
        targetEl = itemFreeQtyRefs.current[index];
      } else if (fieldType === "rate") {
        targetEl = itemRateRefs.current[index];
      } else if (fieldType === "discount_percent") {
        targetEl = itemDiscPercentRefs.current[index];
      }

      if (targetEl) {
        if (targetEl.focus) {
          targetEl.focus();
        }
        const input = targetEl.nativeElement
          ? targetEl.nativeElement.querySelector("input")
          : targetEl.querySelector
          ? targetEl.querySelector("input")
          : null;
        if (input) {
          input.focus();
          input.select?.();
        }
      }
    }, 40);
  };

  /* ---------------- FETCH INITIAL DATA ---------------- */
  useEffect(() => {
    fetchInvoices();
    loadMasterDropdowns();
  }, [selectedFY, currentOrgId]);

  const loadPlants = async () => {
    try {
      const res = await getSaleInvoicePlants();
      const list = extractArray(res);
      const validList = Array.isArray(list) ? list.filter(Boolean) : [];

      // Haldia plants first, then Bhadrak, then the rest (the API order is kept inside each group)
      const plantRank = (p) => {
        const text = `${p.name || p.plant_name || ""} ${p.city || ""}`.toLowerCase();
        if (text.includes("haldia")) return 0;
        if (text.includes("bhadrak")) return 1;
        return 2;
      };
      const ordered = validList
        .map((p, i) => ({ p, i, r: plantRank(p) }))
        .sort((a, b) => a.r - b.r || a.i - b.i)
        .map((x) => x.p);

      // Only the plants / depos the API gives: no fixed "Direct" entry is added
      setPlants(ordered);
      return ordered;
    } catch (err) {
      console.error("Error loading plants:", err);
      setPlants([]);
      return [];
    }
  };

  const loadMasterDropdowns = async () => {
    try {
      const [plantList, brokerRes, custRes] = await Promise.allSettled([
        loadPlants(),
        getSaleInvoiceBrokers(),
        getSaleInvoiceCustomers(),
      ]);

      if (brokerRes.status === "fulfilled" && brokerRes.value) {
        const brokerList = extractArray(brokerRes.value);
        setBrokers(brokerList);
      }

      if (custRes.status === "fulfilled" && custRes.value) {
        const custList = extractArray(custRes.value);
        setCustomers(custList);
      }
    } catch (err) {
      console.error("Error loading master dropdowns:", err);
    }
  };

  // Vehicle Master, Transport Master and Item Master for the Direct form (a failed list stays empty)
  const loadDirectMasters = async () => {
    const asList = (res) => (Array.isArray(res) ? res : extractArray(res));
    const [vehRes, trRes, prodRes] = await Promise.allSettled([
      getAllVehicles(),
      getAllTransport(),
      getProducts(),
    ]);
    if (vehRes.status === "fulfilled") {
      setVehicleMasterList(
        asList(vehRes.value).filter((v) => v && v.is_active !== false),
      );
    }
    if (trRes.status === "fulfilled") setTransportList(asList(trRes.value));
    if (prodRes.status === "fulfilled") setProductList(asList(prodRes.value));
  };

  // Direct form: reads the Physical Stock (all locations) that the item Qty is checked against.
  // It throws when the stock cannot be read.
  const loadPhysicalStock = async () => {
    const res = await getPhysicalStockAvailability();
    stockRef.current = { loaded: true, items: Array.isArray(res?.items) ? res.items : [] };
  };
  // Direct form, new invoice: why the Qty of this row is more than the stock ("" when it is fine or the stock is not read)
  const rowStockError = (getFieldValue, rowIdx) => {
    if (!isDirect || editingId || !stockRef.current.loaded) return "";
    const short = stockShortages(stockRef.current.items, getFieldValue("items")).find((s) =>
      s.rows.includes(rowIdx),
    );
    if (!short) return "";
    return short.available > 0 ? `Stock: ${fmtStockQty(short.available)}` : "No stock";
  };
  // Direct, new invoice: the stock error shows (or goes) under the Qty of the rows as soon as an item or a Qty changes.
  // (Changing a row sets the whole items list again, which drops a result of the Qty rule that is still on its way,
  // so the Qty fields are checked here once the row has been worked out.)
  const checkStockQty = () => {
    if (!isDirect || editingId || !stockRef.current.loaded) return;
    const names = (form.getFieldValue("items") || []).map((_, i) => ["items", i, "qty"]);
    form.validateFields(names).catch(() => {});
  };

  const fetchInvoices = async () => {
    setLoading(true);
    try {
      const res = await getSaleInvoices();
      const list = extractArray(res);
      setInvoices(list);
    } catch (err) {
      console.error("Error fetching sale invoices:", err);
      message.error("Failed to load sale invoices");
    } finally {
      setLoading(false);
    }
  };

  /* ---------------- DIRECT: LR No SERIES FROM THE PLANT'S SUPPLIER ---------------- */
  // A supplier plant gives only the LR No series: the supplier's "LS Serial" (Supplier Master), e.g. "LR/BHD/".
  // The number after the series is typed by the user. An LR No the user has typed is never overwritten.
  const applyPlantLrNo = (plant) => {
    const cur = String(form.getFieldValue("lr_no") || "").trim();
    if (cur && cur !== autoLrNoRef.current) return;
    const prefix = String(plant?.lr_prefix || "").trim();
    autoLrNoRef.current = prefix;
    // Direct / Depo / supplier without an LS Serial: nothing to show (an earlier plant's series goes away)
    form.setFieldsValue({ lr_no: prefix || undefined });
  };

  // Direct form: once the Transport and the Vehicle are known, the LR No of the purchase that brought the vehicle
  // (stock RECEIVED at In-Transit) is put in the LR No box. An LR No the user typed is never replaced.
  const fillLrNoFromPurchase = async (vehicleNo, transportName) => {
    if (!isDirect || editingId) return;
    const vehicle = String(vehicleNo || "").trim();
    const seq = ++lrLookupSeqRef.current;
    let found = null;
    if (vehicle) {
      try {
        const res = await getLrForVehicle(vehicle, transportName);
        if (res?.found && res.lr_no) found = res;
      } catch (err) {
        console.error("Could not look up the LR No of the vehicle:", err);
      }
    }
    if (seq !== lrLookupSeqRef.current) return; // another vehicle / transport was picked meanwhile
    const cur = String(form.getFieldValue("lr_no") || "").trim();
    if (found) {
      const untouched = !cur || cur === autoLrNoRef.current || cur === lrFromPurchaseRef.current;
      if (!untouched || cur === found.lr_no) return;
      lrFromPurchaseRef.current = found.lr_no;
      form.setFieldsValue({ lr_no: found.lr_no });
      message.info(
        `LR No ${found.lr_no} taken from the purchase received at In-Transit${
          found.invoice_no ? ` (Invoice ${found.invoice_no})` : ""
        }. You can change it.`,
      );
    } else if (lrFromPurchaseRef.current && cur === lrFromPurchaseRef.current) {
      // this vehicle has no purchase LR: back to the plant's series
      lrFromPurchaseRef.current = "";
      const plant = plants.find(
        (p) => String(p.id || p.plant_id || p.pk) === String(form.getFieldValue("plant_id")),
      );
      const prefix = String(plant?.lr_prefix || "").trim();
      autoLrNoRef.current = prefix;
      form.setFieldsValue({ lr_no: prefix || undefined });
    }
  };

  /* ---------------- PLANT CHANGE HANDLER ---------------- */
  const handlePlantChange = async (plantVal) => {
    const p = plants.find(
      (item) =>
        String(item.id || item.plant_id || item.pk) === String(plantVal)
    );

    const plantName = p?.name || p?.plant_name || "Depo";
    const plantId = p?.id || plantVal;

    // Direct invoice form: the plant only decides the LR No series, so nothing else is cleared
    if (isDirect) {
      form.setFieldsValue({ plant_id: plantId, plant_name: plantName });
      applyPlantLrNo(p);
      applyPlantDispatchFrom(p);
      goTransport();
      return;
    }

    form.setFieldsValue({
      plant_id: plantId,
      plant_name: plantName,
      vehicle_no: undefined,
      customer_id: undefined,
      customer_name: undefined,
      customer_gst: undefined,
      place: undefined,
      ship_to: undefined,
      broker_id: undefined,
      broker_name: undefined,
      transport_name: undefined,
      lr_no: undefined,
      lr_date: null,
      ewaybill_no: undefined,
      ewaybill_date: parseApiDate(form.getFieldValue("invoice_date")),
      einvoice_no: undefined,
      einvoice_date: parseApiDate(form.getFieldValue("invoice_date")),
      payment_due_date: null,
      items: [
        {
          qty: 1,
          free_qty: 0,
          discount_percent: 0,
          discount_amount: 0,
          taxable_amount: 0,
          sgst_amount: 0,
          cgst_amount: 0,
          igst_amount: 0,
          total_amount: 0,
          net_weight_kg: 0,
          gross_weight_kg: 0,
        },
      ],
      round_off_amount: 0,
      grand_total: 0,
    });
    applyPlantDispatchFrom(p);

    setSelectedCustomerGst("");
    setAvailableCustomers([]);
    setAvailableBrokers([]);
    setContractItems([]);

    try {
      const vehRes = await getSaleInvoiceIntransitVehicles({
        plant_name: plantName,
      });
      const vList = extractArray(vehRes);
      setIntransitVehicles(vList);
    } catch (err) {
      console.error("Error loading intransit vehicles for plant:", err);
      setIntransitVehicles([]);
    }

    setTimeout(() => vehicleSelectRef.current?.focus(), 60);
  };

  /* ---------------- VEHICLE CHANGE HANDLER ---------------- */
  const handleVehicleChange = async (vehicleNo) => {
    if (!vehicleNo) {
      form.setFieldsValue({
        vehicle_no: undefined,
        transport_name: undefined,
        lr_no: undefined,
        lr_date: null,
        payment_due_date: null,
        dispatch_from: "Haldia",
        customer_id: undefined,
        customer_name: undefined,
        customer_gst: undefined,
        place: undefined,
        ship_to: undefined,
        broker_id: undefined,
        broker_name: undefined,
      });
      setAvailableCustomers([]);
      setAvailableBrokers([]);
      setContractItems([]);
      return;
    }

    const veh = intransitVehicles.find(
      (v) => String(v.vehicle_no || v.vehicle_number) === String(vehicleNo)
    );

    const vehicleUpdate = {
      vehicle_no: vehicleNo,
      transport_name: veh?.transport_name || veh?.transporter_name || "",
      lr_no: veh?.lr_no || "",
      lr_date: parseApiDate(veh?.lr_date),
      payment_due_date: parseApiDate(veh?.payment_due_date),
      dispatch_from:
        veh?.dispatch_from ||
        veh?.source_location ||
        form.getFieldValue("dispatch_from") ||
        "Haldia",
      customer_id: undefined,
      customer_name: undefined,
      customer_gst: undefined,
      place: undefined,
      ship_to: undefined,
      broker_id: undefined,
      broker_name: undefined,
    };

    if (veh?.ewaybill_no) vehicleUpdate.ewaybill_no = veh.ewaybill_no;
    if (veh?.ewaybill_date)
      vehicleUpdate.ewaybill_date = parseApiDate(veh.ewaybill_date);

    form.setFieldsValue(vehicleUpdate);
    setSelectedCustomerGst("");
    setContractItems([]);
    setAvailableBrokers([]);

    // Extract or fetch customers for this vehicle
    let custList = [];
    if (Array.isArray(veh?.customers) && veh.customers.length > 0) {
      custList = veh.customers;
    } else {
      try {
        const custRes = await getSaleInvoiceCustomers(vehicleNo);
        custList = extractArray(custRes);
      } catch (err) {
        console.error("Error fetching customers for vehicle:", err);
        custList = [];
      }
    }

    setAvailableCustomers(custList);

    // If exactly 1 customer linked to vehicle, auto-select!
    if (custList.length === 1) {
      const singleCust = custList[0];
      const custId = singleCust.id || singleCust.customer_id || singleCust.pk;
      await handleCustomerChange(custId, vehicleNo, singleCust, custList);
      setTimeout(() => ewaybillNoRef.current?.focus(), 80);
    } else {
      setTimeout(() => customerSelectRef.current?.focus(), 60);
    }
  };

  /* ---------------- DIRECT: VEHICLE (Vehicle Master) ---------------- */
  const handleDirectVehicleChange = (vehicleNo) => {
    form.setFieldsValue({ vehicle_no: vehicleNo || undefined });
    fillLrNoFromPurchase(vehicleNo, form.getFieldValue("transport_name"));
    if (vehicleNo) goCustomer();
  };

  /* ---------------- DIRECT: ITEM (Item Master) ---------------- */
  const handleDirectItemSelect = (rowIndex, productName) => {
    const prod = productList.find(
      (p) => (p.name || p.product_name) === productName,
    );
    const items = form.getFieldValue("items") || [];
    if (!items[rowIndex]) return;

    const unit = prod?.base_unit || prod?.unit || "BAG";
    const weights = unitWeightsKg(prod, unit);
    const gst = Number(prod?.gst_percentage ?? prod?.gst_percent ?? 5);

    const updated = [...items];
    updated[rowIndex] = {
      ...items[rowIndex],
      qty: items[rowIndex].qty ?? 1,
      sale_contract_id: undefined,
      sale_contract_uuid: undefined,
      sale_contract_item_id: undefined,
      rate_contract_item: undefined,
      souda_no: undefined,
      actual_qty: undefined,
      product_id: prod?.id,
      item_name: productName,
      product_name: productName,
      unit,
      gst_percent: gst,
      net_weight_kg: Number(weights.net.toFixed(3)),
      gross_weight_kg: Number(weights.gross.toFixed(3)),
    };
    // The customer's sale contracts of this item are offered in the Rate list; the picked contract gives the Rate
    form.setFieldsValue({ items: updated });
    handleItemFieldChange(rowIndex);
    checkStockQty();
  };

  // Direct: once the last row has its item and rate, the next (blank) item row opens by itself.
  // If the user never picks an item for it, it is left out when the invoice is saved.
  const addBlankItemRow = (rowIdx) => {
    if (!isDirect) return false;
    const items = form.getFieldValue("items") || [];
    if (rowIdx !== items.length - 1 || !items[rowIdx]?.item_name) return false;
    form.setFieldsValue({ items: [...items, blankItemRow()] });
    return true;
  };
  // A row after the first one with no item is that waiting blank row: it needs nothing and is not saved
  const rowNeeded = (getFieldValue, rowIdx) =>
    !(isDirect && rowIdx > 0 && !getFieldValue(["items", rowIdx, "item_name"]));

  // An expired contract clicked in a Rate list: nothing is taken from it, the user is told what to do and the list
  // stays open for another pick
  const expiredPickAtRef = useRef(0);
  const warnExpiredContract = (ci) => {
    expiredPickAtRef.current = Date.now();
    message.warning({
      key: "expired_contract_rate",
      duration: 5,
      content: `Contract ${ci?.souda_no || ""} expired${ci?.valid_till ? ` on ${ci.valid_till}` : ""}. Please extend the date of this contract - its rate cannot be used.`,
    });
  };

  // A contract rate picked from a row's Rate list
  const pickContractRate = (rowIdx, ci) => {
    const items = [...(form.getFieldValue("items") || [])];
    if (!items[rowIdx] || !ci) return;
    if (ci.is_expired) {
      warnExpiredContract(ci);
      return;
    }
    // rate_contract_item only tells the Rate list which contract is the picked one (it is not sent to the server)
    items[rowIdx] = {
      ...items[rowIdx],
      rate: contractTaxableRate(ci),
      rate_contract_item: saleRateOptionId(ci),
    };
    form.setFieldsValue({ items });
    handleItemFieldChange(rowIdx);
    const opened = addBlankItemRow(rowIdx);
    setOpenRateIdx(null);
    if (opened) {
      // Rate chosen: the new item row opens and its Item list shows at once
      focusItemField(rowIdx + 1, "item_name");
      setItemOpenIdx(rowIdx + 1);
    } else {
      focusItemField(rowIdx, "discount_percent");
    }
  };

  /* ---------------- CUSTOMER CHANGE HANDLER ---------------- */
  const handleCustomerChange = async (
    customerId,
    vehicleNoArg = null,
    customCust = null,
    custListArg = null
  ) => {
    const custList =
      custListArg || (availableCustomers.length ? availableCustomers : customers);
    const cust =
      customCust ||
      custList.find(
        (c) => String(c.id || c.customer_id || c.pk) === String(customerId)
      ) ||
      customers.find(
        (c) => String(c.id || c.customer_id || c.pk) === String(customerId)
      );

    const custName = getCustomerBusinessName(cust);
    const custGst = cust?.gst_number || cust?.gst || cust?.customer_gst || "";
    const place =
      cust?.place ||
      cust?.city ||
      cust?.billing_city ||
      cust?.address_city ||
      "";

    setSelectedCustomerGst(custGst);
    // the brokers this customer used before go to the top of the Broker list
    loadBrokerUsage(customerId);

    form.setFieldsValue({
      customer_id: customerId,
      customer_name: custName,
      customer_gst: custGst,
      place: place,
      // Direct: Ship To is picked from the Distance Master, so the customer's place does not fill it
      ...(isDirect ? {} : { ship_to: place }),
    });
    applyCustomerDueDate(customerId, undefined, cust);

    // Direct: there are no contract items to load. Every broker stays selectable, and since the
    // customer's state decides SGST+CGST or IGST, the rows already entered are worked out again.
    if (isDirect) {
      loadCustomerRates(customerId);
      setAvailableBrokers([]);
      if (cust?.broker_id || cust?.broker_name) {
        form.setFieldsValue({
          broker_id: cust.broker_id,
          broker_name: cust.broker_name,
        });
      }
      (form.getFieldValue("items") || []).forEach((_, i) =>
        handleItemFieldChange(i),
      );
      return;
    }

    const selectedVehicleNo = vehicleNoArg || form.getFieldValue("vehicle_no");

    // Load contract items and extract brokers for this customer + vehicle
    try {
      const itemRes = await getSaleInvoiceCustomerContractItems(
        customerId,
        selectedVehicleNo
      );
      const iList = extractArray(itemRes);
      setContractItems(iList);

      // Extract unique brokers from contract items
      const brokerMap = new Map();
      iList.forEach((it) => {
        const bId = it.broker_id || it.broker_uuid;
        const bName = it.broker_name || it.broker_code;
        if (bId && bName) {
          brokerMap.set(String(bId), { id: bId, name: bName });
        }
      });

      const uniqueBrokers = Array.from(brokerMap.values());
      if (uniqueBrokers.length > 0) {
        setAvailableBrokers(uniqueBrokers);
        if (uniqueBrokers.length === 1) {
          form.setFieldsValue({
            broker_id: uniqueBrokers[0].id,
            broker_name: uniqueBrokers[0].name,
          });
        }
      } else {
        setAvailableBrokers(brokers);
        if (cust?.broker_id || cust?.broker_name) {
          form.setFieldsValue({
            broker_id: cust.broker_id,
            broker_name: cust.broker_name,
          });
        }
      }

      if (iList && iList.length > 0) {
        const isIntra = isIntraStateGst(custGst);
        const mappedItems = iList.map((ci) => {
          const actualQty = Number(
            ci.qty || ci.actual_qty || ci.contract_qty || 0
          );
          const freeQty = Number(ci.free_qty || 0);
          const rate = Number(ci.rate || 0);
          const gstPercent = Number(ci.gst_percent || ci.gst || 0);
          const discPercent = Number(ci.discount_percent || 0);
          const netWeightKg = Number(
            ci.net_weight_kg || ci.net_weight || ci.unit_net_wt || 0
          );
          const grossWeightKg = Number(
            ci.gross_weight_kg ||
              ci.gross_weight ||
              ci.unit_gross_wt ||
              netWeightKg
          );

          const invoiceQty = actualQty;
          const discAmt = Number(
            ((invoiceQty * rate * discPercent) / 100).toFixed(2)
          );
          const taxableAmt = Number((invoiceQty * rate - discAmt).toFixed(2));

          let sgst = 0;
          let cgst = 0;
          let igst = 0;

          if (isIntra) {
            sgst = Number(((taxableAmt * gstPercent) / 200).toFixed(2));
            cgst = Number(((taxableAmt * gstPercent) / 200).toFixed(2));
          } else {
            igst = Number(((taxableAmt * gstPercent) / 100).toFixed(2));
          }

          const totalAmt = Number((taxableAmt + sgst + cgst + igst).toFixed(2));

          return {
            sale_contract_id: ci.sale_contract_id || ci.contract_id,
            sale_contract_uuid: ci.sale_contract_uuid,
            sale_contract_item_id: ci.sale_contract_item_id || ci.id,
            product_id: ci.product_id || ci.product,
            item_name: ci.item_name || ci.product_name,
            product_name: ci.product_name || ci.item_name,
            souda_no: ci.souda_no || ci.contract_number || "-",
            unit: ci.unit || "PACKATE",
            actual_qty: actualQty,
            qty: invoiceQty,
            free_qty: freeQty,
            rate: rate,
            gst_percent: gstPercent,
            discount_percent: discPercent,
            discount_amount: discAmt,
            taxable_amount: taxableAmt,
            sgst_amount: sgst,
            cgst_amount: cgst,
            igst_amount: igst,
            total_amount: totalAmt,
            net_weight_kg: netWeightKg,
            gross_weight_kg: grossWeightKg,
            broker_id: ci.broker_id || ci.broker_uuid,
            broker_name: ci.broker_name || ci.broker_code,
          };
        });

        form.setFieldsValue({ items: mappedItems });
        setTimeout(() => recalculateAllTotals(), 50);
      } else {
        form.setFieldsValue({
          items: [
            {
              actual_qty: 0,
              qty: 1,
              free_qty: 0,
              rate: 0,
              discount_percent: 0,
              discount_amount: 0,
              taxable_amount: 0,
              sgst_amount: 0,
              cgst_amount: 0,
              igst_amount: 0,
              total_amount: 0,
              net_weight_kg: 0,
              gross_weight_kg: 0,
            },
          ],
        });
        recalculateAllTotals();
      }
    } catch (err) {
      console.error("Error loading customer contract items:", err);
    }
  };

  /* ---------------- ITEM SELECTION & CALCULATIONS ---------------- */
  const handleItemSelect = (rowIndex, selectedValue) => {
    const selectedContractItem = contractItems.find(
      (ci) =>
        String(ci.id || ci.sale_contract_item_id || ci.sale_contract_id) ===
          String(selectedValue) ||
        String(ci.product_id || ci.product) === String(selectedValue) ||
        String(ci.souda_no) === String(selectedValue)
    );

    const items = form.getFieldValue("items") || [];
    const currentItem = items[rowIndex] || {};

    if (selectedContractItem) {
      const actualQty = Number(
        selectedContractItem.qty || selectedContractItem.actual_qty || 0
      );
      const rate = Number(selectedContractItem.rate || 0);
      const gstPercent = Number(
        selectedContractItem.gst_percent || selectedContractItem.gst || 5
      );
      const qty = Number(
        currentItem.qty !== undefined && currentItem.qty !== null
          ? currentItem.qty
          : actualQty || 1
      );
      const freeQty = Number(currentItem.free_qty || 0);
      const discPercent = Number(
        currentItem.discount_percent !== undefined
          ? currentItem.discount_percent
          : selectedContractItem.discount_percent || 0
      );

      const netWeightKg = Number(
        selectedContractItem.net_weight_kg ||
          selectedContractItem.net_weight ||
          selectedContractItem.unit_net_wt ||
          0
      );
      const grossWeightKg = Number(
        selectedContractItem.gross_weight_kg ||
          selectedContractItem.gross_weight ||
          selectedContractItem.unit_gross_wt ||
          netWeightKg
      );

      const discAmt = Number(((qty * rate * discPercent) / 100).toFixed(2));
      const taxableAmt = Number((qty * rate - discAmt).toFixed(2));

      const custGst = form.getFieldValue("customer_gst") || selectedCustomerGst;
      const isIntra = isIntraStateGst(custGst);

      let sgst = 0;
      let cgst = 0;
      let igst = 0;

      if (isIntra) {
        sgst = Number(((taxableAmt * gstPercent) / 200).toFixed(2));
        cgst = Number(((taxableAmt * gstPercent) / 200).toFixed(2));
      } else {
        igst = Number(((taxableAmt * gstPercent) / 100).toFixed(2));
      }

      const totalAmt = Number((taxableAmt + sgst + cgst + igst).toFixed(2));

      items[rowIndex] = {
        ...currentItem,
        sale_contract_id:
          selectedContractItem.sale_contract_id ||
          selectedContractItem.contract_id,
        sale_contract_uuid: selectedContractItem.sale_contract_uuid,
        sale_contract_item_id:
          selectedContractItem.sale_contract_item_id ||
          selectedContractItem.id,
        product_id:
          selectedContractItem.product_id || selectedContractItem.product,
        item_name:
          selectedContractItem.item_name || selectedContractItem.product_name,
        product_name:
          selectedContractItem.product_name || selectedContractItem.item_name,
        souda_no:
          selectedContractItem.souda_no ||
          selectedContractItem.contract_number ||
          "-",
        unit: selectedContractItem.unit || "PACKATE",
        actual_qty: actualQty,
        qty: qty,
        free_qty: freeQty,
        rate: rate,
        gst_percent: gstPercent,
        discount_percent: discPercent,
        discount_amount: discAmt,
        taxable_amount: taxableAmt,
        sgst_amount: sgst,
        cgst_amount: cgst,
        igst_amount: igst,
        total_amount: totalAmt,
        net_weight_kg: netWeightKg,
        gross_weight_kg: grossWeightKg,
      };

      form.setFieldsValue({ items: [...items] });
      recalculateAllTotals();
    }
  };

  const handleItemFieldChange = (rowIndex) => {
    const items = form.getFieldValue("items") || [];
    const item = items[rowIndex];
    if (!item) return;

    const qty = Number(item.qty || 0);
    const freeQty = Number(item.free_qty || 0);
    const rate = Number(item.rate || 0);
    const discPercent = Number(item.discount_percent || 0);
    const gstPercent = Number(item.gst_percent || 0);

    const discAmt = Number(((qty * rate * discPercent) / 100).toFixed(2));
    const taxableAmt = Number((qty * rate - discAmt).toFixed(2));

    const custGst = form.getFieldValue("customer_gst") || selectedCustomerGst;
    const isIntra = isIntraStateGst(custGst);

    let sgst = 0;
    let cgst = 0;
    let igst = 0;

    if (isIntra) {
      sgst = Number(((taxableAmt * gstPercent) / 200).toFixed(2));
      cgst = Number(((taxableAmt * gstPercent) / 200).toFixed(2));
    } else {
      igst = Number(((taxableAmt * gstPercent) / 100).toFixed(2));
    }

    const totalAmt = Number((taxableAmt + sgst + cgst + igst).toFixed(2));

    items[rowIndex] = {
      ...item,
      discount_amount: discAmt,
      taxable_amount: taxableAmt,
      sgst_amount: sgst,
      cgst_amount: cgst,
      igst_amount: igst,
      total_amount: totalAmt,
    };

    form.setFieldsValue({ items: [...items] });
    recalculateAllTotals();
  };

  // SGST / CGST / IGST typed by hand: the item total, the totals row and the grand total follow.
  // CGST and SGST are the two halves of one GST amount, so changing one gives the rest to the other.
  const handleTaxChange = (rowIndex, fieldName, val) => {
    const items = form.getFieldValue("items") || [];
    const item = items[rowIndex];
    if (!item) return;

    // the box being typed in keeps exactly what was typed (even while it is empty)
    const updatedItem = { ...item, [fieldName]: val ?? null };
    if (fieldName === "sgst_amount" || fieldName === "cgst_amount") {
      Object.assign(updatedItem, balanceCgstSgst(item, fieldName, val));
    }
    const sgst = Number(updatedItem.sgst_amount || 0);
    const cgst = Number(updatedItem.cgst_amount || 0);
    const igst = Number(updatedItem.igst_amount || 0);
    updatedItem.total_amount = Number(
      (Number(updatedItem.taxable_amount || 0) + sgst + cgst + igst).toFixed(2),
    );

    const next = [...items];
    next[rowIndex] = updatedItem;
    form.setFieldsValue({ items: next });
    recalculateAllTotals();
  };

  const recalculateAllTotals = () => {
    const items = form.getFieldValue("items") || [];

    let totalQty = 0;
    let totalFreeQty = 0;
    let totalDiscount = 0;
    let totalTaxable = 0;
    let totalSgst = 0;
    let totalCgst = 0;
    let totalIgst = 0;
    let totalAmt = 0;
    let totalGrossWtTon = 0;
    let totalNetWtTon = 0;

    items.forEach((it) => {
      const q = Number(it.qty || 0);
      const fq = Number(it.free_qty || 0);
      const disc = Number(it.discount_amount || 0);
      const tax = Number(it.taxable_amount || 0);
      const sg = Number(it.sgst_amount || 0);
      const cg = Number(it.cgst_amount || 0);
      const ig = Number(it.igst_amount || 0);
      const tot = Number(it.total_amount || 0);

      const netKg = Number(it.net_weight_kg || 0);
      const grossKg = Number(it.gross_weight_kg || netKg);

      totalQty += q;
      totalFreeQty += fq;
      totalDiscount += disc;
      totalTaxable += tax;
      totalSgst += sg;
      totalCgst += cg;
      totalIgst += ig;
      totalAmt += tot;

      totalGrossWtTon += ((q + fq) * grossKg) / 1000;
      totalNetWtTon += (q * netKg) / 1000;
    });

    // Grand Total is the Total rounded to a whole rupee (.50 and above up, below .50 down);
    // Round up shows how much that added (+) or took off (-)
    const { grandTotal, roundOff } = roundInvoiceTotal(totalAmt);

    form.setFieldsValue({
      total_qty: Number(totalQty.toFixed(3)),
      total_free_qty: Number(totalFreeQty.toFixed(2)),
      total_discount_amount: Number(totalDiscount.toFixed(2)),
      total_taxable_amount: Number(totalTaxable.toFixed(2)),
      total_sgst: Number(totalSgst.toFixed(2)),
      total_cgst: Number(totalCgst.toFixed(2)),
      total_igst: Number(totalIgst.toFixed(2)),
      total_amount: Number(totalAmt.toFixed(2)),
      total_gross_weight_ton: Number(totalGrossWtTon.toFixed(3)),
      total_net_weight_ton: Number(totalNetWtTon.toFixed(3)),
      round_off_amount: roundOff,
      grand_total: grandTotal,
    });
  };

  /* ---------------- OPEN CREATE MODAL ---------------- */
  const handleAddNew = async (mode = "with_flow") => {
    form.resetFields();
    autoLrNoRef.current = "";
    lrFromPurchaseRef.current = "";
    lrLookupSeqRef.current += 1;
    closeAllLists();
    setInvoiceMode(mode);
    if (mode === "direct") loadDirectMasters();
    setEditingId(null);
    setFileList([]);
    setEditingDocUrl(null);
    setSelectedCustomerGst("");
    setAvailableCustomers([]);
    setAvailableBrokers([]);
    setContractItems([]);
    loadBrokerUsage(null); // no customer yet

    // Direct form: the stock the item Qty is checked against (read again when the invoice is saved)
    stockRef.current = { loaded: false, items: [] };
    if (mode === "direct") {
      loadPhysicalStock().catch((err) => console.error("Error reading the physical stock:", err));
    }

    await loadPlants();
    loadMasterDropdowns();

    // The plant is picked by the user from the plants the API gives.
    // LR Date (Direct only: With Flow takes it from the vehicle), E-waybill Date and E-Invoice Date start on the Invoice Date.
    const today = dayjs();
    lastInvoiceDateRef.current = today;
    form.setFieldsValue({
      invoice_date: today,
      lr_date: mode === "direct" ? today : null,
      ewaybill_date: today,
      einvoice_date: today,
      dispatch_from: "Haldia",
      items: [
        {
          qty: 1,
          free_qty: 0,
          discount_percent: 0,
          discount_amount: 0,
          taxable_amount: 0,
          sgst_amount: 0,
          cgst_amount: 0,
          igst_amount: 0,
          total_amount: 0,
          net_weight_kg: 0,
          gross_weight_kg: 0,
        },
      ],
      round_off_amount: 0,
      grand_total: 0,
    });

    if (mode === "direct") loadDispatchOptions("Haldia");
    else getDispatchFromOptions().then(setDispatchFromOptions).catch(() => {});

    // With Flow: every in-transit vehicle is listed until a plant is picked (then the list follows the plant).
    // (A Direct invoice picks its vehicle from the Vehicle Master instead.)
    if (mode !== "direct") {
      try {
        const vehRes = await getSaleInvoiceIntransitVehicles();
        const vList = extractArray(vehRes);
        setIntransitVehicles(vList);
      } catch (err) {
        console.error("Error fetching intransit vehicles:", err);
        setIntransitVehicles([]);
      }
    }

    setModalOpen(true);
    setTimeout(() => {
      // Direct starts on the Invoice Date, then the cursor walks Plant -> Transport -> Vehicle -> Customer -> Broker
      (mode === "direct" ? invoiceDateRef : plantSelectRef).current?.focus();
    }, 150);
  };

  /* ---------------- OPEN EDIT MODAL ---------------- */
  const handleEdit = async (record) => {
    form.resetFields();
    autoLrNoRef.current = "";
    lrFromPurchaseRef.current = "";
    lrLookupSeqRef.current += 1;
    // The stock is checked when an invoice is made, not when it is edited
    stockRef.current = { loaded: false, items: [] };
    setEditingId(record.id || record.sale_invoice_id);
    lastInvoiceDateRef.current = null;
    setFileList([]);
    setEditingDocUrl(record.einvoice_pdf || record.invoice_copy_url || null);

    const custId = record.customer_id;
    const custGst = record.customer_gst || "";
    const vehNo = record.vehicle_no || record.vehicle_number;
    setSelectedCustomerGst(custGst);
    loadBrokerUsage(custId);

    // An invoice whose items are not tied to any sale contract was made with the Direct form
    const editDirect = !(record.items || []).some(
      (it) => it.sale_contract_item_id || it.sale_contract_id,
    );
    setInvoiceMode(editDirect ? "direct" : "with_flow");
    if (editDirect) {
      loadDirectMasters();
      loadDispatchOptions(record.dispatch_from);
      loadCustomerRates(record.customer_id);
      setAvailableCustomers([]);
      setAvailableBrokers([]);
      setContractItems([]);
    }

    await loadPlants();
    loadMasterDropdowns();

    if (vehNo && !editDirect) {
      try {
        const custRes = await getSaleInvoiceCustomers(vehNo);
        const custList = extractArray(custRes);
        setAvailableCustomers(custList);
      } catch (e) {
        console.error(e);
      }
    }

    if (custId && !editDirect) {
      try {
        const itemRes = await getSaleInvoiceCustomerContractItems(
          custId,
          vehNo
        );
        const iList = extractArray(itemRes);
        setContractItems(iList);

        const brokerMap = new Map();
        iList.forEach((it) => {
          const bId = it.broker_id || it.broker_uuid;
          const bName = it.broker_name || it.broker_code;
          if (bId && bName)
            brokerMap.set(String(bId), { id: bId, name: bName });
        });
        const uniqueBrokers = Array.from(brokerMap.values());
        if (uniqueBrokers.length > 0) setAvailableBrokers(uniqueBrokers);
      } catch (e) {
        console.error("Error fetching dependencies on edit:", e);
      }
    }

    form.setFieldsValue({
      sale_invoice_number: record.sale_invoice_number || record.invoice_no,
      invoice_date: parseApiDate(record.invoice_date),
      customer_id: record.customer_id,
      customer_name: record.customer_name,
      customer_gst: record.customer_gst,
      place: record.place,
      plant_id: record.plant_id,
      plant_name: record.plant_name,
      broker_id: record.broker_id,
      broker_name: record.broker_name,
      vehicle_no: record.vehicle_no || record.vehicle_number,
      transport_name: record.transport_name,
      lr_no: record.lr_no,
      lr_date: parseApiDate(record.lr_date),
      ewaybill_no: record.ewaybill_no,
      ewaybill_date: parseApiDate(record.ewaybill_date),
      einvoice_no: record.einvoice_no,
      einvoice_date: parseApiDate(record.einvoice_date),
      payment_due_date: parseApiDate(record.payment_due_date),
      items: (record.items || []).map((it) => ({
        ...it,
        qty: Number(it.qty || 0),
        free_qty: Number(it.free_qty || 0),
        rate: Number(it.rate || 0),
        gst_percent: Number(it.gst_percent || 0),
        discount_percent: Number(it.discount_percent || 0),
        discount_amount: Number(it.discount_amount || 0),
        taxable_amount: Number(it.taxable_amount || 0),
        sgst_amount: Number(it.sgst_amount || 0),
        cgst_amount: Number(it.cgst_amount || 0),
        igst_amount: Number(it.igst_amount || 0),
        total_amount: Number(it.total_amount || 0),
        net_weight_kg: Number(it.net_weight_kg || 0),
        gross_weight_kg: Number(it.gross_weight_kg || 0),
      })),
      total_qty: Number(record.total_qty || 0),
      total_free_qty: Number(record.total_free_qty || 0),
      total_discount_amount: Number(record.total_discount_amount || 0),
      total_taxable_amount: Number(record.total_taxable_amount || 0),
      total_sgst: Number(record.total_sgst || 0),
      total_cgst: Number(record.total_cgst || 0),
      total_igst: Number(record.total_igst || 0),
      total_amount: Number(record.total_amount || 0),
      total_gross_weight_ton: Number(
        record.total_gross_weight_ton || record.gross_weight || 0
      ),
      total_net_weight_ton: Number(
        record.total_net_weight_ton || record.net_weight || 0
      ),
      dispatch_from: record.dispatch_from,
      ship_to: record.ship_to,
      distance_km: record.distance_km,
      round_off_amount: Number(record.round_off_amount || 0),
      grand_total: Number(record.grand_total || 0),
    });

    setModalOpen(true);
  };

  /* ---------------- FORM SUBMIT HANDLER ---------------- */
  const handleSubmit = async () => {
    try {
      // Direct, new invoice: the item Qty is checked against the Physical Stock as it is now
      if (isDirect && !editingId) {
        setSubmitting(true);
        try {
          await loadPhysicalStock();
        } catch (stockErr) {
          console.error("Error reading the physical stock:", stockErr);
          message.error("Could not check the item stock. Please try again.");
          return;
        }
      }

      const values = await form.validateFields();

      // Direct: the blank row that waits at the end is not part of the invoice
      if (isDirect) values.items = (values.items || []).filter((it) => it?.item_name);

      if (!values.items || values.items.length === 0) {
        message.warning("Please add at least one item");
        return;
      }

      setSubmitting(true);

      const payload = {
        invoice_date: values.invoice_date
          ? values.invoice_date.format("YYYY-MM-DD")
          : dayjs().format("YYYY-MM-DD"),
        customer_id: values.customer_id,
        customer_name: values.customer_name,
        customer_gst: values.customer_gst,
        place: values.place,
        plant_id: values.plant_id,
        plant_name:
          plants.find((p) => String(p.id) === String(values.plant_id))?.name ||
          values.plant_name,
        broker_id: values.broker_id,
        broker_name:
          availableBrokers.find((b) => String(b.id) === String(values.broker_id))
            ?.name ||
          brokers.find((b) => String(b.id) === String(values.broker_id))
            ?.name ||
          values.broker_name,
        vehicle_no: values.vehicle_no,
        transport_name: values.transport_name,
        // only the plant's series left (no number typed) is not an LR No
        lr_no: String(values.lr_no || "").trim() === autoLrNoRef.current ? undefined : values.lr_no,
        lr_date: values.lr_date ? values.lr_date.format("YYYY-MM-DD") : null,
        ewaybill_no: values.ewaybill_no,
        ewaybill_date: values.ewaybill_date
          ? values.ewaybill_date.format("YYYY-MM-DD")
          : null,
        einvoice_no: values.einvoice_no,
        einvoice_date: values.einvoice_date
          ? values.einvoice_date.format("YYYY-MM-DD")
          : null,
        payment_due_date: values.payment_due_date
          ? values.payment_due_date.format("YYYY-MM-DD")
          : null,
        items: values.items.map((it) => ({
          sale_contract_id: it.sale_contract_id,
          sale_contract_item_id: it.sale_contract_item_id,
          product_id: it.product_id,
          item_name: it.item_name,
          souda_no: it.souda_no,
          qty: String(it.qty || 0),
          free_qty: String(it.free_qty || 0),
          unit: it.unit || "BAG",
          gst_percent: String(it.gst_percent || 0),
          rate: String(it.rate || 0),
          discount_percent: String(it.discount_percent || 0),
          discount_amount: String(it.discount_amount || 0),
          taxable_amount: String(it.taxable_amount || 0),
          sgst_amount: String(it.sgst_amount || 0),
          cgst_amount: String(it.cgst_amount || 0),
          igst_amount: String(it.igst_amount || 0),
          total_amount: String(it.total_amount || 0),
          net_weight_kg: String(it.net_weight_kg || 0),
          gross_weight_kg: String(it.gross_weight_kg || 0),
        })),
        total_qty: String(values.total_qty || 0),
        total_free_qty: String(values.total_free_qty || 0),
        total_taxable_amount: String(values.total_taxable_amount || 0),
        total_sgst: String(values.total_sgst || 0),
        total_cgst: String(values.total_cgst || 0),
        total_igst: String(values.total_igst || 0),
        total_amount: String(values.total_amount || 0),
        total_gross_weight_ton: String(values.total_gross_weight_ton || 0),
        total_net_weight_ton: String(values.total_net_weight_ton || 0),
        dispatch_from: values.dispatch_from,
        ship_to: values.ship_to,
        distance_km: values.distance_km ? String(values.distance_km) : null,
        round_off_amount: String(values.round_off_amount || 0),
        grand_total: String(values.grand_total || 0),
      };

      if (editingId && values.sale_invoice_number) {
        payload.sale_invoice_number = values.sale_invoice_number;
      }

      let finalRequestData = payload;

      // Handle PDF upload
      if (fileList.length > 0 && fileList[0].originFileObj) {
        const formData = new FormData();
        Object.keys(payload).forEach((key) => {
          if (key === "items") {
            formData.append("items", JSON.stringify(payload.items));
          } else if (payload[key] !== null && payload[key] !== undefined) {
            formData.append(key, payload[key]);
          }
        });
        formData.append("einvoice_pdf", fileList[0].originFileObj);
        finalRequestData = formData;
      }

      if (editingId) {
        await updateSaleInvoice(editingId, finalRequestData);
        message.success("Sale Invoice updated successfully");
      } else {
        await createSaleInvoice(finalRequestData);
        message.success("Sale Invoice created successfully");
      }

      setModalOpen(false);
      setEditingId(null);
      fetchInvoices();
    } catch (err) {
      console.error("Error saving sale invoice:", err);
      // A form error (err.errorFields) because an item is more than the stock: say which items and how much
      const short =
        isDirect && !editingId && err?.errorFields && stockRef.current.loaded
          ? stockShortages(stockRef.current.items, form.getFieldValue("items"))
          : [];
      const lrRuleError = (err?.errorFields || [])
        .flatMap((f) => f.errors || [])
        .find((m) => m.includes("cannot be before the LR Date"));
      if (lrRuleError && !short.length) {
        message.error(lrRuleError);
      } else if (short.length) {
        message.error(
          `Stock is not available - ${short
            .map(
              (s) =>
                `${s.item_name}: invoice qty ${fmtStockQty(s.qty)} ${s.unit}, stock ${fmtStockQty(s.available)} ${s.unit}`,
            )
            .join("; ")}`,
          6,
        );
      } else {
        message.error(
          err?.response?.data?.message ||
            err?.message ||
            "Failed to save sale invoice"
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  /* ---------------- DELETE HANDLER ---------------- */
  const handleDelete = async (id) => {
    try {
      await deleteSaleInvoice(id);
      message.success("Sale Invoice deleted successfully");
      fetchInvoices();
    } catch (err) {
      console.error("Error deleting sale invoice:", err);
      message.error("Failed to delete sale invoice");
    }
  };

  /* ---------------- PRINT / PDF HANDLER ---------------- */
  const handlePrint = async (record) => {
    const invId =
      record?.id ||
      record?.sale_invoice_id ||
      record?.pk ||
      record?.sale_invoice_uuid ||
      record?.invoice_id;

    if (!invId) {
      message.error("Invoice ID not found");
      return;
    }

    try {
      message.loading({
        content: `Preparing Invoice PDF...`,
        key: "print",
      });
      const pdfBlob = await fetchSaleInvoicePDF(invId);
      const blobUrl = window.URL.createObjectURL(pdfBlob);
      const printWindow = window.open(blobUrl, "_blank");

      if (!printWindow) {
        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = `Sale_Invoice_${
          record.sale_invoice_number || record.invoice_no || invId
        }.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }

      message.success({
        content: "Invoice PDF ready / opened successfully",
        key: "print",
      });
    } catch (err) {
      console.error("Error downloading/printing invoice PDF:", err);
      message.error({
        content: err?.response?.data?.message || "Failed to download PDF",
        key: "print",
      });
    }
  };

  /* ---------------- SEARCH & EXCEL EXPORT ---------------- */
  const filteredInvoices = useMemo(() => {
    if (!searchText) return invoices;
    const q = searchText.toLowerCase().trim();
    return invoices.filter((inv) => {
      const invNo = String(
        inv.sale_invoice_number || inv.invoice_no || ""
      ).toLowerCase();
      const cust = String(inv.customer_name || "").toLowerCase();
      const veh = String(
        inv.vehicle_no || inv.vehicle_number || ""
      ).toLowerCase();
      const plant = String(inv.plant_name || "").toLowerCase();
      return (
        invNo.includes(q) ||
        cust.includes(q) ||
        veh.includes(q) ||
        plant.includes(q)
      );
    });
  }, [invoices, searchText]);

  const handleExport = () => {
    const exportData = filteredInvoices.map((inv) => ({
      "Invoice Date": fmtDate(inv.invoice_date),
      "Invoice No": inv.sale_invoice_number || inv.invoice_no || "-",
      "Customer Name": inv.customer_name || "-",
      "Customer GST": inv.customer_gst || "-",
      Place: inv.place || "-",
      "Plant Name": inv.plant_name || "-",
      "Broker Name": inv.broker_name || "-",
      "Vehicle No": inv.vehicle_no || inv.vehicle_number || "-",
      "Transport Name": inv.transport_name || "-",
      "Total Qty": inv.total_qty || 0,
      "Grand Total (₹)": inv.grand_total || 0,
      "Total Gr. Wt. (Ton)": inv.total_gross_weight_ton || "-",
      "Total Net Wt. (Ton)": inv.total_net_weight_ton || "-",
    }));
    exportToExcel(exportData, "Sale_Invoices_List", "SaleInvoices");
  };

  /* ---------------- TABLE COLUMNS ---------------- */
  const columns = [
    {
      title: <span className="text-amber-700 font-semibold">Invoice Date</span>,
      dataIndex: "invoice_date",
      render: (val) => fmtDate(val),
      width: 110,
    },
    {
      title: <span className="text-amber-700 font-semibold">Invoice No</span>,
      dataIndex: "sale_invoice_number",
      // "AUM-HAL-H-00001-26/27": the number must stay on ONE line (the browser would break it at the "-" and "/")
      render: (val, r) => (
        <span className="font-bold text-gray-900" style={{ whiteSpace: "nowrap" }}>
          {val || r.invoice_no || "-"}
        </span>
      ),
      width: 210,
    },
    {
      title: <span className="text-amber-700 font-semibold">Customer Name</span>,
      dataIndex: "customer_name",
      render: (val) => (
        <span className="font-semibold text-amber-900">{val || "-"}</span>
      ),
      width: 180,
    },
    {
      title: <span className="text-amber-700 font-semibold">Place</span>,
      dataIndex: "place",
      render: (val) => val || "-",
      width: 110,
    },
    {
      title: <span className="text-amber-700 font-semibold">Plant Name</span>,
      dataIndex: "plant_name",
      render: (val) => val || "-",
      width: 130,
    },
    {
      title: <span className="text-amber-700 font-semibold">Broker Name</span>,
      dataIndex: "broker_name",
      // the broker's business name, in full
      ellipsis: true,
      render: (val) => (
        <span title={val || undefined} style={{ whiteSpace: "nowrap" }}>
          {val || "-"}
        </span>
      ),
      width: 150,
    },
    {
      title: <span className="text-amber-700 font-semibold">Vehicle No</span>,
      dataIndex: "vehicle_no",
      render: (val, r) => (
        <span className="font-semibold text-gray-900">
          {val || r.vehicle_number || "-"}
        </span>
      ),
      width: 130,
    },
    {
      title: <span className="text-amber-700 font-semibold">Transport Name</span>,
      dataIndex: "transport_name",
      // first name only (the full name is the hover title)
      render: (val) => (
        <span title={val || undefined} style={{ whiteSpace: "nowrap" }}>
          {firstNameOf(val) || "-"}
        </span>
      ),
      width: 120,
    },
    {
      title: <span className="text-amber-700 font-semibold">Total Qty</span>,
      dataIndex: "total_qty",
      render: (val) => (
        <span className="font-bold text-gray-800">{val ?? "-"}</span>
      ),
      width: 90,
      align: "center",
    },
    {
      title: <span className="text-amber-700 font-semibold">Grand Total</span>,
      dataIndex: "grand_total",
      render: (val) => (
        <span className="font-extrabold text-amber-900">
          ₹
          {Number(val || 0).toLocaleString("en-IN", {
            minimumFractionDigits: 2,
          })}
        </span>
      ),
      width: 130,
      align: "right",
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">
          E-Invoice Upload Status
        </span>
      ),
      dataIndex: "einvoice_pdf",
      render: (val, r) => {
        const hasDoc = val || r.invoice_copy_url;
        return hasDoc ? (
          <Tag color="success" className="font-semibold">
            Uploaded
          </Tag>
        ) : (
          <Tag
            color="orange"
            className="font-bold"
            style={{
              fontWeight: 700,
              background: "#FFEDD5",
              borderColor: "#FB923C",
              color: "#C2410C",
            }}
          >
            Pending
          </Tag>
        );
      },
      width: 140,
      align: "center",
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Total Gr. Wt.(Ton)</span>
      ),
      dataIndex: "total_gross_weight_ton",
      render: (val, r) => val || r.gross_weight || "-",
      width: 130,
      align: "center",
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Total Net Wt. (Ton)</span>
      ),
      dataIndex: "total_net_weight_ton",
      render: (val, r) => val || r.net_weight || "-",
      width: 130,
      align: "center",
    },
    {
      title: <span className="text-amber-700 font-semibold">Actions</span>,
      key: "actions",
      fixed: "right",
      width: 160,
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="View Details">
            <Button
              size="small"
              icon={<EyeOutlined />}
              className="text-blue-500 hover:text-blue-700 border-blue-300!"
              onClick={() => {
                setViewRecord(record);
                setViewModalOpen(true);
              }}
            />
          </Tooltip>
          <Tooltip title="Edit Sale Invoice">
            <Button
              type="primary"
              size="small"
              icon={<EditOutlined />}
              className="bg-amber-500! hover:bg-amber-600! border-none! text-white!"
              onClick={() => handleEdit(record)}
            />
          </Tooltip>
          <Tooltip title="Print / Download PDF">
            <Button
              size="small"
              icon={<PrinterOutlined />}
              className="text-amber-700 hover:text-amber-900 border-amber-300!"
              onClick={() => handlePrint(record)}
            />
          </Tooltip>
          <Popconfirm
            title="Delete Sale Invoice"
            description="Are you sure you want to delete this sale invoice?"
            onConfirm={() => handleDelete(record.id || record.sale_invoice_id)}
            okText="Yes, Delete"
            cancelText="Cancel"
            okButtonProps={{ danger: true }}
          >
            <Tooltip title="Delete">
              <Button
                danger
                size="small"
                icon={<DeleteOutlined />}
                className="border-red-300!"
              />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      {/* FILTER AND ACTION BAR */}
      <Row justify="space-between" align="middle" style={{ marginBottom: 16 }}>
        <Col>
          <Space>
            <Input
              placeholder="Search invoice no, customer, vehicle..."
              value={searchText}
              prefix={<SearchOutlined className="text-amber-600!" />}
              style={{ width: 280 }}
              className="border-amber-300! focus:border-amber-500!"
              onChange={(e) => setSearchText(e.target.value)}
              allowClear
            />
            <Button
              icon={<FilterOutlined />}
              className="border-amber-400! text-amber-700! hover:bg-amber-100!"
              onClick={() => setSearchText("")}
            >
              Reset
            </Button>
          </Space>
        </Col>
        <Col>
          <Space>
            <Button
              icon={<DownloadOutlined />}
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
                          With Flow (Standard)
                        </div>
                        <div className="text-xs text-gray-500">
                          From the in-transit vehicle & customer contracts
                        </div>
                      </div>
                    ),
                    onClick: () => handleAddNew("with_flow"),
                  },
                  { type: "divider" },
                  {
                    key: "direct",
                    icon: <FileTextOutlined className="text-amber-600" />,
                    label: (
                      <div className="py-1">
                        <div className="font-semibold text-gray-800">
                          Direct
                        </div>
                        <div className="text-xs text-gray-500">
                          Pick the vehicle from Vehicle Master, add items by hand
                        </div>
                      </div>
                    ),
                    onClick: () => handleAddNew("direct"),
                  },
                ],
              }}
              trigger={["click"]}
              placement="bottomRight"
            >
              <Button
                type="primary"
                icon={<PlusOutlined />}
                className="bg-amber-500! hover:bg-amber-600! border-none! font-semibold"
              >
                Add New Sale Invoice <DownOutlined className="text-xs ml-1" />
              </Button>
            </Dropdown>
          </Space>
        </Col>
      </Row>

      {/* TABLE VIEW */}
      <div className="border border-amber-300 rounded-lg p-3 shadow-md bg-white">
        <div className="flex items-center justify-between mb-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-amber-800 m-0">
                SALE INVOICE FOR GOODS
              </h2>
              <Tag
                color="orange"
                className="font-bold text-xs uppercase px-2 py-0.5 border-amber-400"
              >
                CREDIT INVOICE
              </Tag>
            </div>
            <p className="text-amber-600 text-xs mt-1 mb-0">
              List View of Sale Invoices — Manage, track and print credit
              invoices
            </p>
          </div>
          <Tag color="gold" className="text-xs px-2.5 py-1 font-bold">
            FY: {selectedFY || "All"}
          </Tag>
        </div>

        <Table
          size="small"
          columns={columns}
          dataSource={filteredInvoices}
          loading={loading}
          rowKey={(r) => r.id || r.sale_invoice_id || r.sale_invoice_number}
          pagination={{ pageSize: 10, showSizeChanger: true }}
          className="border-amber-100"
          scroll={{ x: columns.reduce((sum, c) => sum + (c.width || 0), 0) }}
        />
      </div>

      {/* CREATE / EDIT SALE INVOICE MODAL */}
      <Modal
        title={
          <div className="flex items-center gap-2 pr-6">
            <Tag
              color="orange"
              className="font-extrabold text-xs px-2.5 py-1 bg-amber-500 text-white border-none"
            >
              CREDIT INVOICE
            </Tag>
            <Tag
              color={isDirect ? "blue" : "green"}
              className="font-bold text-xs px-2.5 py-1"
            >
              {isDirect ? "DIRECT" : "WITH FLOW"}
            </Tag>
            <span className="text-amber-900 font-bold text-base">
              {editingId
                ? `Edit Sale Invoice: ${
                    form.getFieldValue("sale_invoice_number") || ""
                  }`
                : "Create New Sale Invoice"}
            </span>
          </div>
        }
        open={modalOpen}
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
            className="bg-amber-500! hover:bg-amber-600! border-none! font-semibold"
          >
            {editingId ? "Update Sale Invoice" : "Save Sale Invoice"}
          </Button>,
        ]}
        width="99vw"
        style={{ maxWidth: "98vw", top: 10 }}
        styles={{
          body: {
            padding: "14px 18px",
            maxHeight: "calc(100vh - 120px)",
            overflowY: "auto",
          },
        }}
        destroyOnClose
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            round_off_amount: 0,
            grand_total: 0,
            dispatch_from: "Haldia",
          }}
        >
          {/* Hidden invoice number field */}
          <Form.Item name="sale_invoice_number" hidden>
            <Input />
          </Form.Item>

          {/* HEADER DETAILS CARD (ROW 1 & 2) */}
          <Card
            size="small"
            style={{ marginBottom: 16, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "16px 20px" } }}
          >
            {/* ROW 1: Invoice Date, Plant Name, (Direct: Transport Name,) Vehicle No, Customer Name, Place, Broker Name */}
            <Row gutter={[14, 14]}>
              <Col span={isDirect ? 3 : 4}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">
                      Invoice Date
                    </span>
                  }
                  name="invoice_date"
                  rules={[
                    { required: true, message: "Required" },
                    notBeforeLrDate("Invoice Date"),
                  ]}
                >
                  <AppDatePicker
                    ref={invoiceDateRef}
                    className="w-full font-semibold"
                    style={{ height: "38px", fontSize: "13px" }}
                    disabledDate={(current) =>
                      createFinancialYearDisabledDate(selectedFY)(current)
                    }
                    onChange={(d) => {
                      applyCustomerDueDate(undefined, d);
                      // a new invoice: the LR / E-waybill / E-Invoice dates follow the Invoice Date
                      if (d && !editingId) syncDocDates(d);
                    }}
                    onTabComplete={() => {
                      if (isDirect) goPlant();
                      else setTimeout(() => plantSelectRef.current?.focus(), 50);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (isDirect) goPlant();
                        else plantSelectRef.current?.focus();
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={isDirect ? 3 : 4}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">
                      Plant Name
                    </span>
                  }
                  name="plant_id"
                  rules={[{ required: true, message: "Select Plant" }]}
                >
                  <Select
                    ref={plantSelectRef}
                    placeholder="Select Plant / Depo"
                    showSearch
                    frequentFirst={false} // the list has its own order: Haldia, Bhadrak, then the rest
                    optionFilterProp="children"
                    className="font-semibold"
                    style={{ height: "38px" }}
                    open={isDirect ? plantOpen : undefined}
                    onDropdownVisibleChange={(o) => isDirect && setPlantOpen(o)}
                    onChange={handlePlantChange}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (isDirect) goTransport();
                        else vehicleSelectRef.current?.focus();
                      }
                    }}
                  >
                    {plants.map((p, idx) => {
                      const pId =
                        p.id || p.plant_id || p.vendor_id || p.pk || idx;
                      const pName =
                        p.name || p.plant_name || p.short_name || `Plant #${pId}`;
                      return (
                        <Option key={pId} value={pId}>
                          {pName}
                        </Option>
                      );
                    })}
                  </Select>
                </Form.Item>
                <Form.Item name="plant_name" hidden>
                  <Input />
                </Form.Item>
              </Col>

              {/* Direct: Transport Name comes right after the Plant, because One Time Transport changes the Vehicle No box */}
              {isDirect && (
                <Col span={4}>
                  <Form.Item
                    label={
                      <span className="text-amber-800 font-bold text-xs">
                        Transport Name
                      </span>
                    }
                    name="transport_name"
                  >
                    <Select
                      ref={transportSelectRef}
                      placeholder="Select Transport"
                      showSearch
                      allowClear
                      optionFilterProp="children"
                      className="font-semibold"
                      style={{ height: "38px" }}
                      open={transportOpen}
                      onDropdownVisibleChange={setTransportOpen}
                      onChange={(val) => {
                        // Moving to / from One Time Transport swaps the Vehicle No between a list and a
                        // typed box, so the vehicle of the other kind of transport is dropped
                        if (isOneTimeTransport(val) !== isOneTimeTransportSelected) {
                          form.setFieldsValue({ vehicle_no: undefined });
                        } else if (form.getFieldValue("vehicle_no")) {
                          // the transport changed under a vehicle that is already picked: look the LR No up again
                          fillLrNoFromPurchase(form.getFieldValue("vehicle_no"), val);
                        }
                      }}
                      onSelect={(val) => goVehicle(isOneTimeTransport(val))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          goVehicle(
                            isOneTimeTransport(form.getFieldValue("transport_name")),
                          );
                        }
                      }}
                    >
                      {transportsByUse.map((t, idx) => {
                        const tName =
                          t.registered_name || t.name || t.transport_name || "";
                        if (!tName) return null;
                        return (
                          <Option key={t.id || `${tName}-${idx}`} value={tName}>
                            {tName}
                          </Option>
                        );
                      })}
                    </Select>
                  </Form.Item>
                </Col>
              )}

              <Col span={isDirect ? 3 : 4}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">
                      Vehicle No
                    </span>
                  }
                  name="vehicle_no"
                  rules={[{ required: true, message: "Select Vehicle" }]}
                  normalize={
                    isOneTimeTransportSelected
                      ? (v) => String(v ?? "").toUpperCase()
                      : undefined
                  }
                >
                  {isOneTimeTransportSelected ? (
                    // One Time Transport has no vehicles of its own: the number is typed in
                    <Input
                      ref={vehicleSelectRef}
                      placeholder="Type Vehicle No"
                      allowClear
                      maxLength={20}
                      className="font-semibold"
                      style={{ height: "38px", fontSize: "13px" }}
                      onBlur={(e) =>
                        fillLrNoFromPurchase(e.target.value, form.getFieldValue("transport_name"))
                      }
                      onKeyDown={(e) => {
                        const typed = String(e.target.value || "").trim();
                        // Enter or Tab (once a number is typed) moves on to the Customer, its list open
                        if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey && typed)) {
                          e.preventDefault();
                          if (typed) goCustomer();
                        }
                      }}
                    />
                  ) : (
                  <Select
                    ref={vehicleSelectRef}
                    placeholder={
                      isDirect
                        ? "Select Vehicle"
                        : intransitVehicles.length === 0
                          ? "No In-transit Vehicles"
                          : "Select In-Transit Vehicle"
                    }
                    showSearch
                    allowClear
                    optionFilterProp="children"
                    open={isDirect ? vehicleOpen : undefined}
                    onDropdownVisibleChange={(o) => isDirect && setVehicleOpen(o)}
                    onChange={
                      isDirect ? handleDirectVehicleChange : handleVehicleChange
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (isDirect) goCustomer();
                        else customerSelectRef.current?.focus();
                      }
                    }}
                    className="font-semibold"
                    style={{ height: "38px" }}
                  >
                    {isDirect
                      ? vehicleMasterList.map((v, idx) => {
                          const vNo = v.vehicle_number || v.vehicle_no || "";
                          if (!vNo) return null;
                          return (
                            <Option key={v.id || `${vNo}-${idx}`} value={vNo}>
                              {vNo}
                            </Option>
                          );
                        })
                      : intransitVehicles.map((v, idx) => {
                          const vNo =
                            v.vehicle_no ||
                            v.vehicle_number ||
                            v.number ||
                            `Veh-${idx}`;
                          return (
                            <Option key={vNo} value={vNo}>
                              {vNo}{" "}
                              {v.transport_name ? `(${v.transport_name})` : ""}
                            </Option>
                          );
                        })}
                  </Select>
                  )}
                </Form.Item>
              </Col>

              <Col span={isDirect ? 4 : 5}>
                <Form.Item
                  label={
                    <div className="flex items-center justify-between w-full">
                      <span className="text-amber-800 font-bold text-xs">
                        Customer Name
                      </span>
                      {selectedCustomerGst && (
                        <span className="text-[11px] text-amber-700 font-mono font-bold">
                          GST: {selectedCustomerGst}
                        </span>
                      )}
                    </div>
                  }
                  name="customer_id"
                  rules={[{ required: true, message: "Select Customer" }]}
                >
                  <Select
                    ref={customerSelectRef}
                    placeholder={
                      isDirect
                        ? "Select Customer"
                        : !form.getFieldValue("vehicle_no")
                          ? "Select Vehicle First"
                          : availableCustomers.length === 0
                            ? "No Customer for Vehicle"
                            : "Select Customer"
                    }
                    showSearch
                    optionFilterProp="children"
                    open={isDirect ? customerOpen : undefined}
                    onDropdownVisibleChange={(o) => isDirect && setCustomerOpen(o)}
                    onChange={(cId) => handleCustomerChange(cId)}
                    onSelect={() => {
                      // Direct: on to the Broker with its list open
                      if (isDirect) goBroker();
                      else setTimeout(() => ewaybillNoRef.current?.focus(), 50);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (isDirect) goBroker();
                        else ewaybillNoRef.current?.focus();
                      }
                    }}
                    className="font-semibold"
                    style={{ height: "38px" }}
                  >
                    {(availableCustomers.length > 0
                      ? availableCustomers
                      : customers
                    ).map((c) => {
                      const cId = c.id || c.customer_id || c.pk;
                      const cName = getCustomerBusinessName(c);
                      const cGst = c.gst_number || c.gst || c.customer_gst;
                      return (
                        <Option key={cId} value={cId}>
                          {cName} {cGst ? `(${cGst})` : ""}
                        </Option>
                      );
                    })}
                  </Select>
                </Form.Item>
                <Form.Item name="customer_name" hidden>
                  <Input />
                </Form.Item>
                <Form.Item name="customer_gst" hidden>
                  <Input />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">
                      Place
                    </span>
                  }
                  name="place"
                >
                  <Input
                    disabled
                    placeholder="Auto (Place)"
                    className="bg-gray-50! font-bold text-gray-900"
                    style={{
                      color: "#111827",
                      WebkitTextFillColor: "#111827",
                      fontWeight: 700,
                      height: "38px",
                      fontSize: "13px",
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={4}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">
                      Broker Name
                    </span>
                  }
                  name="broker_id"
                >
                  <Select
                    ref={brokerSelectRef}
                    placeholder="Select Broker"
                    showSearch
                    allowClear
                    // once the customer has broker history its own order rules (most repeated first);
                    // a customer without any keeps the usual per-browser "most used" order
                    frequentFirst={Object.keys(brokerUsage).length === 0}
                    optionFilterProp="children"
                    className="font-semibold"
                    style={{ height: "38px" }}
                    open={isDirect ? brokerOpen : undefined}
                    onDropdownVisibleChange={(o) => isDirect && setBrokerOpen(o)}
                    onSelect={() => {
                      if (isDirect) goLrNo();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && isDirect) {
                        e.preventDefault();
                        goLrNo();
                      }
                    }}
                    onChange={(val) => {
                      const bList =
                        availableBrokers.length > 0
                          ? availableBrokers
                          : brokers;
                      const b = bList.find(
                        (item) =>
                          String(item.id || item.broker_id || item.pk) ===
                          String(val)
                      );
                      if (b) {
                        form.setFieldsValue({
                          broker_name:
                            b.name || b.broker_name || b.full_name || "",
                        });
                      } else {
                        form.setFieldsValue({ broker_name: undefined });
                      }
                    }}
                  >
                    {brokerOptions.map((b, idx) => {
                      const bId = b.id || b.broker_id || b.pk || idx;
                      const bName =
                        b.name ||
                        b.broker_name ||
                        b.full_name ||
                        `Broker #${bId}`;
                      return (
                        <Option
                          key={bId}
                          value={bId}
                          // a broker this customer was invoiced through before carries the small star
                          className={
                            brokerUsage[String(bId)] !== undefined
                              ? "dms-frequent-option"
                              : undefined
                          }
                        >
                          {bName}
                        </Option>
                      );
                    })}
                  </Select>
                </Form.Item>
                <Form.Item name="broker_name" hidden>
                  <Input />
                </Form.Item>
              </Col>
            </Row>

            {/* ROW 2: Transport Name, LR No, LR Date, E-waybill No, E-waybill Date, E-Invoice No, E-Invoice Date, Payment Due Date */}
            <Row gutter={[12, 12]} style={{ marginTop: 6 }}>
              {/* With Flow: the transport follows the in-transit vehicle (Direct has it in row 1) */}
              {!isDirect && (
                <Col span={4}>
                  <Form.Item
                    label={
                      <span className="text-amber-700 font-semibold text-xs">
                        Transport Name
                      </span>
                    }
                    name="transport_name"
                  >
                    <Input
                      disabled
                      placeholder="Auto (Transport)"
                      className="bg-gray-50! font-bold text-gray-900"
                      style={{
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        fontWeight: 700,
                        height: "38px",
                        fontSize: "13px",
                      }}
                    />
                  </Form.Item>
                </Col>
              )}

              <Col span={isDirect ? 4 : 3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      LR No
                    </span>
                  }
                  name="lr_no"
                >
                  {isDirect ? (
                    <Input
                      ref={lrNoRef}
                      placeholder="Enter LR No"
                      className="font-semibold"
                      style={{ height: "38px", fontSize: "13px" }}
                      onFocus={(e) => {
                        // Tab selects the whole text; keep the plant's series and type after it
                        const el = e.target;
                        const end = el.value.length;
                        setTimeout(() => el.setSelectionRange?.(end, end), 0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          lrDateRef.current?.focus();
                        }
                      }}
                    />
                  ) : (
                    <Input
                      disabled
                      placeholder="Auto (LR No)"
                      className="bg-gray-50! font-bold text-gray-900"
                      style={{
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        fontWeight: 700,
                        height: "38px",
                        fontSize: "13px",
                      }}
                    />
                  )}
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      LR Date
                    </span>
                  }
                  name="lr_date"
                >
                  {isDirect ? (
                    <AppDatePicker
                      ref={lrDateRef}
                      className="w-full font-semibold"
                      style={{ height: "38px", fontSize: "13px" }}
                      disabledDate={(current) =>
                        createFinancialYearDisabledDate(selectedFY)(current)
                      }
                      onChange={() => {
                        // Invoice Date and E-waybill Date cannot be before the LR Date
                        form.validateFields(["invoice_date", "ewaybill_date"]).catch(() => {});
                      }}
                      onTabComplete={() => {
                        setTimeout(() => ewaybillNoRef.current?.focus(), 50);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          ewaybillNoRef.current?.focus();
                        }
                      }}
                    />
                  ) : (
                    <AppDatePicker
                      disabled
                      className="w-full font-bold"
                      style={{
                        color: "#111827",
                        WebkitTextFillColor: "#111827",
                        height: "38px",
                        fontSize: "13px",
                      }}
                    />
                  )}
                </Form.Item>
              </Col>

              <Col span={isDirect ? 4 : 3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      E-waybill No
                    </span>
                  }
                  name="ewaybill_no"
                  normalize={digitsOnly(12)}
                  rules={[
                    { pattern: /^\d{12}$/, message: "E-waybill No must be 12 digits" },
                  ]}
                >
                  <Input
                    ref={ewaybillNoRef}
                    placeholder="Enter E-waybill No"
                    className="font-semibold"
                    maxLength={12}
                    inputMode="numeric"
                    style={{ height: "38px", fontSize: "13px" }}
                    onChange={(e) => {
                      // the 12th digit is typed: on to E-waybill Date
                      if (e.target.value.replace(/\D/g, "").length >= 12) goTo(ewaybillDateRef);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        ewaybillDateRef.current?.focus();
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      E-waybill Date
                    </span>
                  }
                  name="ewaybill_date"
                  rules={[notBeforeLrDate("E-waybill Date")]}
                >
                  <AppDatePicker
                    ref={ewaybillDateRef}
                    className="w-full font-semibold"
                    style={{ height: "38px", fontSize: "13px" }}
                    disabledDate={(current) =>
                      createFinancialYearDisabledDate(selectedFY)(current)
                    }
                    onTabComplete={() => {
                      setTimeout(() => einvoiceNoRef.current?.focus(), 50);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        einvoiceNoRef.current?.focus();
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={isDirect ? 4 : 3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      E-Invoice No
                    </span>
                  }
                  name="einvoice_no"
                  normalize={digitsOnly(15)}
                  rules={[
                    { pattern: /^\d{15}$/, message: "E-Invoice No must be 15 digits" },
                  ]}
                >
                  <Input
                    ref={einvoiceNoRef}
                    placeholder="Enter E-Invoice No"
                    className="font-semibold"
                    maxLength={15}
                    inputMode="numeric"
                    style={{ height: "38px", fontSize: "13px" }}
                    onChange={(e) => {
                      // the 15th digit is typed: on to E-Invoice Date
                      if (e.target.value.replace(/\D/g, "").length >= 15) goTo(einvoiceDateRef);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        einvoiceDateRef.current?.focus();
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      E-Invoice Date
                    </span>
                  }
                  name="einvoice_date"
                >
                  <AppDatePicker
                    ref={einvoiceDateRef}
                    className="w-full font-semibold"
                    style={{ height: "38px", fontSize: "13px" }}
                    disabledDate={(current) =>
                      createFinancialYearDisabledDate(selectedFY)(current)
                    }
                    onTabComplete={() => setTimeout(goFirstItem, 50)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        goFirstItem();
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={isDirect ? 3 : 2}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      Due Date
                    </span>
                  }
                  name="payment_due_date"
                >
                  <AppDatePicker
                    ref={paymentDueDateRef}
                    className="w-full font-semibold"
                    style={{ height: "38px", fontSize: "13px" }}
                    disabledDate={(current) =>
                      createFinancialYearDisabledDate(selectedFY)(current)
                    }
                    onTabComplete={() => {
                      // Direct: the Item list is already open for row 1
                      if (isDirect) return goItem();
                      setTimeout(() => focusItemField(0, "qty"), 50);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (isDirect) goItem();
                        else focusItemField(0, "qty");
                      }
                    }}
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          {/* ITEMS TABLE CARD */}
          <Card
            size="small"
            style={{
              marginBottom: 16,
              border: "1px solid #FDE68A",
              overflowX: "auto",
            }}
            styles={{ body: { padding: "12px 16px" } }}
          >
            <div style={{ minWidth: 1550 }}>
              <div className="flex items-center justify-between mb-3">
                <h6 className="text-amber-800 font-bold m-0 text-sm tracking-wider uppercase">
                  Items Table
                </h6>
                <span className="text-xs text-gray-500 font-medium">
                  {isDirect
                    ? "Direct invoice: pick each item from the Item Master, then enter qty and rate. Use + to add another item."
                    : "Auto-populated from approved customer contracts. Edit invoice qty, rates or remove rows as needed."}
                </span>
              </div>

              {/* TABLE HEADER - 16 columns without Net Wt (Kg) & Gr Wt (Kg) (14 for a Direct invoice) */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: gridTemplate,
                  gap: "8px",
                  alignItems: "center",
                  paddingBottom: "8px",
                  marginBottom: "8px",
                  fontWeight: "bold",
                  fontSize: "13px",
                  color: "#92400E",
                  borderBottom: "2px solid #FDE68A",
                }}
              >
                <div className="text-left">Item Name</div>
                {!isDirect && <div className="text-center">Souda No</div>}
                {!isDirect && <div className="text-center">Contract Qty</div>}
                <div className="text-center">Invoice Qty</div>
                <div className="text-center">Free Qty</div>
                <div className="text-center">Unit</div>
                <div className="text-center">Rate (₹)</div>
                <div className="text-center">GST %</div>
                <div className="text-center">Disc. %</div>
                <div className="text-center">Disc. Amt</div>
                <div className="text-center">Taxable Amt</div>
                <div className="text-center">SGST</div>
                <div className="text-center">CGST</div>
                <div className="text-center">IGST</div>
                <div className="text-center">Total Amount (₹)</div>
                <div className="text-center">Action</div>
              </div>

              {/* ITEMS FORM LIST */}
              <Form.List name="items">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((field) => (
                      <div
                        key={field.key}
                        style={{
                          display: "grid",
                          gridTemplateColumns: gridTemplate,
                          gap: "8px",
                          alignItems: "center",
                          marginBottom: "8px",
                        }}
                      >
                        {/* 1. Item Name Dropdown */}
                        {/* Tab on the waiting blank row (its Item list open, nothing picked) skips the row and goes on to the
                            Despatch / Ship To section. It is caught here, in the capture phase, because the list itself would
                            take the Tab as "pick the highlighted item" before the Select's own onKeyDown ever runs. */}
                        <div
                          onKeyDownCapture={(e) => {
                            if (e.key === "Tab" && !e.shiftKey && isWaitingBlankRow(field.name)) {
                              e.preventDefault();
                              e.stopPropagation();
                              goDispatchSection();
                            }
                          }}
                        >
                          <Form.Item
                            name={[field.name, "item_name"]}
                            style={{ marginBottom: 0 }}
                            rules={[
                              ({ getFieldValue }) => ({
                                required: rowNeeded(getFieldValue, field.name),
                                message: "Select Item",
                              }),
                            ]}
                          >
                            <Select
                              ref={(el) =>
                                (itemSelectRefs.current[field.name] = el)
                              }
                              placeholder="Select Item"
                              showSearch
                              optionFilterProp="children"
                              className="w-full font-bold"
                              style={{ height: "36px" }}
                              open={isDirect ? itemOpenIdx === field.name : undefined}
                              onOpenChange={(o) => {
                                if (isDirect) setItemOpenIdx(o ? field.name : null);
                              }}
                              onChange={(val) => {
                                if (isDirect) {
                                  handleDirectItemSelect(field.name, val);
                                } else {
                                  handleItemSelect(field.name, val);
                                }
                                setTimeout(
                                  () => focusItemField(field.name, "qty"),
                                  50
                                );
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  // Direct: Enter on the waiting blank row (list closed, nothing picked) leaves the items
                                  if (itemOpenIdx !== field.name && isWaitingBlankRow(field.name)) {
                                    goDispatchSection();
                                    return;
                                  }
                                  focusItemField(field.name, "qty");
                                }
                              }}
                            >
                              {isDirect
                                ? productList.map((p, idx) => {
                                    const pName = p.name || p.product_name || "";
                                    if (!pName) return null;
                                    return (
                                      <Option
                                        key={p.id || `${pName}-${idx}`}
                                        value={pName}
                                      >
                                        {pName}
                                      </Option>
                                    );
                                  })
                                : contractItems.map((ci) => {
                                    const keyVal =
                                      ci.sale_contract_item_id ||
                                      ci.id ||
                                      ci.product_id ||
                                      ci.souda_no;
                                    return (
                                      <Option key={keyVal} value={keyVal}>
                                        {ci.item_name || ci.product_name} -{" "}
                                        {ci.souda_no || "Contract"} (₹{ci.rate})
                                      </Option>
                                    );
                                  })}
                            </Select>
                          </Form.Item>
                          <Form.Item
                            name={[field.name, "sale_contract_id"]}
                            hidden
                          >
                            <Input />
                          </Form.Item>
                          <Form.Item
                            name={[field.name, "sale_contract_uuid"]}
                            hidden
                          >
                            <Input />
                          </Form.Item>
                          <Form.Item
                            name={[field.name, "sale_contract_item_id"]}
                            hidden
                          >
                            <Input />
                          </Form.Item>
                          <Form.Item name={[field.name, "product_id"]} hidden>
                            <Input />
                          </Form.Item>
                          <Form.Item name={[field.name, "product_name"]} hidden>
                            <Input />
                          </Form.Item>
                          {/* Hidden weights to compute footer tonnage */}
                          <Form.Item name={[field.name, "net_weight_kg"]} hidden>
                            <Input />
                          </Form.Item>
                          <Form.Item
                            name={[field.name, "gross_weight_kg"]}
                            hidden
                          >
                            <Input />
                          </Form.Item>
                        </div>

                        {/* 2. Souda No (not used by a Direct invoice) */}
                        {!isDirect && (
                          <div>
                            <Form.Item
                              name={[field.name, "souda_no"]}
                              style={{ marginBottom: 0 }}
                            >
                              <Input
                                disabled
                                className="w-full bg-gray-50! text-center font-bold text-gray-900"
                                style={{
                                  color: "#111827",
                                  WebkitTextFillColor: "#111827",
                                  fontWeight: 700,
                                  height: "36px",
                                  fontSize: "13px",
                                }}
                              />
                            </Form.Item>
                          </div>
                        )}

                        {/* 3. Contract Qty (not used by a Direct invoice) */}
                        {!isDirect && (
                          <div>
                            <Form.Item
                              name={[field.name, "actual_qty"]}
                              style={{ marginBottom: 0 }}
                            >
                              <InputNumber
                                disabled
                                precision={2}
                                className="w-full bg-amber-50! font-bold text-center text-amber-950 border-amber-200!"
                                style={{
                                  color: "#78350F",
                                  WebkitTextFillColor: "#78350F",
                                  fontWeight: 700,
                                  height: "36px",
                                  fontSize: "13px",
                                }}
                              />
                            </Form.Item>
                          </div>
                        )}

                        {/* 4. Invoice Qty */}
                        <div>
                          <Form.Item
                            name={[field.name, "qty"]}
                            style={{ marginBottom: 0 }}
                            rules={[
                              ({ getFieldValue }) => ({
                                required: rowNeeded(getFieldValue, field.name),
                                message: "Required",
                              }),
                              // Direct, new invoice: more than the Physical Stock is refused
                              ({ getFieldValue }) => ({
                                validator: () => {
                                  const msg = rowStockError(getFieldValue, field.name);
                                  return msg ? Promise.reject(new Error(msg)) : Promise.resolve();
                                },
                              }),
                            ]}
                          >
                            <InputNumber
                              ref={(el) =>
                                (itemQtyRefs.current[field.name] = el)
                              }
                              min={0.001}
                              precision={2}
                              className="w-full border-amber-400! font-bold text-center text-gray-900"
                              placeholder="Qty"
                              style={{ height: "36px", fontSize: "13px" }}
                              onFocus={(e) =>
                                setTimeout(() => e.target.select(), 0)
                              }
                              onChange={() => {
                                handleItemFieldChange(field.name);
                                checkStockQty();
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  focusItemField(field.name, "free_qty");
                                }
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 5. Free Qty */}
                        <div>
                          <Form.Item
                            name={[field.name, "free_qty"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              ref={(el) =>
                                (itemFreeQtyRefs.current[field.name] = el)
                              }
                              min={0}
                              precision={2}
                              className="w-full text-center font-semibold"
                              placeholder="0"
                              style={{ height: "36px", fontSize: "13px" }}
                              onFocus={(e) =>
                                setTimeout(() => e.target.select(), 0)
                              }
                              onChange={() => handleItemFieldChange(field.name)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  // The customer has sale contracts for this item: the Rate list opens to pick from
                                  if (isDirect && ratesForRow(field.name).length > 0) {
                                    setOpenRateIdx(field.name);
                                  }
                                  focusItemField(field.name, "rate");
                                }
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 6. Unit */}
                        <div>
                          <Form.Item
                            name={[field.name, "unit"]}
                            style={{ marginBottom: 0 }}
                          >
                            <Input
                              disabled
                              className="w-full bg-gray-50! text-center px-1 font-bold text-gray-900"
                              style={{
                                color: "#111827",
                                WebkitTextFillColor: "#111827",
                                fontWeight: 700,
                                height: "36px",
                                fontSize: "13px",
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 7. Rate (Direct: the chosen customer's sale contract rates for this item can be picked) */}
                        <div>
                          <Form.Item
                            noStyle
                            shouldUpdate={(prev, cur) =>
                              prev.items?.[field.name]?.product_id !==
                                cur.items?.[field.name]?.product_id ||
                              prev.items?.[field.name]?.item_name !==
                                cur.items?.[field.name]?.item_name
                            }
                          >
                            {() => {
                              const contractRates = isDirect
                                ? ratesForRow(field.name)
                                : [];
                              return (
                                <Form.Item
                                  name={[field.name, "rate"]}
                                  style={{ marginBottom: 0 }}
                                  rules={[
                                    ({ getFieldValue }) => ({
                                      required: rowNeeded(getFieldValue, field.name),
                                      message: "Rate",
                                    }),
                                  ]}
                                  // The row keeps the rate (a number), the list works with the contract: the option shown as
                                  // picked is the contract this row's rate came from, and a click hands over that rate.
                                  getValueProps={(rate) => {
                                    const pickedId = form.getFieldValue(["items", field.name, "rate_contract_item"]);
                                    const picked = pickedId
                                      ? contractRates.find((c) => saleRateOptionId(c) === String(pickedId))
                                      : null;
                                    // null (not undefined) when there is no rate: an undefined value makes the Select keep the
                                    // clicked option by itself, and an expired contract's rate would show up in the box
                                    return { value: picked ? saleRateOptionId(picked) : (rate ?? null) };
                                  }}
                                  // an expired contract gives nothing: the row keeps the rate it had (pickContractRate shows the message)
                                  getValueFromEvent={(val, option) =>
                                    option?.data?.is_expired
                                      ? form.getFieldValue(["items", field.name, "rate"])
                                      : option?.data
                                        ? contractTaxableRate(option.data)
                                        : val
                                  }
                                >
                                  {contractRates.length ? (
                                    <Select
                                      ref={(el) =>
                                        (itemRateRefs.current[field.name] = el)
                                      }
                                      open={openRateIdx === field.name}
                                      onOpenChange={(o) => {
                                        // a click on an expired contract keeps the list open, to pick another contract
                                        if (!o && Date.now() - expiredPickAtRef.current < 400) return;
                                        setOpenRateIdx(o ? field.name : null);
                                      }}
                                      placeholder="Select Rate"
                                      frequentFirst={false} // oldest contract first
                                      className="w-full font-bold"
                                      style={{ height: "36px", fontSize: "13px" }}
                                      optionLabelProp="label"
                                      // a saved rate that is not in the list still shows, with 2 decimals
                                      labelRender={({ label, value }) =>
                                        label ??
                                        (value === undefined || value === null || value === ""
                                          ? null
                                          : `₹${Number(value).toFixed(2)}`)
                                      }
                                      popupMatchSelectWidth={false}
                                      dropdownStyle={{ minWidth: 820, borderRadius: 8, padding: 4 }}
                                      onChange={(val, option) =>
                                        pickContractRate(field.name, option?.data)
                                      }
                                      popupRender={(menu) => (
                                        <div data-testid="contract-rates">
                                          <div
                                            style={{
                                              display: "grid",
                                              gridTemplateColumns: "2fr 1fr 0.9fr 0.8fr 0.9fr 0.9fr 1fr 1fr",
                                              gap: 8,
                                              padding: "8px 12px",
                                              background: "#FEF3C7",
                                              fontWeight: "bold",
                                              fontSize: 12,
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
                                            <span>Contract Rate</span>
                                            <span>Rate</span>
                                          </div>
                                          {menu}
                                          {ratesForRow(field.name).some((r) => r.is_expired) && (
                                            <div
                                              style={{
                                                padding: "6px 12px",
                                                fontSize: 11,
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
                                      {contractRates.map((ci) => (
                                        <Option
                                          key={saleRateOptionId(ci)}
                                          value={saleRateOptionId(ci)}
                                          label={`₹${contractTaxableRate(ci).toFixed(2)}`}
                                          data={ci}
                                          className={
                                            ci.is_expired
                                              ? "contract-rate-row rate-option-expired"
                                              : "contract-rate-row"
                                          }
                                          title={
                                            ci.is_expired
                                              ? `Contract expired${ci.valid_till ? ` on ${ci.valid_till}` : ""}`
                                              : undefined
                                          }
                                        >
                                          <div
                                            style={{
                                              display: "grid",
                                              gridTemplateColumns: "2fr 1fr 0.9fr 0.8fr 0.9fr 0.9fr 1fr 1fr",
                                              gap: 8,
                                              fontSize: 12,
                                            }}
                                          >
                                            <span className="font-semibold text-amber-900">
                                              {ci.souda_no || "-"}
                                              {ci.status && ci.status !== "Approved" && ci.status !== "Expired" ? (
                                                <span className="text-gray-400 font-normal">
                                                  {" "}({ci.status})
                                                </span>
                                              ) : null}
                                              {ci.is_expired ? (
                                                <span className="rate-expired-tag">Expired</span>
                                              ) : null}
                                            </span>
                                            <span>{ci.souda_date || "-"}</span>
                                            <span>{ci.souda_qty ?? ci.qty}</span>
                                            <span>{ci.used_qty ?? "-"}</span>
                                            <span className="font-semibold text-orange-700">
                                              {ci.balance_qty ?? ci.qty}
                                            </span>
                                            <span>{ci.unit || "-"}</span>
                                            <span className="font-bold text-green-700">
                                              ₹{Number(ci.rate || 0).toFixed(2)}
                                            </span>
                                            <span className="font-bold text-blue-700">
                                              ₹{contractTaxableRate(ci).toFixed(2)}
                                            </span>
                                          </div>
                                        </Option>
                                      ))}
                                    </Select>
                                  ) : (
                                    <InputNumber
                                      ref={(el) =>
                                        (itemRateRefs.current[field.name] = el)
                                      }
                                      min={0}
                                      precision={2}
                                      className="w-full text-center font-bold"
                                      placeholder="Rate"
                                      style={{ height: "36px", fontSize: "13px" }}
                                      onFocus={(e) =>
                                        setTimeout(() => e.target.select(), 0)
                                      }
                                      onChange={() => handleItemFieldChange(field.name)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          if (
                                            Number(
                                              form.getFieldValue(["items", field.name, "rate"]),
                                            ) > 0
                                          ) {
                                            addBlankItemRow(field.name);
                                          }
                                          focusItemField(
                                            field.name,
                                            "discount_percent"
                                          );
                                        }
                                      }}
                                    />
                                  )}
                                </Form.Item>
                              );
                            }}
                          </Form.Item>
                        </div>

                        {/* 8. GST % */}
                        <div>
                          <Form.Item
                            name={[field.name, "gst_percent"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              disabled
                              controls={false}
                              className="w-full bg-gray-50! text-center p-0 font-bold text-gray-900"
                              style={{
                                color: "#111827",
                                WebkitTextFillColor: "#111827",
                                fontWeight: 700,
                                height: "36px",
                                fontSize: "13px",
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 9. Disc. % */}
                        <div>
                          <Form.Item
                            name={[field.name, "discount_percent"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              ref={(el) =>
                                (itemDiscPercentRefs.current[field.name] = el)
                              }
                              min={0}
                              max={100}
                              step={0.1}
                              precision={2}
                              className="w-full text-center font-semibold"
                              placeholder="0%"
                              style={{ height: "36px", fontSize: "13px" }}
                              onFocus={(e) =>
                                setTimeout(() => e.target.select(), 0)
                              }
                              onChange={() => handleItemFieldChange(field.name)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  const allItems =
                                    form.getFieldValue("items") || [];
                                  if (field.name < allItems.length - 1) {
                                    // Direct: the blank row that opened after the rate starts at its Item list
                                    if (isDirect && !allItems[field.name + 1]?.item_name) {
                                      focusItemField(field.name + 1, "item_name");
                                      setItemOpenIdx(field.name + 1);
                                    } else {
                                      focusItemField(field.name + 1, "qty");
                                    }
                                  } else if (isDirect) {
                                    goDispatchFrom();
                                  } else {
                                    dispatchFromRef.current?.focus();
                                  }
                                }
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 10. Disc. Amt */}
                        <div>
                          <Form.Item
                            name={[field.name, "discount_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              disabled
                              precision={2}
                              className="w-full bg-gray-50! text-center text-gray-800 font-semibold"
                              placeholder="0.00"
                              style={{ height: "36px", fontSize: "13px" }}
                            />
                          </Form.Item>
                        </div>

                        {/* 11. Taxable Amt */}
                        <div>
                          <Form.Item
                            name={[field.name, "taxable_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              disabled
                              className="w-full bg-gray-50! text-center font-bold text-gray-900"
                              precision={2}
                              style={{
                                width: "100%",
                                color: "#111827",
                                WebkitTextFillColor: "#111827",
                                fontWeight: 700,
                                height: "36px",
                                fontSize: "13px",
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 12. SGST */}
                        <div>
                          <Form.Item
                            name={[field.name, "sgst_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            {/* editable: the item total, the totals row and the grand total follow what is typed */}
                            <InputNumber
                              min={0}
                              controls={false}
                              tabIndex={-1}
                              className="w-full text-center px-1 font-semibold border-amber-300!"
                              precision={2}
                              placeholder="0.00"
                              style={{ height: "36px", fontSize: "13px" }}
                              onChange={(val) =>
                                handleTaxChange(field.name, "sgst_amount", val)
                              }
                            />
                          </Form.Item>
                        </div>

                        {/* 13. CGST */}
                        <div>
                          <Form.Item
                            name={[field.name, "cgst_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            {/* editable: the item total, the totals row and the grand total follow what is typed */}
                            <InputNumber
                              min={0}
                              controls={false}
                              tabIndex={-1}
                              className="w-full text-center px-1 font-semibold border-amber-300!"
                              precision={2}
                              placeholder="0.00"
                              style={{ height: "36px", fontSize: "13px" }}
                              onChange={(val) =>
                                handleTaxChange(field.name, "cgst_amount", val)
                              }
                            />
                          </Form.Item>
                        </div>

                        {/* 14. IGST */}
                        <div>
                          <Form.Item
                            name={[field.name, "igst_amount"]}
                            style={{ marginBottom: 0 }}
                          >
                            {/* editable: the item total, the totals row and the grand total follow what is typed */}
                            <InputNumber
                              min={0}
                              controls={false}
                              tabIndex={-1}
                              className="w-full text-center px-1 font-semibold border-amber-300!"
                              precision={2}
                              placeholder="0.00"
                              style={{ height: "36px", fontSize: "13px" }}
                              onChange={(val) =>
                                handleTaxChange(field.name, "igst_amount", val)
                              }
                            />
                          </Form.Item>
                        </div>

                        {/* 15. Total Amount */}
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
                                fontWeight: 800,
                                fontSize: "14px",
                                height: "36px",
                              }}
                            />
                          </Form.Item>
                        </div>

                        {/* 16. Actions (Add / Remove) */}
                        <div className="text-center flex justify-center items-center gap-1">
                          <Tooltip title="Add Row">
                            <Button
                              type="text"
                              size="middle"
                              icon={
                                <PlusOutlined
                                  style={{
                                    color: "#d97706",
                                    fontWeight: "bold",
                                    fontSize: "15px",
                                  }}
                                />
                              }
                              onClick={() => {
                                if (isDirect) {
                                  // a blank row is already waiting at the end: go to it instead of adding another
                                  const rows = form.getFieldValue("items") || [];
                                  const waiting = rows.length > 1 && !rows[rows.length - 1]?.item_name;
                                  if (!waiting) add(blankItemRow());
                                  // the row starts at its Item list
                                  const target = waiting ? rows.length - 1 : fields.length;
                                  setTimeout(() => {
                                    focusItemField(target, "item_name");
                                    setItemOpenIdx(target);
                                  }, 60);
                                  return;
                                }
                                add({
                                  actual_qty: 0,
                                  qty: 1,
                                  free_qty: 0,
                                  rate: 0,
                                  discount_percent: 0,
                                  discount_amount: 0,
                                  taxable_amount: 0,
                                  sgst_amount: 0,
                                  cgst_amount: 0,
                                  igst_amount: 0,
                                  total_amount: 0,
                                  net_weight_kg: 0,
                                  gross_weight_kg: 0,
                                });
                              }}
                            />
                          </Tooltip>
                          <Tooltip title="Remove Row">
                            <Button
                              type="text"
                              danger
                              size="middle"
                              icon={
                                <DeleteOutlined style={{ fontSize: "15px" }} />
                              }
                              onClick={() => {
                                if (fields.length > 1) {
                                  remove(field.name);
                                  setTimeout(() => recalculateAllTotals(), 50);
                                }
                              }}
                              disabled={fields.length <= 1}
                            />
                          </Tooltip>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </Form.List>

              {/* TABLE "TOTAL" ROW - 16 columns aligned perfectly */}
              <Divider style={{ margin: "12px 0 8px 0" }} />
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: gridTemplate,
                  gap: "8px",
                  alignItems: "center",
                }}
              >
                {/* 1. Item Name / Total Label */}
                <div className="flex items-center h-[36px]">
                  <span className="font-extrabold text-amber-950 text-sm tracking-wide">
                    Total:
                  </span>
                </div>

                {/* 2. Souda Spacer */}
                {!isDirect && (
                  <div className="flex items-center justify-center text-gray-400 font-bold">
                    -
                  </div>
                )}

                {/* 3. Contract Qty Spacer */}
                {!isDirect && (
                  <div className="flex items-center justify-center text-gray-400 font-bold">
                    -
                  </div>
                )}

                {/* 4. Total Invoice Qty */}
                <div>
                  <Form.Item name="total_qty" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      precision={2}
                      className="w-full bg-amber-50! font-bold text-center text-amber-950 border-amber-300!"
                      style={{
                        width: "100%",
                        color: "#78350F",
                        WebkitTextFillColor: "#78350F",
                        fontWeight: 700,
                        fontSize: "13px",
                        height: "36px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 5. Total Free Qty */}
                <div>
                  <Form.Item name="total_free_qty" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      precision={2}
                      className="w-full bg-amber-50! font-bold text-center text-amber-950 border-amber-300!"
                      style={{
                        width: "100%",
                        color: "#78350F",
                        WebkitTextFillColor: "#78350F",
                        fontWeight: 700,
                        fontSize: "13px",
                        height: "36px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 6. Unit Spacer */}
                <div className="flex items-center justify-center text-gray-400 font-bold">
                  -
                </div>

                {/* 7. Rate Spacer */}
                <div className="flex items-center justify-center text-gray-400 font-bold">
                  -
                </div>

                {/* 8. GST Spacer */}
                <div className="flex items-center justify-center text-gray-400 font-bold">
                  -
                </div>

                {/* 9. Disc % Spacer */}
                <div className="flex items-center justify-center text-gray-400 font-bold">
                  -
                </div>

                {/* 10. Total Disc Amt */}
                <div>
                  <Form.Item
                    name="total_discount_amount"
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      disabled
                      precision={2}
                      className="w-full bg-amber-50! font-bold text-center text-amber-950 border-amber-300!"
                      placeholder="0.00"
                      style={{
                        width: "100%",
                        color: "#78350F",
                        WebkitTextFillColor: "#78350F",
                        fontWeight: 700,
                        fontSize: "13px",
                        height: "36px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 11. Total Taxable Amount */}
                <div>
                  <Form.Item
                    name="total_taxable_amount"
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      disabled
                      precision={2}
                      className="w-full bg-amber-50! font-bold text-center text-amber-950 border-amber-300!"
                      style={{
                        width: "100%",
                        color: "#78350F",
                        WebkitTextFillColor: "#78350F",
                        fontWeight: 700,
                        fontSize: "13px",
                        height: "36px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 12. Total SGST */}
                <div>
                  <Form.Item name="total_sgst" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      precision={2}
                      className="w-full bg-amber-50! font-bold text-center text-amber-950 border-amber-300!"
                      placeholder="0.00"
                      style={{
                        width: "100%",
                        color: "#78350F",
                        WebkitTextFillColor: "#78350F",
                        fontWeight: 700,
                        fontSize: "13px",
                        height: "36px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 13. Total CGST */}
                <div>
                  <Form.Item name="total_cgst" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      precision={2}
                      className="w-full bg-amber-50! font-bold text-center text-amber-950 border-amber-300!"
                      placeholder="0.00"
                      style={{
                        width: "100%",
                        color: "#78350F",
                        WebkitTextFillColor: "#78350F",
                        fontWeight: 700,
                        fontSize: "13px",
                        height: "36px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 14. Total IGST */}
                <div>
                  <Form.Item name="total_igst" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      precision={2}
                      className="w-full bg-amber-50! font-bold text-center text-amber-950 border-amber-300!"
                      placeholder="0.00"
                      style={{
                        width: "100%",
                        color: "#78350F",
                        WebkitTextFillColor: "#78350F",
                        fontWeight: 700,
                        fontSize: "13px",
                        height: "36px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 15. Total Amount */}
                <div>
                  <Form.Item name="total_amount" style={{ marginBottom: 0 }}>
                    <InputNumber
                      disabled
                      precision={2}
                      className="w-full bg-amber-100! font-black text-amber-950 text-center border-2 border-amber-400!"
                      style={{
                        width: "100%",
                        color: "#78350F",
                        WebkitTextFillColor: "#78350F",
                        fontWeight: 800,
                        fontSize: "14px",
                        height: "36px",
                      }}
                    />
                  </Form.Item>
                </div>

                {/* 16. Action Spacer */}
                <div></div>
              </div>
            </div>
          </Card>

          {/* BOTTOM SUMMARY CARD (FOOTER - WEIGHTS, SHIPMENT & GRAND TOTAL) */}
          <Card
            size="small"
            style={{ border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "14px 18px" } }}
          >
            <Row gutter={[14, 14]} align="middle">
              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">
                      Total Gr. Wt.(Ton)
                    </span>
                  }
                  name="total_gross_weight_ton"
                >
                  <InputNumber
                    disabled
                    precision={3}
                    placeholder="0.000"
                    className="w-full bg-gray-50! font-bold text-gray-900"
                    style={{
                      color: "#111827",
                      WebkitTextFillColor: "#111827",
                      fontWeight: 700,
                      height: "38px",
                      fontSize: "13px",
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">
                      Total Net Wt. (Ton)
                    </span>
                  }
                  name="total_net_weight_ton"
                >
                  <InputNumber
                    disabled
                    precision={3}
                    placeholder="0.000"
                    className="w-full bg-gray-50! font-bold text-gray-900"
                    style={{
                      color: "#111827",
                      WebkitTextFillColor: "#111827",
                      fontWeight: 700,
                      height: "38px",
                      fontSize: "13px",
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      Despatch From
                    </span>
                  }
                  name="dispatch_from"
                >
                  {isDirect ? (
                    <Select
                      ref={dispatchFromRef}
                      showSearch
                      allowClear
                      placeholder="Select Despatch From"
                      className="font-semibold"
                      style={{ height: "38px" }}
                      options={dispatchFromOptions.map((v) => ({ value: v, label: v }))}
                      open={dispatchFromOpen}
                      onOpenChange={setDispatchFromOpen}
                      onChange={(v) => {
                        handleDispatchFromChange(v);
                        if (v) goShipTo();
                      }}
                    />
                  ) : (
                    <Input
                      ref={dispatchFromRef}
                      placeholder="Origin location"
                      className="font-semibold"
                      style={{ height: "38px", fontSize: "13px" }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          shipToRef.current?.focus();
                        }
                      }}
                    />
                  )}
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">
                      Ship To <span className="text-red-500">*</span>
                    </span>
                  }
                  name="ship_to"
                  rules={[
                    { required: true, whitespace: true, message: "Ship To is mandatory" },
                  ]}
                >
                  {isDirect ? (
                    <Select
                      ref={shipToRef}
                      showSearch
                      allowClear
                      placeholder="Select Ship To"
                      className="font-semibold"
                      style={{ height: "38px" }}
                      options={dispatchToOptions.map((v) => ({ value: v, label: v }))}
                      notFoundContent="No route for this Despatch From in the Distance Master"
                      open={shipToOpen}
                      onOpenChange={setShipToOpen}
                      onChange={(v) => {
                        handleShipToChange(v);
                        if (v) goDistance();
                      }}
                    />
                  ) : (
                    <Input
                      ref={shipToRef}
                      placeholder="Destination city"
                      className="font-semibold"
                      style={{ height: "38px", fontSize: "13px" }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          distanceKmRef.current?.focus();
                        }
                      }}
                    />
                  )}
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-800 font-bold text-xs">
                      Distance (KM) <span className="text-red-500">*</span>
                    </span>
                  }
                  name="distance_km"
                  rules={[
                    { required: true, message: "Distance (KM) is mandatory" },
                  ]}
                >
                  <InputNumber
                    ref={distanceKmRef}
                    placeholder={isDirect ? "Auto (Distance Master)" : "Enter Distance (KM)"}
                    className="w-full font-semibold border-amber-300!"
                    min={0}
                    style={{ height: "38px", fontSize: "13px" }}
                    onFocus={(e) => setTimeout(() => e.target.select(), 0)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        roundOffRef.current?.focus();
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      E-Invoice Upload
                    </span>
                  }
                >
                  <Upload
                    beforeUpload={(file) => {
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
                      className="w-full border-amber-300! font-semibold"
                      style={{ height: "38px", fontSize: "13px" }}
                    >
                      {editingDocUrl && !fileList.length
                        ? "Change PDF"
                        : "Upload"}
                    </Button>
                  </Upload>
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700 font-semibold text-xs">
                      Round up
                    </span>
                  }
                  name="round_off_amount"
                >
                  <InputNumber
                    ref={roundOffRef}
                    readOnly
                    controls={false}
                    className="w-full bg-gray-50! font-semibold border-amber-300!"
                    precision={2}
                    placeholder="0.00"
                    style={{ height: "38px", fontSize: "13px" }}
                    onFocus={(e) => setTimeout(() => e.target.select(), 0)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSubmit();
                      }
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-950 font-extrabold text-xs tracking-wide">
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
                      fontWeight: 900,
                      fontSize: "17px",
                      height: "40px",
                    }}
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>
        </Form>
      </Modal>

      {/* VIEW DETAILS MODAL */}
      <Modal
        title={
          <div className="flex items-center justify-between pr-6">
            <span className="text-amber-800 text-xl font-bold">
              Sale Invoice Details:{" "}
              {viewRecord?.sale_invoice_number || viewRecord?.invoice_no}
            </span>
            <Tag color="orange" className="text-xs font-bold px-2 py-0.5">
              CREDIT INVOICE
            </Tag>
          </div>
        }
        open={viewModalOpen}
        onCancel={() => setViewModalOpen(false)}
        footer={[
          <Button
            key="print"
            icon={<PrinterOutlined />}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
            onClick={() => handlePrint(viewRecord)}
          >
            Print / PDF
          </Button>,
          <Button
            key="close"
            type="primary"
            onClick={() => setViewModalOpen(false)}
            className="bg-amber-500! hover:bg-amber-600! border-none!"
          >
            Close
          </Button>,
        ]}
        width="85vw"
        style={{ maxWidth: 1200, top: 20 }}
        destroyOnClose
      >
        {viewRecord && (
          <div className="space-y-4">
            {/* TOP HEADER GRID */}
            <Card size="small" className="bg-amber-50/40 border-amber-200">
              <Row gutter={[16, 12]}>
                <Col span={6}>
                  <Text type="secondary">Customer Business Name:</Text>
                  <div className="font-bold text-amber-950 text-sm">
                    {viewRecord.customer_name || "-"}
                  </div>
                  {viewRecord.customer_gst && (
                    <div className="text-xs text-gray-500 font-mono">
                      GST: {viewRecord.customer_gst}
                    </div>
                  )}
                </Col>
                <Col span={6}>
                  <Text type="secondary">Invoice Date & No:</Text>
                  <div className="font-bold text-gray-900">
                    {viewRecord.sale_invoice_number || viewRecord.invoice_no} (
                    {fmtDate(viewRecord.invoice_date)})
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">Plant:</Text>
                  <div className="font-semibold">
                    {viewRecord.plant_name || "-"}
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">Broker:</Text>
                  <div className="font-semibold">
                    {viewRecord.broker_name || "-"}
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">Vehicle No:</Text>
                  <div className="font-semibold text-gray-900">
                    {viewRecord.vehicle_no ||
                      viewRecord.vehicle_number ||
                      "-"}
                  </div>
                </Col>

                <Col span={6}>
                  <Text type="secondary">Transport Name:</Text>
                  <div className="font-semibold">
                    {viewRecord.transport_name || "-"}
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">LR No & Date:</Text>
                  <div className="font-semibold">
                    {viewRecord.lr_no || "-"} ({fmtDate(viewRecord.lr_date)})
                  </div>
                </Col>
                <Col span={5}>
                  <Text type="secondary">E-waybill No & Date:</Text>
                  <div className="font-semibold">
                    {viewRecord.ewaybill_no || "-"}{" "}
                    {viewRecord.ewaybill_date
                      ? `(${fmtDate(viewRecord.ewaybill_date)})`
                      : ""}
                  </div>
                </Col>
                <Col span={5}>
                  <Text type="secondary">E-Invoice No & Date:</Text>
                  <div className="font-semibold">
                    {viewRecord.einvoice_no || "-"}{" "}
                    {viewRecord.einvoice_date
                      ? `(${fmtDate(viewRecord.einvoice_date)})`
                      : ""}
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">Payment Due Date:</Text>
                  <div className="font-semibold text-amber-900">
                    {fmtDate(viewRecord.payment_due_date)}
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">Despatch / Ship To:</Text>
                  <div className="font-semibold">
                    {viewRecord.dispatch_from || "-"} ➔{" "}
                    {viewRecord.ship_to || viewRecord.place || "-"}
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">Distance:</Text>
                  <div className="font-semibold">
                    {viewRecord.distance_km
                      ? `${viewRecord.distance_km} KM`
                      : "-"}
                  </div>
                </Col>
              </Row>
            </Card>

            {/* ITEMS TABLE */}
            <h5 className="text-amber-800 font-bold mb-2">Invoice Items</h5>
            <Table
              dataSource={viewRecord.items || []}
              rowKey={(r, i) => r.id || i}
              pagination={false}
              size="small"
              className="border border-amber-100"
              columns={[
                { title: "Item Name", dataIndex: "item_name" },
                { title: "Souda No", dataIndex: "souda_no" },
                {
                  title: "Qty",
                  dataIndex: "qty",
                  render: (val, r) => `${val} ${r.unit || ""}`,
                },
                {
                  title: "Free Qty",
                  dataIndex: "free_qty",
                  render: (val) => val || "0",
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
                  title: "Disc %",
                  dataIndex: "discount_percent",
                  render: (val) => `${val || 0}%`,
                },
                {
                  title: "Taxable Amt",
                  dataIndex: "taxable_amount",
                  render: (val) => `₹${Number(val || 0).toFixed(2)}`,
                },
                {
                  title: "SGST",
                  dataIndex: "sgst_amount",
                  render: (val) =>
                    Number(val) > 0 ? `₹${Number(val).toFixed(2)}` : "-",
                },
                {
                  title: "CGST",
                  dataIndex: "cgst_amount",
                  render: (val) =>
                    Number(val) > 0 ? `₹${Number(val).toFixed(2)}` : "-",
                },
                {
                  title: "IGST",
                  dataIndex: "igst_amount",
                  render: (val) =>
                    Number(val) > 0 ? `₹${Number(val).toFixed(2)}` : "-",
                },
                {
                  title: "Total Amount",
                  dataIndex: "total_amount",
                  render: (val) => (
                    <span className="font-bold text-amber-950">
                      ₹{Number(val || 0).toFixed(2)}
                    </span>
                  ),
                },
              ]}
            />

            {/* TOTALS & SUMMARY */}
            <Card size="small" className="bg-amber-50/60 border-amber-200">
              <Row gutter={16} align="middle">
                <Col span={4}>
                  <Text type="secondary">Total Qty:</Text>
                  <div className="font-bold text-base">
                    {viewRecord.total_qty || 0}
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">Total Gr. Wt:</Text>
                  <div className="font-bold text-base">
                    {viewRecord.total_gross_weight_ton ||
                      viewRecord.gross_weight ||
                      "-"}{" "}
                    Ton
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">Total Net Wt:</Text>
                  <div className="font-bold text-base">
                    {viewRecord.total_net_weight_ton ||
                      viewRecord.net_weight ||
                      "-"}{" "}
                    Ton
                  </div>
                </Col>
                <Col span={4}>
                  <Text type="secondary">Round Off:</Text>
                  <div className="font-bold text-base">
                    ₹{Number(viewRecord.round_off_amount || 0).toFixed(2)}
                  </div>
                </Col>
                <Col span={8} className="text-right">
                  <Text type="secondary">Grand Total:</Text>
                  <div className="font-extrabold text-2xl text-amber-900">
                    ₹
                    {Number(viewRecord.grand_total || 0).toLocaleString(
                      "en-IN",
                      { minimumFractionDigits: 2 }
                    )}
                  </div>
                </Col>
              </Row>
            </Card>

            {/* DOCUMENT LINK */}
            {(viewRecord.einvoice_pdf || viewRecord.invoice_copy_url) && (
              <div className="p-2.5 bg-gray-50 rounded border flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FilePdfOutlined className="text-red-500 text-lg" />
                  <span className="font-semibold text-gray-800 text-xs">
                    Uploaded E-Invoice Copy:
                  </span>
                </div>
                <a
                  href={viewRecord.einvoice_pdf || viewRecord.invoice_copy_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 font-bold hover:underline text-xs"
                >
                  View / Download Document
                </a>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
