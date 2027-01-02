// SalesSouda.jsx
import React, { useState, useEffect, useMemo, useRef } from "react";
import useSessionStore from "../../../../../store/sessionStore";
import {
  createFinancialYearDisabledDate,
  useSelectedFinancialYear,
} from "../../../../../utils/financialYearValidation";
import { exportToExcel } from "../../../../../utils/exportToExcel";

import {
  Table,
  Input,
  Button,
  Modal,
  Form,
  Select,
  Alert,
  InputNumber,
  DatePicker,
  Row,
  Col,
  Divider,
  Card,
  message,
  Popconfirm,
  Space,
  Tooltip,
} from "antd";
import {
  SearchOutlined,
  PlusOutlined,
  DownloadOutlined,
  EyeOutlined,
  EditOutlined,
  FilterOutlined,
  DeleteOutlined,
} from "@ant-design/icons";

import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";

dayjs.extend(customParseFormat);
import {
  getCustomers,
  createsalesContract,
  getproductbyVendor,
  getVendors,
  getCompanies,
  getProductsByCompany,
  getSalescontractGroups,
  approvedSalesContract,
  getCustomersByOrganisation,
  getSalesContractById,
  updateSalesContract,
  getAllBrokerName,
  getAllPlantsName,
  getProductByplant,
  deleteSalesContract,
  getAllPassingWeight,
} from "../../../../../api/sales";
import { getAdminCustomerDetails } from "../../../../../api/customer";
import AppDatePicker from "../../../../../components/AppDatePicker";

/** trimmed/embedded seed data (same as you provided) */
const salesSoudaJSONModified2 = {
  statusOptions: ["Pending", "Approved", "Rejected"],

  typeOptions: ["Retail", "Wholesale"],

  locationOptions: ["Warehouse A", "Warehouse B", "Warehouse C"],

  depoOptions: ["Depo A", "Depo B", "Depo C"],

  billTypeOptions: ["Tax Invoice", "Retail Invoice"],

  billModeOptions: ["Credit", "Cash"],

  transporterOptions: ["Blue Transport", "Green Express", "Fast Logistics"],
};

// Item rate supplied by the product master (GST-inclusive, same basis as the contract rate).
// Returns 0 when the product has no rate, which switches the row to manual contract-rate entry.
const getProductItemRate = (product) =>
  Number(
    product?.item_rate ?? product?.itemRate ?? product?.default_rate ?? 0,
  ) || 0;

/**
 * Item grid — every item row, its header and the Gross Total row share these columns so they
 * line up and always stay on ONE line. Item Name takes all the remaining width; every other
 * column is fixed so nothing can wrap or squeeze it.
 * Order (grid lines 1-16): Item | Qty | Free Qty | Unit | Gross Wt | GST % | Item Rate |
 * Discount | Premium | Contract Rate | Rate | Amount | GST Amt | Ro. Off | Total | Remove
 */
const ITEM_GRID_COLUMNS = [
  "minmax(200px, 1fr)", // Item Name
  "64px", // Quantity
  "60px", // Free Qty
  "84px", // Unit
  "66px", // Gross wt
  "54px", // GST %
  "80px", // Item Rate
  "72px", // Discount
  "72px", // Premium
  "94px", // Contract Rate
  "90px", // Rate
  "102px", // Amount
  "94px", // GST Amount
  "64px", // Ro. Off
  "106px", // Total Amount
  "36px", // Remove
].join(" ");

const itemGridStyle = {
  display: "grid",
  gridTemplateColumns: ITEM_GRID_COLUMNS,
  columnGap: 4,
  alignItems: "start",
};

// Gross Total cells sit under the item column they total (CSS grid lines are 1-based).
const SUMMARY_GRID_COLUMN = {
  qty: "2 / span 2", // Quantity + Free Qty
  weight: "5 / span 2", // Gross wt + GST %
  amount: "12", // Amount
  gst: "13", // GST Amount
  gross: "15", // Total Amount
};

// Min width the modal form needs so the one-line grid never overflows its card;
// narrower screens scroll sideways instead of wrapping.
const ITEM_FORM_MIN_WIDTH = 1430;

export default function SalesSouda() {
  // true while the contract list is being fetched (starts true so the table never flashes "No data")
  const [loading, setLoading] = useState(true);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  // true when the edit window was opened with the Approve button of a Pending contract
  const [isApproving, setIsApproving] = useState(false);
  // Approve button: the Status list (Pending / Approved / Rejected) of the edit window is opened for the user
  const [editStatusOpen, setEditStatusOpen] = useState(false);
  const editStatusRef = useRef(null);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [brokers, setBrokers] = useState([]);
  const [plants, setPlants] = useState([]);
  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [selectedCustomerMobile, setSelectedCustomerMobile] = useState("");
  // const [vendorItems, setVendorItems] = useState([]);
  const [vendorProductsMap, setVendorProductsMap] = useState({});
  const [addForm] = Form.useForm();
  const [editForm] = Form.useForm();
  const [viewForm] = Form.useForm();
  const [allSalesGroups, setAllSalesGroups] = useState([]);
  const [searchText, setSearchText] = useState("");
  // All / Used / Unused: a contract is Used when no quantity is left on any of its items
  const [usageFilter, setUsageFilter] = useState("all");
  // the seed object has no initialData: start with an empty list (the rows are filtered on every render)
  const [data, setData] = useState(salesSoudaJSONModified2.initialData || []);
  const [selectedPlantId, setSelectedPlantId] = useState(null);
  const { currentOrgId } = useSessionStore.getState();
  const selectedFY = useSelectedFinancialYear();
  const plantRef = useRef(null);
  const brokerRef = useRef(null);
  const grossWeightRef = useRef(null);
  const itemRefs = useRef({});
  const contractDateRef = useRef(null);
  const validFromRef = useRef();
  const validToRef = useRef();

  useEffect(() => {
    // the opened Status list can be used with the arrow keys + Enter at once
    if (editStatusOpen) editStatusRef.current?.focus();
  }, [editStatusOpen]);

  const editPlantRef = useRef(null);
  const editBrokerRef = useRef(null);
  const editGrossWeightRef = useRef(null);
  const editContractDateRef = useRef(null);
  const editValidFromRef = useRef(null);
  const editValidToRef = useRef(null);
  const [plantDropdownOpen, setPlantDropdownOpen] = useState(false);
  const [brokerDropdownOpen, setBrokerDropdownOpen] = useState(false);
  const [addItemDropdownIndex, setAddItemDropdownIndex] = useState(null);
  const [editItemDropdownIndex, setEditItemDropdownIndex] = useState(null);
  const [grossWeightDropdownOpen, setGrossWeightDropdownOpen] = useState(false);
  const [editGrossWeightDropdownOpen, setEditGrossWeightDropdownOpen] =
    useState(false);
  const [editPlantDropdownOpen, setEditPlantDropdownOpen] = useState(false);

  const [editBrokerDropdownOpen, setEditBrokerDropdownOpen] = useState(false);

  const qtyRefs = useRef({});
  const contractRateRefs = useRef({});
  const discountRefs = useRef({});
  const premiumRefs = useRef({});
  const [extendForm] = Form.useForm();

  const [isExtendModalOpen, setIsExtendModalOpen] = useState(false);

  const [selectedContract, setSelectedContract] = useState(null);
  const [passingWeights, setPassingWeights] = useState([]);
  // Draft functions
  // date helper
  const parseApiDate = (value) => {
    if (!value) return null;

    let d = dayjs(value, "DD-MM-YYYY", true);

    if (d.isValid()) return d;

    d = dayjs(value, "YYYY-MM-DD", true);

    if (d.isValid()) return d;

    d = dayjs(value);

    return d.isValid() ? d : null;
  };
  const renderDate = (value) => {
    const date = parseApiDate(value);
    return date ? date.format("DD-MM-YYYY") : "-";
  };

  const getRowClassName = (record) => {
    const today = dayjs().startOf("day");

    const from = parseApiDate(record.startDate)?.startOf("day");
    const to = parseApiDate(record.endDate)?.startOf("day");

    if (!from || !to) return "";

    if (today.isBefore(from)) return "contract-future";

    if (today.isAfter(to)) return "contract-expired";

    return "contract-active";
  };
  // Auto-save on form changes

  // get the all customer data
  useEffect(() => {
    const fetchCustomers = async () => {
      try {
        const res = await getCustomersByOrganisation();
        // assume response = [{ id, name }]
        console.log("Fetched customers:", res);
        setCustomers(res || []);
      } catch (err) {
        console.error("Failed to fetch customers", err);
      }
    };

    fetchCustomers();
  }, []);
  // GET ALL THE PASSING WEIGHT DATA
  useEffect(() => {
    const fetchPassingWeights = async () => {
      try {
        const res = await getAllPassingWeight();

        const list = res?.data || res || [];

        // API returns values like "27 TON" / "22 TON" — extract numeric part
        const uniqueWeights = [
          ...new Set(
            list
              .map((item) => {
                if (item === null || item === undefined || item === "")
                  return null;
                const match = String(item).match(/[\d.]+/);
                if (!match) return null;
                const num = Number(match[0]);
                return Number.isNaN(num) ? null : String(num);
              })
              .filter(Boolean),
          ),
        ].sort((a, b) => Number(a) - Number(b));

        setPassingWeights(uniqueWeights);
      } catch (error) {
        console.error("Failed to fetch passing weights:", error);
        setPassingWeights([]);
      }
    };

    fetchPassingWeights();
  }, []);
  useEffect(() => {
    const fetchBrokerDetails = async () => {
      try {
        const res = await getAllBrokerName();
        console.log("Fetched Brokers:", res);
        setBrokers(res || []);
      } catch (err) {
        console.log("Failed to fetch brokers", err);
      }
    };

    fetchBrokerDetails();
  }, []);
  useEffect(() => {
    const fetchPlantDetails = async () => {
      try {
        const res = await getAllPlantsName();
        console.log("Fetched Plants:", res);
        setPlants(res || []);
      } catch (err) {
        console.log("Failed to fetch plants", err);
      }
    };

    fetchPlantDetails();
  }, []);
  // get all product by vendor id
  useEffect(() => {
    if (!selectedVendorId) return;

    const fetchVendorProducts = async () => {
      try {
        const res = await getProductsByCompany(selectedVendorId);
        // assume res = [{ id, name, code }]
        setVendorItems(res || []);
      } catch (err) {
        console.error("Failed to fetch vendor products", err);
      }
    };

    fetchVendorProducts();
  }, [selectedVendorId]);

  // get all vendors
  useEffect(() => {
    const fetchVendors = async () => {
      try {
        const res = await getCompanies();
        // expected: [{ id, name }]
        console.log("Fetched vendors:", res);
        setVendors(res || []);
      } catch (err) {
        console.error("Failed to fetch vendors", err);
      }
    };

    fetchVendors();
  }, []);
  // fetch all sales contract groups
  // Add this useEffect to fetch existing contracts on mount
  useEffect(() => {
    fetchSalesContracts();
  }, []);

  //delete function
  const handleDelete = async (record) => {
    try {
      await deleteSalesContract(record.key);

      setData((prev) => prev.filter((item) => item.key !== record.key));

      message.success("Sales Contract deleted successfully");
    } catch (error) {
      console.error("Delete Error:", error);

      message.error(
        error?.response?.data?.message || "Failed to delete Sales Contract",
      );
    }
  };
  // Helper to map contract API response → form values (reuse in both openView & openEdit)
  //
  const mapContractToForm = (contract) => {
    const calculatedTotalQty = (contract.items || []).reduce(
      (sum, item) =>
        sum + Number(item.net_qty || 0) + Number(item.free_qty || 0),
      0,
    );

    const calculatedTotalWeightTon = (contract.items || []).reduce(
      (sum, item) => sum + Number(item.total_net_wt_in_ton || 0),
      0,
    );
    return {
      key: contract.sale_contract_id,
      saleContractNumber: contract.sale_contract_number,
      customer: contract.customer_business_name,
      customerId: contract.customer_business_id || contract.customer_id,
      customerEmail: contract.customer_email,
      customerMobile: contract.customer_mobile,
      customerAddress: contract.location || "",

      status: contract.status,

      // ✅ NEW: map location, plant, broker
      location: contract.location || "",
      plantId: contract.plant_id || "",
      plantName: contract.plant_name || "",
      brokerId: contract.broker_id || "direct",
      brokerName: contract.broker_name || "Direct",

      soudaDate: parseApiDate(contract.created_date),
      startDate: parseApiDate(contract.from_date),
      endDate: parseApiDate(contract.to_date),
      contratGrossWeight:
        contract.contrat_gross_weight !== null &&
        contract.contrat_gross_weight !== undefined
          ? String(contract.contrat_gross_weight)
          : "loose",
      items: (contract.items || []).map((it, idx) => ({
        lineKey: it.id || idx + 1,
        vendorId: it.company_group_id,
        vendorName: it.company_group_name,
        item: it.product?.product_id,
        itemName: it.product?.product_name,
        itemCode: it.hsn_code,
        uom: it.uom?.unit_name || "",

        qty: Number(it.net_qty || 0),
        freeQty: Number(it.free_qty || 0),
        totalQty: Number(it.gross_qty || 0),

        // ✅ NEW: correct field mappings
        contractRate: Number(it.contract_rate || it.contractRate || 0),
        itemRate: Number(it.item_rate ?? it.itemRate ?? 0),
        discount: Number(it.discount || 0),
        premium: Number(it.premium || 0),
        rate: Number(it.mrp || 0),
        weightTon: Number(it.total_net_wt_in_ton || it.totalnetWtinTon || 0),
        gstPercent: Number(
          it.product?.gst_percentage || it.gst_percentage || 0,
        ),
        gstAmount: Number(it.gst_amount || it.gstAmount || 0),
        amount: Number(it.line_total || 0), // ex-GST amount
        roundOff: Number(it.roundoff || 0),
        totalAmount: Number(it.gross_amount || it.GrossAmount || 0), // total inc GST

        discountPercent: Number(it.discount_percent || 0),
        discountAmt: Number(it.discount_amount || 0),
        grossWt: Number(it.gross_weight || 0),
      })),

      orderTaxAndTotals: {
        sgstPercent: Number(contract.sgst || 0),
        cgstPercent: Number(contract.cgst || 0),
        igstPercent: Number(contract.igst || 0),
        tcsAmt: Number(contract.tcs_amount || 0),

        // ✅ NEW: correct summary field mappings
        totalGST: Number(
          contract.total_gst_amount || contract.totalGSTAmount || 0,
        ),
        grossAmountTotal: Number(
          contract.total_amount || contract.totalAmount || 0,
        ),
        grandTotal: Number(
          contract.grand_total || contract.totalGrossAmount || 0,
        ),
      },

      orderTotals: {
        totalQty: Number(contract.total_qty) || calculatedTotalQty,

        totalWeightTon:
          Number(contract.total_net_weight) || calculatedTotalWeightTon,

        totalAmount: Number(contract.total_amount || contract.totalAmount || 0),

        totalGSTAmount: Number(
          contract.total_gst_amount || contract.totalGSTAmount || 0,
        ),

        grossAmount: Number(
          contract.grand_total || contract.totalGrossAmount || 0,
        ),
      },
    };
  };
  const extractContractNumber = (str) => {
    if (!str) return 0;
    const match = String(str).match(/(\d+)(?!.*\d)/);
    return match ? parseInt(match[1], 10) : 0;
  };

  const fetchSalesContracts = async () => {
    setLoading(true);
    try {
      const res = await getSalescontractGroups(); // or whatever API fetches all contracts
      console.log("Fetched sales contracts:", res);

      // Map the API response to table format
      const mappedData = (res || []).map((contract) => ({
        key: contract.sale_contract_id,
        saleContractNumber: contract.sale_contract_number,
        customerId: contract.customer_business_id || contract.customer_id,
        customer: contract.customer_business_name,
        customerEmail: contract.customer_email, // Map email
        customerMobile: contract.customer_mobile, // Map mobile
        plantName: contract.plant_name,
        contractDate: contract.created_date,
        brokerName: contract.broker_name || "Direct",
        location: contract.location,
        quantity: (contract.items || []).reduce(
          (sum, item) => sum + Number(item.gross_qty || 0),
          0,
        ),

        grossWeightTon: (contract.items || []).reduce(
          (sum, item) => sum + Number(item.total_net_wt_in_ton || 0),
          0,
        ),
        startDate: contract.from_date,
        endDate: contract.to_date,
        extended_upto: contract.extended_upto,
        status: contract.status,
        items: contract.items,
        grandTotal: contract.grand_total,
        sgst: contract.sgst,
        cgst: contract.cgst,
        igst: contract.igst,
        tcs_amount: contract.tcs_amount,
        usageStatus: contract.usage_status,
        usedQty: Number(contract.used_qty || 0),
        remainingQty: Number(contract.remaining_qty || 0),
      }));

      // Sort descending by contract number's trailing digits (e.g. 002 on top, 001 on bottom)
      mappedData.sort((a, b) => {
        const numA = extractContractNumber(a.saleContractNumber);
        const numB = extractContractNumber(b.saleContractNumber);
        if (numA !== numB) return numB - numA;
        return String(b.saleContractNumber || "").localeCompare(String(a.saleContractNumber || ""));
      });

      setData(mappedData);
    } catch (err) {
      console.error("Failed to fetch sales contracts", err);
    } finally {
      setLoading(false);
    }
  };
  // payload for create sales contract
  const buildCreateContractPayload = (values) => {
    const round2 = (value) => Number(Number(value || 0).toFixed(2));
    const items = (values.items || [])
      .filter(
        (it) =>
          it?.item &&
          Number(it?.qty || 0) > 0 &&
          Number(it?.contractRate || 0) > 0,
      )
      .map((it) => {
        const netQty = Number(it.qty || 0);
        const freeQty = Number(it.freeQty || 0);
        const grossQty = netQty + freeQty;
        const mrp = Number(it.rate || 0);
        const contractRate = Number(it.contractRate || 0);
        const discountPercent = Number(it.discountPercent || 0);
        const grossAmount = netQty * mrp;
        const discountAmount = (grossAmount * discountPercent) / 100;

        return {
          company_group_id: it.vendorId,
          product_id: it.item,
          uom: it.uom ? it.uom.toLowerCase() : null,
          net_qty: netQty,
          gross_qty: grossQty,
          free_qty: freeQty,
          mrp,
          contract_rate: contractRate, // ✅ was missing
          item_rate: round2(it.itemRate),
          discount: round2(it.discount),
          premium: round2(it.premium),
          gst_percentage: Number(it.gstPercent || 0),
          discount_percent: discountPercent,
          discount_amount: Number(discountAmount.toFixed(2)),
          line_total: round2(grossAmount - discountAmount),
          gst_amount: round2(it.gstAmount),
          gross_amount: round2(it.totalAmount),
          roundoff: round2(it.roundOff),
          total_net_wt_in_ton: round2(it.weightTon),
        };
      });

    return {
      organisation: currentOrgId,
      customer_id: values.customerId,
      location: values.customerAddress || null, // ✅ NEW
      plant_id: values.plantId || null, // ✅ NEW
      broker_id: values.brokerId || null,
      broker_name: values.brokerId ? values.brokerName?.label || null : null,
      contrat_gross_weight:
        values.contratGrossWeight === "loose"
          ? null
          : Number(String(values.contratGrossWeight).match(/[\d.]+/)?.[0]),
      created_date: values.soudaDate
        ? dayjs(values.soudaDate).format("YYYY-MM-DD")
        : null,
      from_date: values.startDate
        ? dayjs(values.startDate).format("YYYY-MM-DD")
        : null,
      to_date: values.endDate
        ? dayjs(values.endDate).format("YYYY-MM-DD")
        : null,
      customer_mobile: selectedCustomerMobile || values.customerMobile || "",
      customer_email: values.customerEmail || "",
      narration: "Admin created contract",
      sgst: Number(values.orderTaxAndTotals?.sgstPercent || 0),
      cgst: Number(values.orderTaxAndTotals?.cgstPercent || 0),
      igst: Number(values.orderTaxAndTotals?.igstPercent || 0),
      tcs_amount: Number(values.orderTaxAndTotals?.tcsAmt || 0),
      cash_discount: 0,

      total_qty: Number(values.orderTotals.totalQty),

      total_net_weight: round2(values.orderTotals.totalWeightTon),

      total_amount: round2(values.orderTotals.totalAmount),

      total_gst_amount: round2(values.orderTotals.totalGSTAmount),

      grand_total: round2(values.orderTotals.grossAmount),

      round_off_amount: round2(
        (values.items || []).reduce(
          (sum, it) => sum + Number(it.roundOff || 0),
          0,
        ),
      ),

      items,
    };
  };

  // search: only the rows shown change, the list itself is kept (a backspace brings the rows back)
  const handleSearch = (value) => setSearchText(value);

  // the rows shown: the search together with the Used / Unused / All filter
  const visibleData = useMemo(() => {
    const text = searchText.trim().toLowerCase();
    return data.filter((row) => {
      if (usageFilter === "used" && row.usageStatus !== "Used") return false;
      if (usageFilter === "unused" && row.usageStatus === "Used") return false; // a contract just made has no usage yet: Unused
      return !text || JSON.stringify(row).toLowerCase().includes(text);
    });
  }, [data, searchText, usageFilter]);
  const handleExport = () => {
    const exportData = [];

    visibleData.forEach((contract) => {
      // Map through items to create a detailed row for each product
      if (contract.items && contract.items.length > 0) {
        contract.items.forEach((item, index) => {
          exportData.push({
            // --- Header Details ---
            "Contract No": contract.saleContractNumber || "N/A",
            Customer: contract.customer || "N/A",
            "Customer Email": contract.customerEmail || "-",
            "Customer Mobile": contract.customerMobile || "-",
            Status: contract.status || "Pending",
            "Start Date": contract.startDate
              ? dayjs(contract.startDate).format("DD-MM-YYYY")
              : "-",
            "End Date": contract.endDate
              ? dayjs(contract.endDate).format("DD-MM-YYYY")
              : "-",

            // --- Item Details ---
            "Item No": index + 1,
            "Vendor/Company": item.vendor_name || item.vendorName || "-",
            "Product Name":
              item.product?.product_name ||
              item.product_name ||
              item.itemName ||
              "-",
            "HSN Code": item.hsn_code || item.itemCode || "-",
            UOM: item.uom?.unit_name || item.uom || "-",
            "Net Qty": item.net_qty || item.qty || 0,
            "Free Qty": item.free_qty || item.freeQty || 0,
            "Gross Qty": item.gross_qty || item.totalQty || 0,
            "Rate (₹)": item.mrp || item.rate || 0,
            "Discount %": item.discount_percent || item.discountPercent || 0,
            "Discount Amt (₹)": item.discount_amount || item.discountAmt || 0,
            "Line Total (₹)": item.line_total || item.grossAmount || 0,

            // --- Tax & Grand Totals ---
            // --- Inside handleExport ---
            "SGST %":
              contract.sgst || contract.orderTaxAndTotals?.sgstPercent || 0,
            "CGST %":
              contract.cgst || contract.orderTaxAndTotals?.cgstPercent || 0,
            "IGST %":
              contract.igst || contract.orderTaxAndTotals?.igstPercent || 0,
            "TCS Amt (₹)":
              contract.tcs_amount || contract.orderTaxAndTotals?.tcsAmt || 0,
            "Grand Total (₹)": contract.grandTotal || 0,
          });
        });
      }
    });

    // Call the utility
    exportToExcel(
      exportData,
      `Sales_Contract_Report_${dayjs().format("YYYY-MM-DD")}`,
    );
  };

  // validation
  const validateContractGrossWeight = (contractGrossWeight, totalWeightTon) => {
    // Nothing selected
    if (
      contractGrossWeight === undefined ||
      contractGrossWeight === null ||
      contractGrossWeight === ""
    ) {
      return {
        valid: false,
        message: "Please select Passing Weight.",
      };
    }

    // Loose = no weight restriction
    if (String(contractGrossWeight).toLowerCase() === "loose") {
      return {
        valid: true,
        message: "",
      };
    }

    const selectedWeight = Number(
      String(contractGrossWeight).match(/[\d.]+/)?.[0],
    );
    const actualWeight = Number(totalWeightTon || 0);

    if (Number.isNaN(selectedWeight) || selectedWeight <= 0) {
      return {
        valid: false,
        message: "Invalid Passing Weight.",
      };
    }

    // Maximum allowed = selected weight + 5%
    const maxAllowedWeight = selectedWeight * 1.05;

    if (actualWeight < selectedWeight) {
      return {
        valid: false,
        message: `Passing Weight cannot be less than ${selectedWeight.toFixed(
          3,
        )} Ton. Current Gross Weight is ${actualWeight.toFixed(3)} Ton.`,
      };
    }

    if (actualWeight > maxAllowedWeight) {
      return {
        valid: false,
        message: `Passing Weight cannot exceed ${maxAllowedWeight.toFixed(
          3,
        )} Ton (5% tolerance). Current Gross Weight is ${actualWeight.toFixed(
          3,
        )} Ton.`,
      };
    }

    return {
      valid: true,
      message: "",
    };
  };
  // compute per-item + order totals
  const computeFromFormValues = (values) => {
    const items = (values.items || []).map((it, idx) => ({
      ...it,
      lineKey: it.lineKey || idx + 1,
    }));

    // Read directly from what recalculateRow already set on each item
    const qtyTotal = items.reduce((s, it) => s + Number(it.qty || 0), 0);
    const freeQtyTotal = items.reduce(
      (s, it) => s + Number(it.freeQty || 0),
      0,
    );
    const totalQty = qtyTotal + freeQtyTotal;

    const totalWeightTon = items.reduce(
      (s, it) => s + Number(it.weightTon || 0),
      0,
    );
    const totalAmount = items.reduce((s, it) => s + Number(it.amount || 0), 0); // ex-GST amount
    const totalGSTAmount = items.reduce(
      (s, it) => s + Number(it.gstAmount || 0),
      0,
    ); // GST portion
    const grossAmountTotal = items.reduce(
      (s, it) => s + Number(it.totalAmount || 0),
      0,
    ); // amount + gst

    const sgstPercent = Number(values.orderTaxAndTotals?.sgstPercent || 0);
    const cgstPercent = Number(values.orderTaxAndTotals?.cgstPercent || 0);
    const igstPercent = Number(values.orderTaxAndTotals?.igstPercent || 0);
    const tcsAmt = Number(values.orderTaxAndTotals?.tcsAmt || 0);

    // Grand total = sum of all item totals + TCS
    const grandTotal = grossAmountTotal + tcsAmt;

    return {
      items,
      orderTaxAndTotals: {
        sgstPercent,
        cgstPercent,
        igstPercent,
        tcsAmt,
        grossAmountTotal,
        totalGST: totalGSTAmount,
        grandTotal,
      },
      orderTotals: {
        qtyTotal,
        freeQtyTotal,
        totalQty,
        totalWeightTon,
        totalAmount, // ← ex-GST sum
        totalGSTAmount, // ← GST sum
        grossAmount: grossAmountTotal, // ← grand total of items
      },
    };
  };
  // Add these functions before the return statement
  const mapApiRecordToForm = (record) => {
    return {
      saleContractNumber: record.saleContractNumber,
      customer: record.customer_name,
      customerEmail: record.customerEmail,
      status: record.status,
      location: record.location, // 👈 add karo
      brokerName: record.broker_name || "Direct", // 👈 add karo
      soudaDate: record.created_date ? dayjs(record.created_date) : undefined,
      startDate: record.startDate ? dayjs(record.startDate) : undefined,
      endDate: record.endDate ? dayjs(record.endDate) : undefined,

      items: (record.items || []).map((it, idx) => ({
        lineKey: it.id || idx + 1,

        vendorId: it.vendor_id,
        vendorName: it.vendor_name,

        item: it.product?.product_id || it.product_id,
        itemName: it.product?.product_name || it.product_name,

        uom: it.uom?.unit_name || "",
        qty: Number(it.net_qty),
        freeQty: Number(it.free_qty),
        totalQty: Number(it.gross_qty),

        rate: Number(it.mrp),
        discountPercent: Number(it.discount_percent),
        discountAmt: Number(it.discount_amount),

        grossAmount: Number(it.line_total),
        grossWt: 0,
        totalGrossWt: 0,
      })),

      orderTaxAndTotals: {
        sgstPercent: Number(record.sgst),
        cgstPercent: Number(record.cgst),
        igstPercent: Number(record.igst),
        tcsAmt: Number(record.tcs_amount),

        grossAmountTotal: Number(record.total_amount),
        discountTotal: Number(
          (record.items || []).reduce(
            (s, i) => s + Number(i.discount_amount || 0),
            0,
          ),
        ),
        totalGST:
          Number(record.sgst) + Number(record.cgst) + Number(record.igst),

        grandTotal: Number(record.grand_total),
      },
    };
  };

  const openView = async (record) => {
    try {
      const contract = await getSalesContractById(record.key);
      const mapped = mapContractToForm(contract);
      setSelectedRecord(mapped);
      viewForm.setFieldsValue(mapped);
      setIsViewModalOpen(true);
    } catch (err) {
      console.error("Failed to fetch contract details", err);
    }
  };
  const openEdit = async (record, { approving = false } = {}) => {
    try {
      const contract = await getSalesContractById(record.key);

      const mapped = mapContractToForm(contract);
      if (!mapped.saleContractNumber && record?.saleContractNumber) {
        mapped.saleContractNumber = record.saleContractNumber;
      }

      // Load products for selected plant
      if (contract.plant_id) {
        const products = await getProductByplant(contract.plant_id);

        setSelectedPlantId(contract.plant_id);

        setVendorProductsMap({
          [contract.plant_id]: Array.isArray(products) ? products : [],
        });
      }

      setSelectedRecord(mapped);

      // Approve button: only a contract that is still Pending is put up for approval - its Status is already
      // Approved, the user checks the contract and saves it (or picks Rejected / keeps Pending)
      const putUnderApproval = approving && contract.status === "Pending";
      editForm.setFieldsValue(
        putUnderApproval ? { ...mapped, status: "Approved" } : mapped,
      );
      setIsApproving(putUnderApproval);

      setIsEditModalOpen(true);
    } catch (err) {
      console.error("Failed to fetch contract details", err);
    }
  };

  const openExtendModal = (record) => {
    console.log("Extend clicked", record);

    setSelectedContract(record);

    extendForm.resetFields();

    setIsExtendModalOpen(true);
  };
  // Approve button: opens the edit window (Status already Approved, its list open). The contract is approved only
  // when the user saves it, closing the window leaves it Pending.
  const handleApprove = (record) => openEdit(record, { approving: true });
  const handleCancel = async (record) => {
    await updateSalesContract(record.key, {
      status: "Cancelled",
    });

    message.success("Cancelled");

    fetchSalesContracts();
  };
  const handleExtendSubmit = async (values) => {
    await updateSalesContract(selectedContract.key, {
      extended_upto: dayjs(values.extended_upto).format("YYYY-MM-DD"),

      // status: "Approved",
    });

    message.success("Extended");

    setIsExtendModalOpen(false);

    fetchSalesContracts();
  };
  // reusalbe data format
  const parseShortDate = (value) => {
    if (!value || value.length !== 6) return null;

    const day = value.substring(0, 2);
    const month = value.substring(2, 4);
    const year = `20${value.substring(4, 6)}`;

    return dayjs(`${day}-${month}-${year}`, "DD-MM-YYYY");
  };
  // table columns: replace deliveryDate / company with startDate / endDate
  const columns = [
    {
      title: (
        <span className="text-amber-700 font-semibold">Contract Date</span>
      ),
      dataIndex: "contractDate",
      width: 80,
      render: (date) => <span>{renderDate(date)}</span>,
    },
    // 🆕 Contract Number
    {
      title: <span className="text-amber-700 font-semibold">Contract No</span>,
      dataIndex: "saleContractNumber",
      width: 80,
      sorter: (a, b) => {
        const numA = extractContractNumber(a.saleContractNumber);
        const numB = extractContractNumber(b.saleContractNumber);
        return numA - numB;
      },
      defaultSortOrder: "descend",
      render: (text) => <span> {text || "-"}</span>,
    },

    {
      title: <span className="text-amber-700 font-semibold">Plant Name</span>,
      dataIndex: "plantName",
      width: 80,
      render: (text) => <span>{text || "-"}</span>,
    },
    {
      title: <span className="text-amber-700 font-semibold">Broker Name</span>,
      dataIndex: "brokerName",
      width: 130,
      ellipsis: true,
      // the broker's business name, in full
      render: (text) => (
        <span className="whitespace-nowrap" title={text || ""}>
          {text || "-"}
        </span>
      ),
    },
    {
      title: <span className="text-amber-700 font-semibold">Customer</span>,
      dataIndex: "customer",
      width: 140,
      ellipsis: true,
      render: (text) => (
        <span className="whitespace-nowrap" title={text || ""}>
          {text || "-"}
        </span>
      ),
    },
    {
      title: <span className="text-amber-700 font-semibold">Place</span>,
      dataIndex: "location",
      width: 80,
      render: (text) => <span>{text || "-"}</span>,
    },
    {
      title: <span className="text-amber-700 font-semibold">QTY</span>,
      dataIndex: "quantity",
      width: 60,
      render: (value) => <span>{Number(value || 0)}</span>,
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Gross Wt.(Ton)</span>
      ),
      dataIndex: "grossWeightTon",
      width: 60,
      render: (value) => <span>{Number(value || 0).toFixed(3)}</span>,
    },
    {
      title: <span className="text-amber-700 font-semibold">Valid From</span>,
      dataIndex: "startDate",
      width: 80,
      render: (date) => <span>{renderDate(date)}</span>,
    },
    {
      title: <span className="text-amber-700 font-semibold">Valid To</span>,
      dataIndex: "endDate",
      width: 80,
      render: (date) => <span>{renderDate(date)}</span>,
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Extended Up To</span>
      ),
      dataIndex: "extended_upto",
      width: 75,
      render: (value) => <span>{value ? renderDate(value) : "-"}</span>,
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Balance Qnty.</span>
      ),
      // dataIndex: "customer",
      width: 70,
      // render: (text) => <span className="text-amber-800">{text || "-"}</span>,
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Balance Weight</span>
      ),
      // dataIndex: "customer",
      width: 70,
      // render: (text) => <span className="text-amber-800">{text || "-"}</span>,
    },
    // {
    //   title: <span className="text-amber-700 font-semibold">Items</span>,
    //   dataIndex: "items",
    //   width: 100,
    //   render: (items = []) => (
    //     <span className="text-amber-800">
    //       {items.length
    //         ? items
    //             .map((i) => i.product?.product_name || i.product_name)
    //             .join(" • ")
    //         : "-"}
    //     </span>
    //   ),
    // },

    {
      title: <span className="text-amber-700 font-semibold">Status</span>,
      dataIndex: "status",
      width: 85,
      render: (status) => {
        let colorClass = "";

        if (status === "Approved") {
          colorClass = "bg-green-100 text-green-700";
        } else if (status === "Pending") {
          colorClass = "bg-yellow-100 text-yellow-700";
        } else if (status === "Rejected") {
          colorClass = "bg-red-100 text-red-700";
        } else {
          colorClass = "bg-gray-100 text-gray-700";
        }

        return (
          <span
            className={`px-3 py-1 rounded-full font-semibold ${colorClass}`}
          >
            {status}
          </span>
        );
      },
    },
    {
      title: (
        <span
          style={{
            whiteSpace: "nowrap",
          }}
          className="text-amber-700 font-semibold"
        >
          Button
        </span>
      ),
      width: 100,
      align: "center",
      render: (_, record) => {
        if (record.status === "Pending") {
          return (
            <Button
              type="primary"
              size="small"
              onClick={() => handleApprove(record)}
              className="bg-green-500! hover:bg-amber-600! border-none!"
            >
              Approve
            </Button>
          );
        }

        if (record.status === "Expired") {
          return (
            <Space>
              <Button
                type="primary"
                size="small"
                onClick={() => openExtendModal(record)}
                className="bg-amber-500! hover:bg-amber-600! border-none!"
              >
                Extend
              </Button>

              <Button danger size="small" onClick={() => handleCancel(record)}>
                Cancel
              </Button>
            </Space>
          );
        }

        return "-";
      },
    },
    // {
    //   title: <span className="text-amber-700 font-semibold">Total (₹)</span>,
    //   dataIndex: "grandTotal",
    //   width: 130,
    //   render: (amt) => (
    //     <span className="text-amber-800 font-semibold">
    //       {amt !== undefined && amt !== null
    //         ? `₹ ${Number(amt).toFixed(2)}`
    //         : "-"}
    //     </span>
    //   ),
    // },

    {
      title: <span className="text-amber-700 font-semibold">Actions</span>,
      width: 120,
      render: (record) => (
        <div className="flex gap-3">
          <EyeOutlined
            className="text-blue-500!"
            onClick={() => openView(record)}
          />
          {record.status !== "Approved" && (
            <>
              <EditOutlined
                className="cursor-pointer! text-red-500!"
                onClick={() => openEdit(record)}
              />

              <Popconfirm
                title="Are you sure to delete this Sales Contract?"
                onConfirm={() => handleDelete(record)}
                okText="Yes"
                cancelText="No"
                okButtonProps={{ danger: true }}
              >
                <DeleteOutlined className="text-grey-500! cursor-pointer! text-base! hover:text-grey-700!" />
              </Popconfirm>
            </>
          )}
        </div>
      ),
    },
  ];

  // Helper to find previous contract rate for an item (by last contract number)
  const findPreviousContractRate = (
    productId,
    currentContractId = null,
    productList = [],
    currentContractNumber = null,
  ) => {
    if (!productId || !data || data.length === 0) return null;

    const targetProduct = Array.isArray(productList)
      ? productList.find((p) => String(p.product_id) === String(productId))
      : null;
    const targetName = (targetProduct?.product_name || "").toLowerCase().trim();

    const extractItemId = (it) => {
      if (!it) return null;
      return (
        it.product?.product_id ||
        it.product_id ||
        (typeof it.product === "object" ? it.product?.id : it.product) ||
        it.item
      );
    };

    const extractItemName = (it) => {
      if (!it) return "";
      return (
        it.product?.product_name ||
        it.product_name ||
        it.itemName ||
        ""
      ).toLowerCase().trim();
    };

    const extractItemRate = (it) => {
      if (!it) return 0;
      return Number(
        it.contract_rate ?? it.contractRate ?? it.rate ?? it.mrp ?? 0,
      );
    };

    // Sort contracts by contract number descending (highest / latest contract number first)
    const sortedContracts = [...data].sort((a, b) => {
      const numA = extractContractNumber(a.saleContractNumber);
      const numB = extractContractNumber(b.saleContractNumber);
      if (numA !== numB) return numB - numA;

      const dateA =
        parseApiDate(
          a.contractDate || a.created_date || a.startDate,
        )?.valueOf() || 0;
      const dateB =
        parseApiDate(
          b.contractDate || b.created_date || b.startDate,
        )?.valueOf() || 0;
      if (dateA !== dateB) return dateB - dateA;

      return String(b.saleContractNumber || "").localeCompare(
        String(a.saleContractNumber || ""),
      );
    });

    // If an existing contract is being edited, only consider contracts that were created
    // BEFORE it (older contracts). Never check contracts created after it (reverse from latest).
    let candidateContracts = sortedContracts;

    if (currentContractId || currentContractNumber) {
      const currentContractIndex = sortedContracts.findIndex((c) => {
        const idMatches =
          currentContractId &&
          (c.key === currentContractId ||
            c.saleContractNumber === currentContractId ||
            String(c.key) === String(currentContractId) ||
            String(c.saleContractNumber) === String(currentContractId));
        const numMatches =
          currentContractNumber &&
          (c.saleContractNumber === currentContractNumber ||
            String(c.saleContractNumber) === String(currentContractNumber) ||
            c.key === currentContractNumber ||
            String(c.key) === String(currentContractNumber));
        return idMatches || numMatches;
      });

      if (currentContractIndex !== -1) {
        // Since sortedContracts is descending (newest to oldest),
        // all contracts after currentContractIndex were created BEFORE the current contract.
        candidateContracts = sortedContracts.slice(currentContractIndex + 1);
      } else {
        // Fallback: If not found by index in data, filter strictly by contract number
        const targetNum = extractContractNumber(
          currentContractNumber || currentContractId,
        );
        if (targetNum > 0) {
          candidateContracts = sortedContracts.filter((c) => {
            const cNum = extractContractNumber(c.saleContractNumber);
            return cNum > 0 && cNum < targetNum;
          });
        }
      }
    }

    for (const contract of candidateContracts) {
      if (Array.isArray(contract.items)) {
        const matchedItem = contract.items.find((it) => {
          const itemId = extractItemId(it);
          const itemName = extractItemName(it);
          const hasRate = extractItemRate(it) > 0;

          const isIdMatch = itemId && String(itemId) === String(productId);
          const isNameMatch = targetName && itemName && itemName === targetName;

          return (isIdMatch || isNameMatch) && hasRate;
        });

        if (matchedItem) {
          return {
            rate: extractItemRate(matchedItem),
            contractNumber: contract.saleContractNumber || "Previous",
            date: contract.contractDate,
            customerName: contract.customer,
          };
        }
      }
    }

    return null;
  };

  // ItemsTable (Form.List) — moved company selection into each item row
  const ItemsTable = ({
    form,
    allowRemove = true,
    allowAdd = true,
    productList = [],
    openItemIndex,
    setOpenItemIndex,
  }) => {
    const handleItemSelect = (productId, fieldName) => {
      const product = productList.find((p) => p.product_id === productId);
      if (!product) return;

      const items = form.getFieldValue("items") || [];
      const updatedItems = [...items];
      const prevRow = updatedItems[fieldName] || {};
      const itemRate = getProductItemRate(product);

      updatedItems[fieldName] = {
        ...prevRow,
        item: productId,
        uom: product.base_unit || "",
        gstPercent: product.gst_percentage || 0,
        grossWt: product.gross_weight || 0, // kg per unit
        // Item rate comes from the product; discount / premium start fresh for the new item.
        itemRate,
        discount: null,
        premium: null,
        // With an item rate, recalculateRow derives the contract rate. Without one the row
        // is manual — drop only a stale auto-derived rate left by the previous product.
        contractRate:
          itemRate > 0
            ? itemRate
            : Number(prevRow.itemRate || 0) > 0
              ? null
              : prevRow.contractRate,
      };

      form.setFieldsValue({ items: updatedItems });

      // Trigger recalculation
      recalculateRow(fieldName, updatedItems);

      // Close this row's item dropdown, then jump to Quantity and select its value
      setOpenItemIndex?.(null);
      setTimeout(() => {
        qtyRefs.current[fieldName]?.focus();
      }, 100);
    };

    const recalculateRow = (index, itemsOverride) => {
      const items = itemsOverride || form.getFieldValue("items") || [];
      const it = items[index];
      if (!it) return;

      const qty = Number(it.qty || 0);
      const freeQty = Number(it.freeQty || 0);
      const grossWtPerUnit = Number(it.grossWt || 0); // in kg
      const gstPercent = Number(it.gstPercent || 0);
      const itemRate = Number(it.itemRate || 0);
      const discount = Number(it.discount || 0);
      const premium = Number(it.premium || 0);

      // With an item rate, contract rate = item rate − discount (or + premium).
      // Without one (no rate on the product / legacy contract) it stays a manual entry.
      const hasItemRate = itemRate > 0;
      const contractRate = hasItemRate
        ? Math.max(0, Number((itemRate - discount + premium).toFixed(2)))
        : Number(it.contractRate || 0);

      // Weight in ton: qty * gross_weight(kg) / 1000
      const weightTon = ((qty + freeQty) * grossWtPerUnit) / 1000;

      // Rate = contractRate - GST portion
      // contractRate is inclusive of GST, so: rate = contractRate / (1 + gst/100)
      const rate =
        gstPercent > 0 ? contractRate / (1 + gstPercent / 100) : contractRate;

      // Amount = qty * rate (excluding GST)
      const amount = qty * rate;

      const gstAmount = (amount * gstPercent) / 100;

      const subTotal = amount + gstAmount;

      const roundedTotal = Math.round(subTotal);

      const roundOff = roundedTotal - subTotal;

      const totalAmount = subTotal + roundOff;

      const updatedItems = [...items];
      updatedItems[index] = {
        ...updatedItems[index],
        contractRate: hasItemRate ? contractRate : it.contractRate,
        weightTon: Number(weightTon.toFixed(3)),
        rate: Number(rate.toFixed(2)),
        amount: Number(amount.toFixed(2)),
        gstAmount: Number(gstAmount.toFixed(2)),
        roundOff: Number(roundOff.toFixed(2)),
        totalAmount: Number(totalAmount.toFixed(2)),
      };

      form.setFieldsValue({ items: updatedItems });

      const currentValues = form.getFieldsValue(true);

      const computed = computeFromFormValues({
        ...currentValues,
        items: updatedItems,
      });

      form.setFieldsValue({
        orderTaxAndTotals: {
          ...currentValues.orderTaxAndTotals,
          ...computed.orderTaxAndTotals,
        },
        orderTotals: computed.orderTotals,
      });
    };

    const handleAutoAddRow = (add) => {
      if (!allowAdd) return;

      const items = form.getFieldValue("items") || [];
      const lastItem = items[items.length - 1];
      const hasEmptyRow = items.some(
        (item) => !item?.item && !item?.qty && !item?.contractRate,
      );

      if (
        lastItem?.item &&
        Number(lastItem?.qty || 0) > 0 &&
        Number(lastItem?.contractRate || 0) > 0 &&
        !hasEmptyRow
      ) {
        const newIndex = items.length;

        add({
          lineKey: Date.now(),
          item: undefined,
          qty: null,
          freeQty: null,
          uom: "",
          weightTon: null,
          gstPercent: null,
          itemRate: null,
          discount: null,
          premium: null,
          contractRate: null,
          rate: null,
          amount: null,
          gstAmount: null,
          totalAmount: null,
          grossWt: 0,
        });

        // Give Form.List a tick to render the new row, then open its item
        // list and put keyboard focus on it.
        setTimeout(() => {
          setOpenItemIndex?.(newIndex);

          setTimeout(() => {
            const selectEl = itemRefs.current[newIndex];

            selectEl?.focus();

            const inputEl = selectEl?.nativeElement?.querySelector("input");

            if (inputEl) {
              inputEl.focus();
              inputEl.select();
            }
          }, 100);
        }, 50);
      }
    };

    // Re-render a row's rate cells only when item rate / discount / premium change.
    const rateInputsChanged = (index) => (prev, curr) => {
      const p = prev?.items?.[index];
      const c = curr?.items?.[index];
      return (
        p?.itemRate !== c?.itemRate ||
        p?.discount !== c?.discount ||
        p?.premium !== c?.premium
      );
    };

    // Last keyboard step of a row: warn on rate change vs previous contract, then add a row.
    const finishRateEntry = (fieldName, add) => {
      notifyRateDiff(fieldName);
      handleAutoAddRow(add);
    };

    const notifyRateDiff = (fieldName) => {
      const items = form.getFieldValue("items") || [];
      const it = items[fieldName];
      if (
        !it ||
        !it.item ||
        it.contractRate === undefined ||
        it.contractRate === null
      )
        return;
      const currentRate = Number(it.contractRate || 0);
      if (currentRate <= 0) return;

      const contractId = form.getFieldValue("key") || selectedRecord?.key;
      const contractNumber =
        form.getFieldValue("saleContractNumber") ||
        selectedRecord?.saleContractNumber;
      const prevInfo = findPreviousContractRate(
        it.item,
        contractId,
        productList,
        contractNumber,
      );
      if (!prevInfo || !prevInfo.rate) return;

      const prevRate = prevInfo.rate;
      const diff = currentRate - prevRate;
      const diffPercent = (diff / prevRate) * 100;
      const absDiff = Math.abs(diffPercent);

      if (absDiff > 0.5) {
        const prod = productList.find(
          (p) => String(p.product_id) === String(it.item),
        );
        const prodName = prod?.product_name || "Item";
        const direction = diffPercent > 0 ? "higher" : "lower";
        message.warning({
          content: `${prodName}: Rate ₹${currentRate.toFixed(2)} is ${absDiff.toFixed(2)}% ${direction} than last contract (${prevInfo.contractNumber}: ₹${prevRate.toFixed(2)})`,
          duration: 4,
          key: `rate-diff-${fieldName}`,
        });
      }
    };

    return (
      <Form.List name="items">
        {(fields, { add, remove }) => (
          <>
            <div className="mb-0">
              <h6 className="text-amber-500">Items</h6>
            </div>

            {/* Header Row */}
            <div
              className="pb-2 mb-2 text-amber-800 font-semibold text-xs whitespace-nowrap [&>*]:min-w-0"
              style={itemGridStyle}
            >
              <div>Item Name</div>
              <div>Quantity</div>
              <div>Free Qty</div>
              <div>Unit</div>
              <div>Gross wt</div>
              <div>GST %</div>
              <div>Item Rate</div>
              <div>Discount</div>
              <div>Premium</div>
              <div>Contract Rate</div>
              <div>Rate</div>
              <div>Amount</div>
              <div>GST Amount</div>
              <div>Ro. Off</div>
              <div>Total Amount</div>
              <div></div>
            </div>

            {fields.map((field) => (
              <div
                key={field.key}
                className="mb-5 [&>*]:min-w-0"
                style={itemGridStyle}
              >
                {/* Item Select — auto fills UOM + GST + Item Rate */}
                <div>
                  <Form.Item
                    name={[field.name, "item"]}
                    style={{ marginBottom: 0 }}
                  >
                    <Select
                      ref={(el) => (itemRefs.current[field.name] = el)}
                      placeholder="Select Item"
                      showSearch
                      optionFilterProp="children"
                      filterOption={(input, option) =>
                        (option?.children ?? "")
                          .toLowerCase()
                          .includes(input.toLowerCase())
                      }
                      autoClearSearchValue={false}
                      open={openItemIndex === field.name}
                      onFocus={() => setOpenItemIndex?.(field.name)}
                      onDropdownVisibleChange={(visible) => {
                        if (!visible) setOpenItemIndex?.(null);
                      }}
                      onChange={(productId) =>
                        handleItemSelect(productId, field.name)
                      }
                    >
                      {/* An inactive item (Item Master status) cannot go on a contract; the item this line
                          already has stays (an old contract keeps its history) */}
                      {productList
                        .filter(
                          (item) =>
                            item.is_active !== false ||
                            String(item.product_id) ===
                              String(
                                form.getFieldValue(["items", field.name, "item"]),
                              ),
                        )
                        .map((item) => (
                          <Select.Option
                            key={item.product_id}
                            value={item.product_id}
                          >
                            {item.product_name}
                          </Select.Option>
                        ))}
                      {/* A saved contract item that is not in the current plant / company list (older
                          contracts) keeps its own name instead of showing the item id */}
                      {(() => {
                        const row = form.getFieldValue(["items", field.name]);
                        const missing =
                          row?.item &&
                          row?.itemName &&
                          !productList.some(
                            (p) => String(p.product_id) === String(row.item),
                          );
                        return missing ? (
                          <Select.Option
                            key={`saved-${row.item}`}
                            value={row.item}
                          >
                            {row.itemName}
                          </Select.Option>
                        ) : null;
                      })()}
                    </Select>
                  </Form.Item>
                </div>

                {/* Qty — recalculate on change */}
                <div>
                  <Form.Item
                    name={[field.name, "qty"]}
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      ref={(el) => (qtyRefs.current[field.name] = el)}
                      className="w-full! [&_input]:px-1!"
                      type="number"
                      controls={false}
                      maxLength={5}
                      onFocus={(e) => e.target.select()}
                      onInput={(e) => {
                        e.target.value = e.target.value
                          .replace(/\D/g, "")
                          .slice(0, 5);
                      }}
                      onChange={() => {
                        setTimeout(() => {
                          recalculateRow(field.name);
                        }, 0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === "Tab") {
                          e.preventDefault();
                          // Item rate present → next is Discount; otherwise manual Contract Rate.
                          const row = form.getFieldValue(["items", field.name]);
                          if (Number(row?.itemRate || 0) > 0) {
                            discountRefs.current[field.name]?.focus();
                          } else {
                            contractRateRefs.current[field.name]?.focus();
                          }
                        }
                      }}
                    />
                  </Form.Item>
                </div>

                {/* Free Qty */}
                <div>
                  <Form.Item
                    name={[field.name, "freeQty"]}
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      type="number"
                      className="w-full! [&_input]:px-1!"
                      controls={false}
                      maxLength={5}
                      onInput={(e) => {
                        e.target.value = e.target.value
                          .replace(/\D/g, "")
                          .slice(0, 5);
                      }}
                      onChange={() => {
                        setTimeout(() => {
                          const qtyInput =
                            qtyRefs.current[
                              field.name
                            ]?.nativeElement?.querySelector("input");

                          qtyInput?.focus();
                          qtyInput?.select();
                        }, 100);
                      }}
                    />
                  </Form.Item>
                </div>
                {/* UOM — auto filled */}
                <div>
                  <Form.Item
                    name={[field.name, "uom"]}
                    style={{ marginBottom: 0 }}
                  >
                    <Input disabled className="px-1!" />
                  </Form.Item>
                </div>

                {/* Weight in Ton — auto calculated */}
                <div>
                  <Form.Item
                    name={[field.name, "weightTon"]}
                    style={{ marginBottom: 0 }}
                  >
                    <Input disabled className="px-1!" />
                  </Form.Item>
                </div>

                {/* GST % — auto filled */}
                <div>
                  <Form.Item
                    name={[field.name, "gstPercent"]}
                    style={{ marginBottom: 0 }}
                  >
                    <Input disabled className="px-1!" />
                  </Form.Item>
                </div>

                {/* Item Rate — auto filled from the product */}
                <div>
                  <Form.Item
                    name={[field.name, "itemRate"]}
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      className="w-full! [&_input]:px-1!"
                      disabled
                      controls={false}
                      precision={2}
                      formatter={(value) =>
                        value !== undefined && value !== null
                          ? Number(value).toFixed(2)
                          : "0.00"
                      }
                    />
                  </Form.Item>
                </div>

                {/* Discount — user inputs either Discount or Premium (not both) */}
                <div>
                  <Form.Item noStyle shouldUpdate={rateInputsChanged(field.name)}>
                    {({ getFieldValue }) => {
                      const row = getFieldValue(["items", field.name]) || {};
                      const itemRate = Number(row.itemRate || 0);
                      const discount = Number(row.discount || 0);
                      const premium = Number(row.premium || 0);

                      return (
                        <Form.Item
                          name={[field.name, "discount"]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            ref={(el) => (discountRefs.current[field.name] = el)}
                            className="w-full! [&_input]:px-1!"
                            controls={false}
                            min={0}
                            max={itemRate > 0 ? itemRate : undefined}
                            precision={2}
                            step={0.01}
                            disabled={
                              itemRate <= 0 || (premium > 0 && discount <= 0)
                            }
                            onFocus={(e) => {
                              setTimeout(() => e.target.select(), 0);
                            }}
                            onChange={() => {
                              setTimeout(() => recalculateRow(field.name), 0);
                            }}
                            onKeyDown={(e) => {
                              if (
                                (e.key === "Enter" || e.key === "Tab") &&
                                !e.shiftKey
                              ) {
                                e.preventDefault();
                                const current = form.getFieldValue([
                                  "items",
                                  field.name,
                                ]);
                                if (Number(current?.discount || 0) > 0) {
                                  // Discount given → Premium is locked, rate row is done.
                                  finishRateEntry(field.name, add);
                                } else {
                                  premiumRefs.current[field.name]?.focus();
                                }
                              }
                            }}
                          />
                        </Form.Item>
                      );
                    }}
                  </Form.Item>
                </div>

                {/* Premium — added on top of the item rate */}
                <div>
                  <Form.Item noStyle shouldUpdate={rateInputsChanged(field.name)}>
                    {({ getFieldValue }) => {
                      const row = getFieldValue(["items", field.name]) || {};
                      const itemRate = Number(row.itemRate || 0);
                      const discount = Number(row.discount || 0);

                      return (
                        <Form.Item
                          name={[field.name, "premium"]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            ref={(el) => (premiumRefs.current[field.name] = el)}
                            className="w-full! [&_input]:px-1!"
                            controls={false}
                            min={0}
                            precision={2}
                            step={0.01}
                            disabled={itemRate <= 0 || discount > 0}
                            onFocus={(e) => {
                              setTimeout(() => e.target.select(), 0);
                            }}
                            onChange={() => {
                              setTimeout(() => recalculateRow(field.name), 0);
                            }}
                            onKeyDown={(e) => {
                              if (
                                (e.key === "Enter" || e.key === "Tab") &&
                                !e.shiftKey
                              ) {
                                e.preventDefault();
                                finishRateEntry(field.name, add);
                              }
                            }}
                          />
                        </Form.Item>
                      );
                    }}
                  </Form.Item>
                </div>

                {/* Contract Rate — auto (item rate ∓ discount/premium); manual only when the item has no rate */}
                <div>
                  <Form.Item noStyle shouldUpdate={rateInputsChanged(field.name)}>
                    {({ getFieldValue }) => {
                      const hasItemRate =
                        Number(
                          getFieldValue(["items", field.name, "itemRate"]) || 0,
                        ) > 0;

                      return (
                        <Form.Item
                          name={[field.name, "contractRate"]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            ref={(el) =>
                              (contractRateRefs.current[field.name] = el)
                            }
                            className="w-full!"
                            controls={false}
                            min={0}
                            precision={2} // 👈 decimal ko max 2 digit tak khud limit karega, typing ke time bhi
                            step={0.01}
                            defaultValue={0} // 👈 shuru me sirf "0" dikhega, "0.00" nahi
                            disabled={hasItemRate}
                            onFocus={(e) => {
                              setTimeout(() => e.target.select(), 0);
                            }}
                            onChange={() => {
                              setTimeout(() => recalculateRow(field.name), 0);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === "Tab") {
                                e.preventDefault();
                                finishRateEntry(field.name, add);
                              }
                            }}
                            onBlur={() => {
                              finishRateEntry(field.name, add);
                            }}
                          />
                        </Form.Item>
                      );
                    }}
                  </Form.Item>
                  <Form.Item
                    noStyle
                    shouldUpdate={(prev, curr) => {
                      const prevItem = prev?.items?.[field.name];
                      const currItem = curr?.items?.[field.name];
                      return (
                        prevItem?.item !== currItem?.item ||
                        prevItem?.contractRate !== currItem?.contractRate
                      );
                    }}
                  >
                    {({ getFieldValue }) => {
                      const itemObj = getFieldValue(["items", field.name]);
                      const currentRate = Number(itemObj?.contractRate || 0);
                      const productId = itemObj?.item;
                      const contractId =
                        getFieldValue("key") || selectedRecord?.key;
                      const contractNumber =
                        getFieldValue("saleContractNumber") ||
                        selectedRecord?.saleContractNumber;

                      if (!productId || currentRate <= 0) return null;

                      const prevInfo = findPreviousContractRate(
                        productId,
                        contractId,
                        productList,
                        contractNumber,
                      );
                      if (!prevInfo || !prevInfo.rate) return null;

                      const prevRate = prevInfo.rate;
                      const diff = currentRate - prevRate;
                      const diffPercent = (diff / prevRate) * 100;
                      const absDiffPercent = Math.abs(diffPercent);

                      if (absDiffPercent <= 0.5) return null;

                      const isHigher = diffPercent > 0;
                      const sign = isHigher ? "+" : "";
                      const formattedDiff = `${sign}${diffPercent.toFixed(2)}%`;
                      const tooltipText = `Last Contract (${prevInfo.contractNumber}): ₹${prevRate.toFixed(2)}${prevInfo.customerName ? ` • ${prevInfo.customerName}` : ""} | Diff: ${formattedDiff}`;

                      return (
                        <Tooltip title={tooltipText} placement="bottom">
                          <div
                            className={`text-[10px] leading-tight font-semibold mt-0.5 cursor-pointer flex items-center gap-0.5 ${
                              isHigher ? "text-amber-700" : "text-orange-600"
                            }`}
                          >
                            <span>⚠️ {formattedDiff}</span>
                            <span className="text-[9px] opacity-75 font-normal">
                              ({prevInfo.contractNumber}: ₹{prevRate})
                            </span>
                          </div>
                        </Tooltip>
                      );
                    }}
                  </Form.Item>
                </div>

                {/* Rate — auto calculated (con.rate ex-GST) */}
                <div>
                  <Form.Item
                    name={[field.name, "rate"]}
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      className="w-full!"
                      disabled
                      precision={2}
                      formatter={(value) =>
                        value !== undefined && value !== null
                          ? Number(value).toFixed(2)
                          : "0.00"
                      }
                    />
                  </Form.Item>
                </div>

                {/* Amount — auto calculated */}
                <div>
                  <Form.Item
                    name={[field.name, "amount"]}
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      className="w-full!"
                      disabled
                      precision={2}
                      formatter={(value) =>
                        value !== undefined && value !== null
                          ? Number(value).toFixed(2)
                          : "0.00"
                      }
                    />
                  </Form.Item>
                </div>

                {/* GST Amount — auto calculated */}
                <div>
                  <Form.Item
                    name={[field.name, "gstAmount"]}
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      className="w-full!"
                      disabled
                      precision={2}
                      formatter={(value) =>
                        value !== undefined && value !== null
                          ? Number(value).toFixed(2)
                          : "0.00"
                      }
                    />
                  </Form.Item>
                </div>
                <div>
                  <Form.Item
                    name={[field.name, "roundOff"]}
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      className="w-full!"
                      disabled
                      precision={2}
                      formatter={(value) =>
                        value !== undefined && value !== null
                          ? Number(value).toFixed(2)
                          : "0.00"
                      }
                    />
                  </Form.Item>
                </div>

                {/* Total Amount — auto calculated */}
                <div>
                  <Form.Item
                    name={[field.name, "totalAmount"]}
                    style={{ marginBottom: 0 }}
                  >
                    <InputNumber
                      className="w-full!"
                      disabled
                      precision={2}
                      formatter={(value) =>
                        value !== undefined && value !== null
                          ? Number(value).toFixed(2)
                          : "0.00"
                      }
                    />
                  </Form.Item>
                </div>

                <div>
                  {allowRemove && (
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => remove(field.name)}
                    />
                  )}
                </div>
              </div>
            ))}
          </>
        )}
      </Form.List>
    );
  };

  // Add / Edit submit handlers - ensure startDate/endDate are saved (company moved into items)
  const handleAddFinish = async (values) => {
    try {
      const validation = validateContractGrossWeight(
        values.contratGrossWeight,
        values.orderTotals?.totalWeightTon,
      );

      if (!validation.valid) {
        message.error(validation.message);
        return;
      }
      const payload = buildCreateContractPayload(values);

      // 🔍 Debug logging
      console.log("=== PAYLOAD DEBUG ===");
      console.log("Tax values:", {
        cgst: payload.cgst,
        sgst: payload.sgst,
        igst: payload.igst,
      });
      console.log("Full payload:", JSON.stringify(payload, null, 2));

      // ✅ Capture the response from the API
      const response = await createsalesContract(payload);

      // ✅ The response contains the created contract data
      const contract = response; // or response.data depending on your API structure

      // ✅ Map the API response to your table row format
      const row = {
        key: contract.sale_contract_id,
        saleContractNumber: contract.sale_contract_number,
        customerId:
          contract.customer_business_id ||
          contract.customer_id ||
          values.customerId,
        customer: contract.customer_business_name,
        customerEmail: contract.customer_email,
        customerMobile: contract.customer_mobile,
        plantName: contract.plant_name, // ✅ add
        brokerName: contract.broker_name || "Direct",
        location: contract.location,
        contractDate: contract.created_date, // ✅ add
        startDate: contract.from_date,
        endDate: contract.to_date,
        quantity: (contract.items || []).reduce(
          (sum, item) => sum + Number(item.gross_qty || 0),
          0,
        ), // ✅ add
        grossWeightTon: (contract.items || []).reduce(
          (sum, item) => sum + Number(item.total_net_wt_in_ton || 0),
          0,
        ), // ✅ add
        status: contract.status,
        items: contract.items,
        grandTotal: contract.grand_total,
        sgst: contract.sgst,
        cgst: contract.cgst,
        igst: contract.igst,
        tcs_amount: contract.tcs_amount,
      };

      // ✅ Add new row to the table data
      setData((prev) => [row, ...prev]);
      setIsAddModalOpen(false);
      addForm.resetFields();
      alert("Sales Contract created successfully");
      // ✅ Optional: Show success message
      console.log("Sales contract created successfully:", row);
    } catch (error) {
      console.error("Failed to create sales contract", error);

      // 🔍 Log: error response
      console.error("Error response:", error.response?.data);
      const errorData = error?.response?.data;
      let errorMessage = "Failed to create Sales Contract";
      if (errorData?.created_date) {
        errorMessage = Array.isArray(errorData.created_date)
          ? errorData.created_date[0]
          : errorData.created_date;
      } else if (errorData?.message) {
        errorMessage = errorData.message;
      } else if (errorData?.error) {
        errorMessage = errorData.error;
      }
      alert(errorMessage);
    }
  };

  // Edit submit handler
  const handleEditFinish = async (values) => {
    try {
      const validation = validateContractGrossWeight(
        values.contratGrossWeight,
        values.orderTotals?.totalWeightTon,
      );

      if (!validation.valid) {
        message.error(validation.message);
        return;
      }
      // Re-calculate item totals to be safe
      const round2 = (value) => Number(Number(value || 0).toFixed(2));
      const items = (values.items || [])
        .filter(
          (it) =>
            it?.item &&
            Number(it?.qty || 0) > 0 &&
            Number(it?.contractRate || 0) > 0,
        )
        .map((it) => {
          const netQty = Number(it.qty || 0);
          const freeQty = Number(it.freeQty || 0);
          const grossQty = netQty + freeQty;
          const mrp = Number(it.rate || 0);
          const contractRate = Number(it.contractRate || 0);
          const discountPercent = Number(it.discountPercent || 0);
          const grossAmount = netQty * mrp;
          const discountAmount = (grossAmount * discountPercent) / 100;

          return {
            company_group_id: it.vendorId,
            product_id: it.item,
            uom: it.uom ? it.uom.toLowerCase() : null,
            mrp,
            contract_rate: contractRate, // ✅
            item_rate: round2(it.itemRate),
            discount: round2(it.discount),
            premium: round2(it.premium),
            gross_qty: grossQty,
            free_qty: freeQty,
            net_qty: netQty,
            discount_percent: discountPercent,
            discount_amount: round2(discountAmount),
            line_total: round2(grossAmount - discountAmount),
            gst_amount: round2(it.gstAmount),
            gross_amount: round2(it.totalAmount),
            roundoff: round2(it.roundOff),
            total_net_wt_in_ton: round2(it.weightTon), // ✅
            gst_percentage: Number(it.gstPercent || 0),
          };
        });
      const selectedCustomer = customers.find(
        (c) => c.customer_id === values.customerId,
      );

      // Resolve broker details
      const rawBroker = values.brokerId;
      let resolvedBrokerId = null;
      let resolvedBrokerName = null;

      if (rawBroker && typeof rawBroker === "object") {
        resolvedBrokerId =
          rawBroker.value === "direct" ? null : rawBroker.value;
        resolvedBrokerName =
          rawBroker.label === "Direct" ? null : rawBroker.label;
      } else if (typeof rawBroker === "string") {
        resolvedBrokerId = rawBroker === "direct" ? null : rawBroker;
      }

      if (resolvedBrokerId) {
        const found = brokers.find(
          (b) => String(b.id) === String(resolvedBrokerId),
        );
        resolvedBrokerName =
          found?.name ||
          (typeof values.brokerName === "object"
            ? values.brokerName?.label
            : values.brokerName) ||
          resolvedBrokerName ||
          null;
      } else {
        resolvedBrokerId = null;
        resolvedBrokerName = null;
      }

      const payload = {
        customer_id: values.customerId || selectedRecord.customerId, // Use newly selected customer ID from form values
        customer_email:
          values.customerEmail ||
          selectedCustomer?.email_address ||
          selectedCustomer?.email ||
          selectedRecord?.customerEmail ||
          "",
        customer_mobile:
          values.customerMobile ||
          selectedCustomer?.mobile_number ||
          selectedCustomer?.phone_number ||
          selectedCustomer?.whatsapp_number ||
          selectedRecord?.customerMobile ||
          123456789,
        location:
          values.customerAddress ||
          selectedCustomer?.city ||
          selectedRecord?.customerAddress ||
          null, // ✅
        plant_id: values.plantId || null, // ✅

        broker_id: resolvedBrokerId,
        broker: resolvedBrokerId,
        broker_name: resolvedBrokerName,
        contrat_gross_weight:
          values.contratGrossWeight === "loose"
            ? null
            : Number(String(values.contratGrossWeight).match(/[\d.]+/)?.[0]),
        status: values.status,
        created_date: values.soudaDate
          ? dayjs(values.soudaDate).format("YYYY-MM-DD")
          : null,
        from_date: values.startDate
          ? dayjs(values.startDate).format("YYYY-MM-DD")
          : null,
        to_date: values.endDate
          ? dayjs(values.endDate).format("YYYY-MM-DD")
          : null,

        cash_discount: 0,
        round_off_amount: round2(
          (values.items || []).reduce(
            (sum, it) => sum + Number(it.roundOff || 0),
            0,
          ),
        ),
        narration: "Admin updated contract",

        cgst: Number(values.orderTaxAndTotals?.cgstPercent || 0),
        sgst: Number(values.orderTaxAndTotals?.sgstPercent || 0),
        igst: Number(values.orderTaxAndTotals?.igstPercent || 0),
        tcs_amount: Number(values.orderTaxAndTotals?.tcsAmt || 0),
        total_amount: round2(values.orderTotals.totalAmount),
        total_gst_amount: round2(values.orderTotals.totalGSTAmount),
        grand_total: round2(values.orderTotals.grossAmount),
        total_net_weight: round2(values.orderTotals.totalWeightTon),
        items,
      };

      console.log("Update Payload:", payload);

      const res = await updateSalesContract(selectedRecord.key, payload);

      message.success(
        selectedRecord?.status !== "Approved" && values.status === "Approved"
          ? "Sales Contract approved successfully"
          : "Sales Contract updated successfully",
      );

      await fetchSalesContracts();

      setIsEditModalOpen(false);
      setIsApproving(false);
      editForm.resetFields();
      setSelectedRecord(null);
    } catch (err) {
      console.error("Failed to update contract", err);
      alert(err?.response?.data?.message || "Failed to update Sales Contract");
    }
  };

  // reactive updates for both add and edit forms
  const handleAddValuesChange = (_changed, allValues) => {
    const computed = computeFromFormValues(allValues || {});
    addForm.setFieldsValue({
      items: computed.items,
      orderTaxAndTotals: {
        ...allValues.orderTaxAndTotals,
        ...computed.orderTaxAndTotals,
      },
      orderTotals: computed.orderTotals,
    });
  };

  const handleEditValuesChange = (_changed, allValues) => {
    const computed = computeFromFormValues(allValues || {});
    editForm.setFieldsValue({
      items: computed.items,
      orderTaxAndTotals: {
        ...allValues.orderTaxAndTotals,
        ...computed.orderTaxAndTotals,
      },
      orderTotals: computed.orderTotals,
    });
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-2">
        <div className="flex gap-2">
          <Input
            prefix={<SearchOutlined className="text-amber-600!" />}
            placeholder="Search..."
            className="w-64! border-amber-300! focus:border-amber-500!"
            value={searchText}
            onChange={(e) => handleSearch(e.target.value)}
          />

          <Select
            value={usageFilter}
            onChange={setUsageFilter}
            frequentFirst={false}
            className="w-44!"
            options={[
              { value: "all", label: "All (Used + Unused)" },
              { value: "used", label: "Used (no qty left)" },
              { value: "unused", label: "Unused (qty left)" },
            ]}
          />

          <Button
            icon={<FilterOutlined />}
            onClick={() => {
              setSearchText("");
              setUsageFilter("all");
              fetchSalesContracts();
            }}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Reset
          </Button>
        </div>
        <div className="flex gap-2">
          <Button
            icon={<DownloadOutlined />}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
            onClick={handleExport}
          >
            Export
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bg-amber-500! hover:bg-amber-600! border-none!"
            onClick={() => {
              addForm.resetFields();
              setAddItemDropdownIndex(null);
              addForm.setFieldsValue({
                status: "Pending",
                items: [
                  {
                    lineKey: new Date().getTime(),
                    // companyName: companyOptions[0] || undefined,
                    qty: 0,
                    freeQty: 0,
                    totalQty: 0,
                    rate: 0,
                    discountPercent: 0,
                    discountAmt: 0,
                    grossWt: 0,
                    totalGrossWt: 0,
                    grossAmount: 0,
                  },
                ],
                orderTaxAndTotals: {
                  sgstPercent: 0,
                  cgstPercent: 0,
                  igstPercent: 0,
                  tcsAmt: 0,
                },
                // make start/end visible in add form
                startDate: dayjs(),
                endDate: dayjs(),
                soudaDate: dayjs(),
              });
              setIsAddModalOpen(true);
            }}
          >
            Add New
          </Button>
        </div>
      </div>

      <div className="border border-amber-300 rounded-lg p-4 shadow-md">
        <h2 className="text-lg font-semibold text-amber-700 mb-0">
          Sales Contract Records
        </h2>
        <Table
          columns={columns}
          dataSource={visibleData}
          loading={loading}
          // Paged like the Sale Invoice list: every contract row on one page made each render of this page slow
          pagination={{
            defaultPageSize: 20,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
          }}
          scroll={{
            x: 1500,
            y: "calc(100vh - 230px)",
          }}
          rowKey="key"
          size="small"
          rowClassName={getRowClassName}
          className="[&_.ant-table-cell]:!px-2 [&_.ant-table-cell]:!py-1 [&_.ant-table-thead_th]:!py-1.5"
        />
      </div>

      {/* Add Modal */}
      <Modal
        title={
          <div className="flex justify-between items-center">
            <span className="text-amber-700 text-2xl font-semibold">
              Add Sales Contract
            </span>
          </div>
        }
        open={isAddModalOpen}
        onCancel={() => {
          setIsAddModalOpen(false);
          addForm.resetFields();
          setAddItemDropdownIndex(null);
        }}
        footer={null}
        width={1800}
        styles={{ body: { overflowX: "auto" } }}
      >
        <Form
          form={addForm}
          style={{ minWidth: ITEM_FORM_MIN_WIDTH }}
          layout="vertical"
          onFinish={handleAddFinish}
          onValuesChange={handleAddValuesChange}
        >
          <Card
            size="small"
            style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "2px 12px" } }}
          >
            <h6 className="text-amber-500">Basic Information</h6>
            <Row gutter={4}>
              <Col span={4}>
                <Form.Item
                  label={<span className="text-amber-700">Customer Name</span>}
                  name="customerId"
                  rules={[{ required: true, message: "Select customer" }]}
                >
                  <Select
                    placeholder="Select Customer"
                    showSearch
                    optionFilterProp="children"
                    onChange={(customerId) => {
                      const selectedCustomer = customers.find(
                        (c) => c.customer_id === customerId,
                      );

                      if (selectedCustomer) {
                        // ✅ store mobile silently
                        setSelectedCustomerMobile(
                          selectedCustomer.mobile_number ||
                            selectedCustomer.phone_number ||
                            selectedCustomer.whatsapp_number ||
                            "",
                        );

                        addForm.setFieldsValue({
                          customerAddress: selectedCustomer.city || "",
                        });
                      }
                      setTimeout(() => {
                        plantRef.current?.focus();
                        setPlantDropdownOpen(true);
                      }, 100);
                    }}
                  >
                    {customers.map((c) => (
                      <Select.Option
                        key={c.customer_id}
                        value={c.customer_id}
                        label={c.business_name}
                      >
                        {c.business_name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700">Customer Location</span>
                  }
                  name="customerAddress"
                >
                  <Input disabled />
                </Form.Item>
              </Col>
              <Col span={3}>
                <Form.Item
                  label="Plant Name"
                  name="plantId"
                  rules={[
                    {
                      required: true,
                      message: "Select Plant",
                    },
                  ]}
                >
                  <Select
                    ref={plantRef}
                    open={plantDropdownOpen}
                    onDropdownVisibleChange={(visible) =>
                      setPlantDropdownOpen(visible)
                    }
                    placeholder="Select Plant"
                    onChange={async (plantId) => {
                      setSelectedPlantId(plantId); // ← add this
                      try {
                        const products = await getProductByplant(plantId);
                        setVendorProductsMap({ [plantId]: products || [] });
                        addForm.setFieldsValue({ selectedPlantId: plantId });
                      } catch (err) {
                        console.error("Product API Error:", err);
                      }
                      setPlantDropdownOpen(false);
                      setTimeout(() => {
                        brokerRef.current?.focus();
                        setBrokerDropdownOpen(true);
                      }, 100);
                    }}
                  >
                    {plants.map((plant) => (
                      <Select.Option
                        key={plant.plant_id}
                        value={plant.plant_id}
                      >
                        {plant.plant_name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={3}>
                <Form.Item
                  label={<span className="text-amber-700">Broker Name</span>}
                  name="brokerName"
                >
                  <Select
                    ref={brokerRef}
                    open={brokerDropdownOpen}
                    onDropdownVisibleChange={(visible) =>
                      setBrokerDropdownOpen(visible)
                    }
                    labelInValue
                    placeholder="Select Broker"
                    onChange={(option) => {
                      if (option?.value === "direct") {
                        addForm.setFieldsValue({
                          brokerId: null,
                          brokerName: { value: "direct", label: "Direct" }, // 👈 display bana rahega
                        });
                      } else {
                        // the broker is shown by its business name, in full
                        const firstWord = option.label || "";
                        addForm.setFieldsValue({
                          brokerId: option.value,
                          brokerName: { value: option.value, label: firstWord },
                        });
                      }
                      setBrokerDropdownOpen(false);
                      setTimeout(() => {
                        grossWeightRef.current?.focus();
                        setGrossWeightDropdownOpen(true);
                      }, 100);
                    }}
                  >
                    <Select.Option key="direct" value="direct">
                      Direct
                    </Select.Option>
                    {brokers.map((broker) => (
                      <Select.Option key={broker.id} value={broker.id}>
                        {broker.name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
                <Form.Item name="brokerId" hidden>
                  <Input />
                </Form.Item>
              </Col>
              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Passing Weight</span>}
                  name="contratGrossWeight"
                  rules={[
                    {
                      required: true,
                      message: "Select Passing Weight",
                    },
                  ]}
                >
                  <Select
                    ref={grossWeightRef}
                    open={grossWeightDropdownOpen}
                    onDropdownVisibleChange={(visible) =>
                      setGrossWeightDropdownOpen(visible)
                    }
                    placeholder="Select Passing Weight"
                    showSearch
                    optionFilterProp="children"
                    onChange={() => {
                      setGrossWeightDropdownOpen(false);

                      setTimeout(() => {
                        contractDateRef.current?.focus();
                      }, 100);
                    }}
                  >
                    <Select.Option value="loose">Loose</Select.Option>

                    {passingWeights.map((weight) => (
                      <Select.Option key={weight} value={weight}>
                        {weight} Ton
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Contract Date</span>}
                  name="soudaDate"
                  rules={[{ required: true }]}
                  initialValue={dayjs()}
                >
                  {/* <DatePicker
                  className="w-full"
                  disabled
                  format="DD-MM-YYYY"
                  disabledDate={createFinancialYearDisabledDate(selectedFY)}
                /> */}
                  <AppDatePicker
                    ref={contractDateRef}
                    disabledDate={(current) => {
                      if (current && current.isAfter(dayjs(), "day"))
                        return true;
                      return createFinancialYearDisabledDate(selectedFY)(
                        current,
                      );
                    }}
                    onTabComplete={() => {
                      setTimeout(() => validFromRef.current?.focus(), 50);
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Valid From</span>}
                  name="startDate"
                >
                  {/* <DatePicker
                  className="w-full"
                  format="DD-MM-YYYY"
                  disabledDate={createFinancialYearDisabledDate(selectedFY)}
                /> */}
                  <AppDatePicker
                    ref={validFromRef}
                    disabledDate={createFinancialYearDisabledDate(selectedFY)}
                    onTabComplete={() => {
                      setTimeout(() => validToRef.current?.focus(), 50);
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Valid To</span>}
                  name="endDate"
                  rules={[
                    {
                      validator: (_, value) => {
                        const fromDate = addForm.getFieldValue("startDate");
                        if (
                          value &&
                          fromDate &&
                          dayjs(value).isBefore(dayjs(fromDate), "day")
                        ) {
                          return Promise.reject(
                            "Valid To, Valid From se pehle nahi ho sakta!",
                          );
                        }
                        return Promise.resolve();
                      },
                    },
                  ]}
                >
                  <AppDatePicker
                    ref={validToRef}
                    disabledDate={(current) => {
                      const fromDate = addForm.getFieldValue("startDate");
                      if (
                        fromDate &&
                        current &&
                        current.isBefore(dayjs(fromDate), "day")
                      ) {
                        return true;
                      }
                      return createFinancialYearDisabledDate(selectedFY)(
                        current,
                      );
                    }}
                    onTabComplete={() => {
                      setAddItemDropdownIndex(0);
                      setTimeout(() => {
                        const selectEl = itemRefs.current[0];
                        selectEl?.focus();
                        const inputEl =
                          selectEl?.nativeElement?.querySelector("input");
                        inputEl?.focus();
                        // itemRefs.current[0]?.focus();
                      }, 100);
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Status</span>}
                  name="status"
                  rules={[{ required: true }]}
                >
                  <Select placeholder="Select Status" disabled={isAddModalOpen}>
                    {salesSoudaJSONModified2.statusOptions.map((s) => (
                      <Select.Option key={s} value={s}>
                        {s}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>

              {/* <Col span={6}>
              <Form.Item
                label={<span className="text-amber-700">Type</span>}
                name="type"
              >
                <Select placeholder="Select Type">
                  {salesSoudaJSONModified2.typeOptions.map((s) => (
                    <Select.Option key={s} value={s}>
                      {s}
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
            </Col> */}
            </Row>
          </Card>
          {/* Items */}
          <Card
            size="small"
            style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "0px 12px" } }}
          >
            <ItemsTable
              form={addForm}
              allowRemove={true}
              allowAdd={true}
              productList={vendorProductsMap[selectedPlantId] || []}
              openItemIndex={addItemDropdownIndex}
              setOpenItemIndex={setAddItemDropdownIndex}
            />
          </Card>
          <Card
            size="small"
            style={{ border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "4px 12px 0px 12px" } }}
          >
            {/* Tax & totals */}
            {/* <h6 className="text-amber-500">Summary</h6> */}

            <div className="[&>*]:min-w-0" style={itemGridStyle}>
<div style={{ gridColumn: 1 }}>
                <span className="text-amber-700 font-bold text-2xl">
                  Gross Total
                </span>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.qty }}>
                <Form.Item name={["orderTotals", "totalQty"]}>
                  <Input disabled />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.weight }}>
                <Form.Item
                  shouldUpdate={(prev, current) =>
                    prev?.contratGrossWeight !== current?.contratGrossWeight ||
                    prev?.orderTotals?.totalWeightTon !==
                      current?.orderTotals?.totalWeightTon
                  }
                  noStyle
                >
                  {({ getFieldValue }) => {
                    const contractGrossWeight =
                      getFieldValue("contratGrossWeight");

                    const totalWeightTon = Number(
                      getFieldValue(["orderTotals", "totalWeightTon"]) || 0,
                    );
                    const selectedWeight = Number(
                      String(contractGrossWeight).match(/[\d.]+/)?.[0] || 0,
                    );
                    const remainingWeight =
                      selectedWeight > totalWeightTon
                        ? selectedWeight - totalWeightTon
                        : 0;

                    const validation = validateContractGrossWeight(
                      contractGrossWeight,
                      totalWeightTon,
                    );

                    const shouldShowError =
                      contractGrossWeight &&
                      String(contractGrossWeight).toLowerCase() !== "loose" &&
                      !validation.valid;

                    const shouldShowSuccess =
                      contractGrossWeight &&
                      String(contractGrossWeight).toLowerCase() !== "loose" &&
                      validation.valid;

                    return (
                      <Form.Item
                        name={["orderTotals", "totalWeightTon"]}
                        validateStatus={
                          shouldShowSuccess
                            ? "success"
                            : shouldShowError
                              ? "error"
                              : ""
                        }
                        help={
                          shouldShowError ? (
                            <div className="leading-tight">
                              <Tooltip title={validation.message}>
                                <span className="block text-red-500 cursor-pointer text-[11px]">
                                  Allowed: {selectedWeight}T -{" "}
                                  {(selectedWeight * 1.05).toFixed(2)}T
                                </span>
                              </Tooltip>
                              {remainingWeight > 0 && (
                                <span className="block text-amber-600 text-[11px]">
                                  Required: {remainingWeight.toFixed(3)}T more
                                </span>
                              )}
                            </div>
                          ) : null
                        }
                      >
                        <Input
                          disabled
                          className={
                            shouldShowSuccess
                              ? "border-green-500! border-2!"
                              : shouldShowError
                                ? "border-red-500! border-2!"
                                : ""
                          }
                        />
                      </Form.Item>
                    );
                  }}
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.amount }}>
                <Form.Item name={["orderTotals", "totalAmount"]}>
                  <InputNumber
                    className="w-full!"
                    disabled
                    precision={2}
                    formatter={(v) =>
                      v !== undefined && v !== null
                        ? Number(v).toFixed(2)
                        : "0.00"
                    }
                  />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.gst }}>
                <Form.Item name={["orderTotals", "totalGSTAmount"]}>
                  <InputNumber
                    className="w-full!"
                    disabled
                    precision={2}
                    formatter={(v) =>
                      v !== undefined && v !== null
                        ? Number(v).toFixed(2)
                        : "0.00"
                    }
                  />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.gross }}>
                <Form.Item name={["orderTotals", "grossAmount"]}>
                  <InputNumber
                    className="w-full!"
                    disabled
                    precision={2}
                    formatter={(v) =>
                      v !== undefined && v !== null
                        ? Number(v).toFixed(2)
                        : "0.00"
                    }
                  />
                </Form.Item>
              </div>
</div>
          </Card>
          <div className="flex justify-end gap-2 mt-4">
            <Button
              className="border-amber-400! text-amber-700! hover:bg-amber-100!"
              onClick={() => {
                setIsAddModalOpen(false);
                addForm.resetFields();
                setAddItemDropdownIndex(null);
              }}
            >
              Cancel
            </Button>
            <Button
              className="bg-amber-500! hover:bg-amber-600! border-none!"
              type="primary"
              htmlType="submit"
            >
              Save
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Edit Modal */}
      <Modal
        title={
          <span className="text-amber-700 text-2xl font-semibold">
            Edit Sales Contract
            {selectedRecord?.saleContractNumber
              ? ` (${selectedRecord.saleContractNumber})`
              : ""}
          </span>
        }
        open={isEditModalOpen}
        // Approve button: once the window is fully open, its Status list opens
        afterOpenChange={(opened) => setEditStatusOpen(opened && isApproving)}
        onCancel={() => {
          setIsEditModalOpen(false);
          setIsApproving(false);
          editForm.resetFields();
          setSelectedRecord(null);
          setEditItemDropdownIndex(null);
        }}
        footer={null}
        width={1800}
        styles={{ body: { overflowX: "auto" } }}
      >
        <Form
          form={editForm}
          style={{ minWidth: ITEM_FORM_MIN_WIDTH }}
          layout="vertical"
          onFinish={handleEditFinish}
          onValuesChange={handleEditValuesChange}
        >
          {isApproving && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message="This contract is waiting for approval. Check it, choose the Status (Approved or Rejected) and click Save Changes. Close this window to keep it Pending."
            />
          )}
          <Card
            size="small"
            style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "2px 12px" } }}
          >
            <h6 className="text-amber-500">Basic Information</h6>
            <Row gutter={4}>
              <Col span={4}>
                <Form.Item
                  label={<span className="text-amber-700">Customer Name</span>}
                  name="customerId"
                  rules={[{ required: true, message: "Select customer" }]}
                >
                  <Select
                    placeholder="Select Customer"
                    showSearch
                    optionFilterProp="children"
                    onChange={(customerId) => {
                      const selectedCustomer = customers.find(
                        (c) => c.customer_id === customerId,
                      );
                      if (selectedCustomer) {
                        editForm.setFieldsValue({
                          customerAddress: [selectedCustomer.city]
                            .filter(Boolean)
                            .join(", "),
                          customerMobile:
                            selectedCustomer.mobile_number ||
                            selectedCustomer.phone_number ||
                            selectedCustomer.whatsapp_number ||
                            "",
                          customerEmail:
                            selectedCustomer.email_address ||
                            selectedCustomer.email ||
                            "",
                        });
                      }
                    }}
                  >
                    {customers.map((c) => (
                      <Select.Option
                        key={c.customer_id}
                        value={c.customer_id}
                        label={c.business_name}
                      >
                        {c.business_name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700">Customer Location</span>
                  }
                  name="customerAddress"
                >
                  <Input disabled />
                </Form.Item>
              </Col>
              <Col span={3}>
                <Form.Item
                  label={<span className="text-amber-700">Plant Name</span>}
                  name="plantId"
                  rules={[{ required: true, message: "Select Plant Name" }]}
                >
                  <Select
                    placeholder="Select Plant"
                    showSearch
                    optionFilterProp="children"
                  >
                    {plants.map((plant) => (
                      <Select.Option
                        key={plant.plant_id}
                        value={plant.plant_id}
                      >
                        {plant.plant_name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={<span className="text-amber-700">Broker Name</span>}
                  name="brokerId"
                  rules={[{ required: true, message: "Select Broker Name" }]}
                >
                  <Select
                    ref={editBrokerRef}
                    open={editBrokerDropdownOpen}
                    onDropdownVisibleChange={setEditBrokerDropdownOpen}
                    placeholder="Select Broker"
                    onChange={(value, option) => {
                      if (value === "direct") {
                        editForm.setFieldsValue({
                          brokerId: "direct",
                          brokerName: "Direct",
                        });
                      } else {
                        const brokerLabel = option?.children || "";
                        editForm.setFieldsValue({
                          brokerId: value,
                          brokerName: brokerLabel,
                        });
                      }

                      setEditBrokerDropdownOpen(false);

                      // Broker -> Gross Weight
                      setTimeout(() => {
                        editGrossWeightRef.current?.focus();
                        setEditGrossWeightDropdownOpen(true);
                      }, 100);
                    }}
                  >
                    <Select.Option key="direct" value="direct">
                      Direct
                    </Select.Option>
                    {brokers.map((broker) => (
                      <Select.Option key={broker.id} value={broker.id}>
                        {broker.name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
                <Form.Item name="brokerName" hidden>
                  <Input />
                </Form.Item>
              </Col>
              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Passing Weight</span>}
                  name="contratGrossWeight"
                  rules={[
                    {
                      required: true,
                      message: "Select Passing Weight",
                    },
                  ]}
                >
                  <Select
                    placeholder="Select Passing Weight"
                    showSearch
                    optionFilterProp="children"
                  >
                    <Select.Option value="loose">Loose</Select.Option>

                    {passingWeights.map((weight) => (
                      <Select.Option key={weight} value={weight}>
                        {weight} Ton
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Contract Date</span>}
                  name="soudaDate"
                  rules={[{ required: true }]}
                >
                  {/* <DatePicker
                  className="w-full"
                  disabled
                  format="DD-MM-YYYY"
                  disabledDate={createFinancialYearDisabledDate(selectedFY)}
                /> */}
                  <AppDatePicker
                    ref={contractDateRef}
                    disabledDate={(current) => {
                      if (current && current.isAfter(dayjs(), "day"))
                        return true;
                      return createFinancialYearDisabledDate(selectedFY)(
                        current,
                      );
                    }}
                    onTabComplete={() => {
                      setTimeout(() => validFromRef.current?.focus(), 50);
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Valid From</span>}
                  name="startDate"
                >
                  {/* <DatePicker
                  className="w-full"
                  format="DD-MM-YYYY"
                  disabledDate={createFinancialYearDisabledDate(selectedFY)}
                /> */}
                  <AppDatePicker
                    ref={validFromRef}
                    disabledDate={createFinancialYearDisabledDate(selectedFY)}
                    onTabComplete={() => {
                      setTimeout(() => validToRef.current?.focus(), 50);
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Valid To</span>}
                  name="endDate"
                  rules={[
                    {
                      validator: (_, value) => {
                        const fromDate = editForm.getFieldValue("startDate");
                        if (
                          value &&
                          fromDate &&
                          dayjs(value).isBefore(dayjs(fromDate), "day")
                        ) {
                          return Promise.reject(
                            "Valid To, Valid From se pehle nahi ho sakta!",
                          );
                        }
                        return Promise.resolve();
                      },
                    },
                  ]}
                >
                  <AppDatePicker
                    ref={validToRef}
                    disabledDate={(current) => {
                      const fromDate = editForm.getFieldValue("startDate");
                      if (
                        fromDate &&
                        current &&
                        current.isBefore(dayjs(fromDate), "day")
                      ) {
                        return true;
                      }
                      return createFinancialYearDisabledDate(selectedFY)(
                        current,
                      );
                    }}
                    onTabComplete={() => {
                      setEditItemDropdownIndex(0);
                      setTimeout(() => {
                        const selectEl = itemRefs.current[0];
                        selectEl?.focus();
                        const inputEl =
                          selectEl?.nativeElement?.querySelector("input");
                        inputEl?.focus();
                        // itemRefs.current[0]?.focus();
                      }, 100);
                    }}
                  />
                </Form.Item>
              </Col>

              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Status</span>}
                  name="status"
                  rules={[{ required: true }]}
                >
                  <Select
                    ref={editStatusRef}
                    placeholder="Select Status"
                    // controlled only while the Approve button keeps the list open; otherwise it opens / closes by itself
                    open={editStatusOpen || undefined}
                    onOpenChange={(isOpen) => {
                      if (!isOpen) setEditStatusOpen(false);
                    }}
                  >
                    {salesSoudaJSONModified2.statusOptions.map((s) => (
                      <Select.Option key={s} value={s}>
                        {s}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          </Card>
          <Card
            size="small"
            style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "0px 12px" } }}
          >
            <ItemsTable
              form={editForm}
              allowRemove={false}
              allowAdd={true}
              productList={vendorProductsMap[selectedPlantId] || []}
              openItemIndex={editItemDropdownIndex}
              setOpenItemIndex={setEditItemDropdownIndex}
            />
          </Card>
          <Card
            size="small"
            style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "6px 12px 0px 12px" } }}
          >
            {/* <h6 className="text-amber-500">Summary</h6> */}

            <div className="[&>*]:min-w-0" style={itemGridStyle}>
<div style={{ gridColumn: 1 }}>
                <span className="text-amber-700 font-bold text-2xl">
                  Gross Total
                </span>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.qty }}>
                <Form.Item name={["orderTotals", "totalQty"]}>
                  <Input disabled />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.weight }}>
                <Form.Item
                  shouldUpdate={(prev, current) =>
                    prev?.contratGrossWeight !== current?.contratGrossWeight ||
                    prev?.orderTotals?.totalWeightTon !==
                      current?.orderTotals?.totalWeightTon
                  }
                  noStyle
                >
                  {({ getFieldValue }) => {
                    const contractGrossWeight =
                      getFieldValue("contratGrossWeight");

                    const totalWeightTon = Number(
                      getFieldValue(["orderTotals", "totalWeightTon"]) || 0,
                    );
                    const selectedWeight = Number(
                      String(contractGrossWeight).match(/[\d.]+/)?.[0] || 0,
                    );
                    const remainingWeight =
                      selectedWeight > totalWeightTon
                        ? selectedWeight - totalWeightTon
                        : 0;

                    const validation = validateContractGrossWeight(
                      contractGrossWeight,
                      totalWeightTon,
                    );

                    const shouldShowError =
                      contractGrossWeight &&
                      String(contractGrossWeight).toLowerCase() !== "loose" &&
                      !validation.valid;

                    const shouldShowSuccess =
                      contractGrossWeight &&
                      String(contractGrossWeight).toLowerCase() !== "loose" &&
                      validation.valid;

                    return (
                      <Form.Item
                        name={["orderTotals", "totalWeightTon"]}
                        validateStatus={
                          shouldShowSuccess
                            ? "success"
                            : shouldShowError
                              ? "error"
                              : ""
                        }
                        help={
                          shouldShowError ? (
                            <div className="leading-tight">
                              <Tooltip title={validation.message}>
                                <span className="block text-red-500 cursor-pointer text-[11px]">
                                  Allowed: {selectedWeight}T -{" "}
                                  {(selectedWeight * 1.05).toFixed(2)}T
                                </span>
                              </Tooltip>
                              {remainingWeight > 0 && (
                                <span className="block text-amber-600 text-[11px]">
                                  Required: {remainingWeight.toFixed(3)}T more
                                </span>
                              )}
                            </div>
                          ) : null
                        }
                      >
                        <Input
                          disabled
                          className={
                            shouldShowSuccess
                              ? "border-green-500! border-2!"
                              : shouldShowError
                                ? "border-red-500! border-2!"
                                : ""
                          }
                        />
                      </Form.Item>
                    );
                  }}
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.amount }}>
                <Form.Item name={["orderTotals", "totalAmount"]}>
                  <InputNumber
                    className="w-full!"
                    disabled
                    precision={2}
                    formatter={(v) =>
                      v !== undefined && v !== null
                        ? Number(v).toFixed(2)
                        : "0.00"
                    }
                  />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.gst }}>
                <Form.Item name={["orderTotals", "totalGSTAmount"]}>
                  <InputNumber
                    className="w-full!"
                    disabled
                    precision={2}
                    formatter={(v) =>
                      v !== undefined && v !== null
                        ? Number(v).toFixed(2)
                        : "0.00"
                    }
                  />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.gross }}>
                <Form.Item name={["orderTotals", "grossAmount"]}>
                  <InputNumber
                    className="w-full!"
                    disabled
                    precision={2}
                    formatter={(v) =>
                      v !== undefined && v !== null
                        ? Number(v).toFixed(2)
                        : "0.00"
                    }
                  />
                </Form.Item>
              </div>
</div>
          </Card>
          <div className="flex justify-end gap-2 mt-4">
            <Button
              className="border-amber-400! text-amber-700! hover:bg-amber-100!"
              onClick={() => {
                setIsEditModalOpen(false);
                setIsApproving(false);
                editForm.resetFields();
                setSelectedRecord(null);
                setEditItemDropdownIndex(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              className="bg-amber-500! hover:bg-amber-600! border-none!"
            >
              Save Changes
            </Button>
          </div>
        </Form>
      </Modal>

      {/* View Modal */}
      <Modal
        title={
          <span className="text-amber-700 text-2xl font-semibold">
            View Sales Contract
          </span>
        }
        open={isViewModalOpen}
        onCancel={() => {
          setIsViewModalOpen(false);
          viewForm.resetFields();
          setSelectedRecord(null);
        }}
        footer={null}
        width={1800}
        styles={{ body: { overflowX: "auto" } }}
      >
        <Form
          layout="vertical"
          form={viewForm}
          style={{ minWidth: ITEM_FORM_MIN_WIDTH }}
        >
          {/* Basic Information */}
          <Card
            size="small"
            style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "0px 12px" } }}
          >
            <h6 className="text-amber-500">Basic Information</h6>
            <Row gutter={4}>
              <Col span={4}>
                <Form.Item
                  label={<span className="text-amber-700">Customer Name</span>}
                  name="customer"
                >
                  <Input disabled />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={
                    <span className="text-amber-700">Customer Address</span>
                  }
                  name="customerAddress"
                >
                  <Input disabled />
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={<span className="text-amber-700">Plant Name</span>}
                  name="plantId"
                >
                  <Select disabled placeholder="Plant">
                    {plants.map((plant) => (
                      <Select.Option
                        key={plant.plant_id}
                        value={plant.plant_id}
                      >
                        {plant.plant_name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>

              <Col span={3}>
                <Form.Item
                  label={<span className="text-amber-700">Broker Name</span>}
                  name="brokerId"
                >
                  <Select disabled placeholder="Broker">
                    <Select.Option key="direct" value="direct">
                      Direct
                    </Select.Option>
                    {brokers.map((broker) => (
                      <Select.Option key={broker.id} value={broker.id}>
                        {broker.name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Passing Weight</span>}
                  name="contratGrossWeight"
                  rules={[
                    {
                      required: true,
                      message: "Select Passing Weight",
                    },
                  ]}
                >
                  <Select
                    placeholder="Select Passing Weight"
                    showSearch
                    optionFilterProp="children"
                    disabled
                  >
                    <Select.Option value="loose">Loose</Select.Option>

                    {passingWeights.map((weight) => (
                      <Select.Option key={weight} value={weight}>
                        {weight} Ton
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Contract Date</span>}
                  name="soudaDate"
                >
                  <DatePicker className="w-full" format="DD-MM-YYYY" disabled />
                </Form.Item>
              </Col>

              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Valid From</span>}
                  name="startDate"
                >
                  <DatePicker className="w-full" format="DD-MM-YYYY" disabled />
                </Form.Item>
              </Col>

              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Valid To</span>}
                  name="endDate"
                >
                  <DatePicker className="w-full" format="DD-MM-YYYY" disabled />
                </Form.Item>
              </Col>

              <Col span={2}>
                <Form.Item
                  label={<span className="text-amber-700">Status</span>}
                  name="status"
                >
                  <Input disabled />
                </Form.Item>
              </Col>
            </Row>
          </Card>
          {/* Items Section — same header + rows as ItemsTable */}
          <Card
            size="small"
            style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "0px 12px" } }}
          >
            <h6 className="text-amber-500">Items</h6>
            <div
              className="pb-2 mb-2 text-amber-800 font-semibold text-xs whitespace-nowrap [&>*]:min-w-0"
              style={itemGridStyle}
            >
              <div>Item Name</div>
              <div>Qty</div>
              <div>F.Qty</div>
              <div>Unit</div>
              <div>Wt (Ton)</div>
              <div>GST %</div>
              <div>Item Rate</div>
              <div>Discount</div>
              <div>Premium</div>
              <div>Con. Rate</div>
              <div>Rate</div>
              <div>Amount</div>
              <div>GST Amt</div>
              <div>Ro. Off</div>
              <div>Total Amt</div>
              <div></div>
            </div>

            {(selectedRecord?.items || []).map((it, idx) => (
              <div
                key={it.lineKey || idx}
                className="mb-2 [&>*]:min-w-0"
                style={itemGridStyle}
              >
                <div>
                  <Input disabled value={it.itemName || "-"} />
                </div>
                <div>
                  <Input disabled className="px-1!" value={it.qty} />
                </div>
                <div>
                  <Input disabled className="px-1!" value={it.freeQty} />
                </div>
                <div>
                  <Input disabled className="px-1!" value={it.uom || "-"} />
                </div>
                <div>
                  <Input disabled className="px-1!" value={it.weightTon} />
                </div>
                <div>
                  <Input disabled className="px-1!" value={it.gstPercent} />
                </div>
                <div>
                  <Input
                    disabled
                    className="px-1!"
                    value={Number(it.itemRate || 0).toFixed(2)}
                  />
                </div>
                <div>
                  <Input
                    disabled
                    className="px-1!"
                    value={Number(it.discount || 0).toFixed(2)}
                  />
                </div>
                <div>
                  <Input
                    disabled
                    className="px-1!"
                    value={Number(it.premium || 0).toFixed(2)}
                  />
                </div>
                <div>
                  <Input disabled value={it.contractRate} />
                </div>
                <div>
                  <Input disabled value={it.rate} />
                </div>
                <div>
                  <Input disabled value={it.amount} />
                </div>
                <div>
                  <Input disabled value={it.gstAmount} />
                </div>
                <div>
                  <Input disabled value={it.roundOff} />
                </div>
                <div>
                  <Input disabled value={it.totalAmount} />
                </div>
                <div></div>
              </div>
            ))}
          </Card>
          {/* Summary — identical to Add/Edit */}
          <Card
            size="small"
            style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
            styles={{ body: { padding: "6px 12px 0px 12px" } }}
          >
            {/* <h6 className="text-amber-500 mt-2">Summary</h6> */}
            <div className="[&>*]:min-w-0" style={itemGridStyle}>
<div style={{ gridColumn: 1 }}>
                <span className="text-amber-700 font-bold text-2xl">
                  Gross Total
                </span>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.qty }}>
                <Form.Item name={["orderTotals", "totalQty"]}>
                  <Input disabled />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.weight }}>
                <Form.Item name={["orderTotals", "totalWeightTon"]}>
                  <Input disabled />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.amount }}>
                <Form.Item name={["orderTotals", "totalAmount"]}>
                  <Input disabled />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.gst }}>
                <Form.Item name={["orderTotals", "totalGSTAmount"]}>
                  <Input disabled />
                </Form.Item>
              </div>
<div style={{ gridColumn: SUMMARY_GRID_COLUMN.gross }}>
                <Form.Item name={["orderTotals", "grossAmount"]}>
                  <Input disabled />
                </Form.Item>
              </div>
</div>
          </Card>
        </Form>
      </Modal>
      <Modal
        title="Extend Sales Contract"
        open={isExtendModalOpen}
        onCancel={() => {
          setIsExtendModalOpen(false);
          extendForm.resetFields();
        }}
        footer={null}
        destroyOnClose
      >
        <Form form={extendForm} layout="vertical" onFinish={handleExtendSubmit}>
          <Form.Item
            label="Extend Up To"
            name="extended_upto"
            rules={[
              {
                required: true,
                message: "Please select extend date",
              },
            ]}
          >
            <AppDatePicker />
          </Form.Item>

          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                setIsExtendModalOpen(false);
                extendForm.resetFields();
              }}
            >
              Cancel
            </Button>

            <Button type="primary" htmlType="submit">
              Submit
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
}
