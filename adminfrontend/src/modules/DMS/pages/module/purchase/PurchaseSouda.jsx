// PurchaseSouda.jsx
import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  positiveNumberInputProps,
  percentageInputProps,
  blockNonNumericInput,
  fixedDecimalsFormatter,
} from "../../../helpers/numberInput";
import { exportToExcel } from "../../../../../utils/exportToExcel";
import { requiredPositiveNumber } from "../../../helpers/formValidation";
import useSessionStore from "../../../../../store/sessionStore";
import {
  createFinancialYearDisabledDate,
  useSelectedFinancialYear,
} from "../../../../../utils/financialYearValidation";
import {
  getPurchaseContract,
  getAllVendor,
  getCompanies,
  addPurchaseContract,
  getproductbyVendor,
  getProductsByCompany,
  getPurchaseContractById,
  updatePurchaseContract,
  getVendorDetails,
  getVendors,
  deletePurchaseContract,
} from "../../../../../api/purchase";
import {
  Table,
  Input,
  Button,
  Modal,
  Form,
  Select,
  InputNumber,
  DatePicker,
  Row,
  Col,
  Card,
  Divider,
  Popconfirm,
  Alert,
  message,
} from "antd";
import {
  SearchOutlined,
  FilterOutlined,
  PlusOutlined,
  EyeOutlined,
  EditOutlined,
  DownloadOutlined,
  DeleteOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";

dayjs.extend(customParseFormat);

import AppDatePicker from "../../../../../components/AppDatePicker";

const { Option } = Select;

const extractBackendErrorMessage = (
  error,
  defaultMessage = "Failed to create Purchase Contract",
) => {
  const errorData = error?.response?.data;
  if (!errorData) return error?.message || defaultMessage;

  if (typeof errorData === "string") {
    if (errorData.includes("<html") || errorData.includes("<!DOCTYPE")) {
      return defaultMessage;
    }
    return errorData;
  }

  if (typeof errorData === "object") {
    if (typeof errorData.message === "string" && errorData.message.trim()) {
      return errorData.message;
    }
    if (typeof errorData.error === "string" && errorData.error.trim()) {
      return errorData.error;
    }
    if (typeof errorData.detail === "string" && errorData.detail.trim()) {
      return errorData.detail;
    }

    const priorityFields = [
      "created_date",
      "contract_date",
      "souda_date",
      "from_date",
      "to_date",
      "date",
      "non_field_errors",
    ];

    for (const key of priorityFields) {
      if (errorData[key]) {
        const val = errorData[key];
        if (Array.isArray(val)) {
          return val
            .map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v)))
            .join(", ");
        }
        if (typeof val === "string") return val;
      }
    }

    const keys = Object.keys(errorData);
    if (keys.length > 0) {
      const firstVal = errorData[keys[0]];
      if (Array.isArray(firstVal)) {
        return firstVal
          .map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v)))
          .join(", ");
      }
      if (typeof firstVal === "string") return firstVal;
      if (typeof firstVal === "object" && firstVal !== null) {
        return JSON.stringify(firstVal);
      }
    }
  }

  return defaultMessage;
};

export default function PurchaseSouda() {
  // forms
  const [addForm] = Form.useForm();
  const [editForm] = Form.useForm();
  const [viewForm] = Form.useForm();
  const [vendors, setVendors] = useState([]);
  const [selectedCompanyGroupId, setSelectedCompanyGroupId] = useState(null);
  // vendors / companies
  // Plants of the supplier chosen in the form, for the Plant Name list: [{ id, name }]
  const [plants, setPlants] = useState([]);
  const [products, setProducts] = useState([]);
  const [selectedVendor, setSelectedVendor] = useState(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  // true when the edit window was opened with the Approve button of a Pending contract
  const [isApproving, setIsApproving] = useState(false);
  // Approve button: the Status list (Pending / Approved / Rejected) of the edit window is opened for the user
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false);
  const statusSelectRef = useRef(null);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const currentOrgId = useSessionStore.getState();
  const selectedFY = useSelectedFinancialYear();
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");
  // All / Used / Unused: a contract is Used when no quantity is left on any of its items
  const [usageFilter, setUsageFilter] = useState("all");
  const contractDateRef = useRef(null);
  const validFromRef = useRef(null);
  const validToRef = useRef(null);
  const qtyRefs = useRef({});
  const rateRefs = useRef({});
  const statusOptions = ["Pending", "Approved", "Rejected"];
  const itemRefs = useRef({});
  const [itemDropdownIndex, setItemDropdownIndex] = useState(null);
  const [extendForm] = Form.useForm();
  const [isExtendModalOpen, setIsExtendModalOpen] = useState(false);
  const [selectedContract, setSelectedContract] = useState(null);

  useEffect(() => {
    // the opened Status list can be used with the arrow keys + Enter at once
    if (statusDropdownOpen) statusSelectRef.current?.focus();
  }, [statusDropdownOpen]);

  useEffect(() => {
    fetchDropdownData();
    fetchPurchaseContracts();
    getPurchaseContract();
  }, []);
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
  // keep max 3 decimals, no trailing junk
  const round2 = (num) => {
    if (num === null || num === undefined || isNaN(num)) return 0;
    return Number(Number(num).toFixed(2));
  };

  const fetchDropdownData = async () => {
    try {
      const vendorRes = await getVendors();

      console.log("VENDORS", vendorRes);

      setVendors(vendorRes || []);
    } catch (err) {
      console.error(err);
    }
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

  const extractTrailingNumber = (str) => {
    if (!str) return 0;
    const match = String(str).match(/(\d+)(?!.*\d)/);
    return match ? parseInt(match[1], 10) : 0;
  };

  // Plants of a supplier for the Plant Name list. `currentId` / `currentName` = the plant already saved on the
  // contract: it stays in the list even when it is no longer one of the supplier's plants, so the field never
  // shows a bare id. A failed call leaves just that plant (the contract can still be opened).
  const loadSupplierPlants = async (vendorId, currentId, currentName) => {
    let list = [];
    try {
      const detail = vendorId ? await getVendorDetails(vendorId) : null;
      list = (detail?.plants || []).map((p) => ({
        id: p.id,
        name: p.plant_name || p.name || "",
      }));
    } catch (error) {
      console.error("Failed to load plants of the supplier", error);
    }
    if (currentId && !list.some((p) => String(p.id) === String(currentId))) {
      list.push({ id: currentId, name: currentName || "" });
    }
    return list;
  };

  const fetchPurchaseContracts = async () => {
    try {
      setLoading(true);
      const res = await getPurchaseContract();

      const formattedData = res.map((item, index) => ({
        key: item.id || index + 1,
        vendor: res.vendor,
        company_group_name: res.company_group,
        name: item.name,
        souda_number: item.souda_number,
        contractDate: item.created_date,
        vendor_name: item.vendor_name,
        plant: res.plant,
        extended_upto: item.extended_upto,
        plant_name: item.plant_name,
        quantity: Number(item.total_qty || 0),
        netWeightTon: Number(item.totalNetWt || item.net_weight || 0),
        startDate: item.startDate,
        to_date: item.to_date,
        from_date: item.from_date,
        status: item.status,
        usageStatus: item.usage_status,
        usedQty: Number(item.used_qty || 0),
        remainingQty: Number(item.remaining_qty || 0),
      }));

      // Sort descending by souda_number (e.g. SDA_002 on top, SDA_001 on bottom)
      formattedData.sort((a, b) => {
        const numA = extractTrailingNumber(a.souda_number);
        const numB = extractTrailingNumber(b.souda_number);
        if (numA !== numB) return numB - numA;
        return String(b.souda_number || "").localeCompare(String(a.souda_number || ""));
      });

      setData(formattedData);
    } catch (error) {
      console.error("Failed to fetch purchase contracts", error);
    } finally {
      setLoading(false);
    }
  };
  const handleEditClick = async (record, { approving = false } = {}) => {
    try {
      setLoading(true);

      const res = await getPurchaseContractById(record.key);

      // setSelectedVendor(res.vendor);
      setSelectedVendor(res.vendor);
      setSelectedCompanyGroupId(res.company_group_id);

      const productRes = await getProductsByCompany(res.company_group_id);
      setProducts(productRes?.products || []);

      setPlants(await loadSupplierPlants(res.vendor, res.plant, res.plant_name));

      const items =
        (res.items || [])
          .filter(
            (it) =>
              it.item_name &&
              Number(it.qty || 0) > 0 &&
              Number(it.rate || 0) > 0,
          )
          .map((it) => ({
            product_id: it.product,
            item_name: it.item_name || "",
            base_unit: it.uom_details?.unit_name || "",
            hsn_id: it.hsn_id || null,
            hsn_code: it.hsn_code || "",

            qty: Number(it.qty),
            //  freeQty: Number(it.free_qty),
            totalQty: Number(it.total_qty),
            netWt: Number(it.net_weight),
            rate: Number(it.rate),
            discountPercent: Number(it.discount_percent),
            discountAmt: Number(it.discount_amount),

            grossAmount: Number(it.gross_amount),

            sgstPercent: Number(it.sgst_percent),
            cgstPercent: Number(it.cgst_percent),
            igstPercent: Number(it.igst_percent),

            totalGST: Number(it.total_gst_amount),
            gstAmount: Number(it.gstAmount || 0),
            roundOff: Number(it.roundoff || 0),
            totalAmt: Number(it.total_amount),
          })) || [];

      // ✅ COMPUTE TOTALS HERE
      const computed = computeAllFromFormValues({ items });

      const formattedData = {
        vendor: res.vendor,

        company_group_name: res.company_group,

        plant: res.plant,
        plant_name: res.plant_name,
        soudaDate: parseApiDate(res.created_date || res.created_at),
        from_date: parseApiDate(res.from_date),
        to_date: parseApiDate(res.to_date),

        // Approve button: only a contract that is still Pending is put up for approval,
        // the user then checks it and saves to approve
        status: approving && res.status === "Pending" ? "Approved" : res.status,

        items: computed.items,
        orderTotals: computed.orderTotals,
      };

      editForm.setFieldsValue(formattedData);
      setIsApproving(approving && res.status === "Pending");

      setSelectedRecord({
        ...res,
        souda_number: res?.souda_number || record?.souda_number,
      });
      setIsEditModalOpen(true);
    } finally {
      setLoading(false);
    }
  };

  const handleEditSubmit = async (values) => {
    try {
      const orderTotals = values.orderTotals || {};
      const validItems = (values.items || []).filter(
        (it) =>
          it?.item_name && Number(it.qty || 0) > 0 && Number(it.rate || 0) > 0,
      );
      const payload = {
        vendor: values.vendor,
        company_group_id: selectedCompanyGroupId,
        vendor_name: values.vendor_name,
        plant: values.plant,
        plant_name: values.plant_name,
        status: values.status,
        created_date: values.soudaDate
          ? dayjs(values.soudaDate).format("YYYY-MM-DD")
          : null,
        from_date: values.from_date
          ? dayjs(values.from_date).format("YYYY-MM-DD")
          : null,

        to_date: values.to_date
          ? dayjs(values.to_date).format("YYYY-MM-DD")
          : null,

        total_qty: round2(orderTotals.totalQty),
        gross_amount: round2(orderTotals.totalGrossAmount),
        total_discount: 0,
        total_gst_amount: 0,
        total_amount: round2(orderTotals.totalGrossAmount),
        grand_total: round2(orderTotals.totalGrossAmount),
        totalNetWt: round2(orderTotals.totalNetWt),
        items: validItems.map((it) => ({
          product: it.product_id,
          uom: it.base_unit,
          hsn_id: it.hsn_id || null,
          hsn_code: it.hsn_code || "",
          item_name: it.item_name || "",
          qty: round2(it.qty),
          //  free_qty: round2(it.freeQty),
          total_qty: round2(it.totalQty),
          net_weight: round2(it.netWt),
          rate: round2(it.rate),

          discount_percent: round2(it.discountPercent),
          discount_amount: round2(it.discountAmt),

          gross_amount: round2(it.grossAmount),

          sgst_percent: round2(it.sgstPercent),
          cgst_percent: round2(it.cgstPercent),
          igst_percent: round2(it.igstPercent),

          total_gst_amount: round2(it.totalGST),
          roundoff: round2(it.roundOff),
          total_amount: round2(it.totalAmt),
        })),
      };

      console.log("UPDATE PAYLOAD:", payload);

      await updatePurchaseContract(selectedRecord.id, payload);

      setIsEditModalOpen(false);
      editForm.resetFields();
      fetchPurchaseContracts(); // refresh table
      alert(
        selectedRecord?.status !== "Approved" && values.status === "Approved"
          ? "Purchase Contract approved successfully"
          : "Purchase Contract updated successfully",
      );
    } catch (error) {
      console.error("Update failed:", error);
      console.error("Backend error response:", error?.response?.data);
      const errorMessage = extractBackendErrorMessage(
        error,
        "Failed to update Purchase Contract",
      );
      message.error(errorMessage);
      alert(errorMessage);
    }
  };
  const handleDelete = async (record) => {
    try {
      await deletePurchaseContract(record.key);
      message.success("Purchase Contract deleted successfully");
      await fetchPurchaseContracts();
    } catch (error) {
      console.error("Delete failed:", error);
      const errorMessage = extractBackendErrorMessage(
        error,
        "Failed to delete purchase contract",
      );
      message.error(errorMessage);
      alert(errorMessage);
    }
  };
  const handleViewClick = async (record) => {
    try {
      setLoading(true);

      const res = await getPurchaseContractById(record.key);

      setPlants(await loadSupplierPlants(res.vendor, res.plant, res.plant_name));

      const items =
        (res.items || [])
          .filter(
            (it) =>
              it.item_name &&
              Number(it.qty || 0) > 0 &&
              Number(it.rate || 0) > 0,
          )
          .map((it) => ({
            product_id: it.product,
            item_name: it.item_name || "",
            base_unit: it.uom_details?.unit_name || "",
            hsn_id: it.hsn_id || null,
            hsn_code: it.hsn_code || "",

            qty: Number(it.qty),
            //  freeQty: Number(it.free_qty),
            totalQty: Number(it.total_qty),
            netWt: Number(it.net_weight),
            rate: Number(it.rate),
            discountPercent: Number(it.discount_percent),
            discountAmt: Number(it.discount_amount),

            grossAmount: Number(it.gross_amount),

            sgstPercent: Number(it.sgst_percent),
            cgstPercent: Number(it.cgst_percent),
            igstPercent: Number(it.igst_percent),

            totalGST: Number(it.total_gst_amount),
            roundOff: Number(it.roundoff || 0),
            totalAmt: Number(it.total_amount),
          })) || [];

      // ✅ ADD THIS BLOCK HERE
      const computed = computeAllFromFormValues({ items });

      const formattedData = {
        vendor: res.vendor,

        company_group_name: res.company_group,

        plant: res.plant,
        plant_name: res.plant_name,
        soudaDate: parseApiDate(res.created_date || res.created_at),
        from_date: parseApiDate(res.from_date),
        to_date: parseApiDate(res.to_date),

        status: res.status,

        items: computed.items,
        orderTotals: computed.orderTotals,
      };

      viewForm.setFieldsValue(formattedData);

      setIsViewModalOpen(true);
    } finally {
      setLoading(false);
    }
  };
  // Approve button: opens the same edit window (Status already set to Approved, its list open).
  // The contract is approved only when the user saves it, closing the window leaves it Pending.
  const handleApprove = (record) => handleEditClick(record, { approving: true });

  const handleCancel = async (record) => {
    await updatePurchaseContract(record.key, {
      status: "Cancelled",
    });

    message.success("Cancelled");

    fetchPurchaseContracts();
  };
  const openExtendModal = (record) => {
    setSelectedContract(record);
    extendForm.resetFields();
    setIsExtendModalOpen(true);
  };
  const handleExtendSubmit = async (values) => {
    try {
      await updatePurchaseContract(selectedContract.key, {
        extended_upto: dayjs(values.extended_upto).format("YYYY-MM-DD"),

        status: "Approved",
      });

      message.success("Extended");

      setIsExtendModalOpen(false);

      fetchPurchaseContracts();
    } catch (error) {
      console.error("Extend failed:", error);
      const errorMessage = extractBackendErrorMessage(
        error,
        "Failed to extend Purchase Contract",
      );
      message.error(errorMessage);
      alert(errorMessage);
    }
  };
  // ---------- Table columns ----------
  const columns = [
    {
      title: <span className="text-amber-700 font-semibold">Date</span>,
      dataIndex: "contractDate",
      width: 70,
      render: (t) => <span className="text-amber-800">{renderDate(t)}</span>,
    },
    {
      title: <span className="text-amber-700 font-semibold">Serial No</span>,
      dataIndex: "souda_number",
      width: 60,
      sorter: (a, b) => {
        const numA = extractTrailingNumber(a.souda_number);
        const numB = extractTrailingNumber(b.souda_number);
        return numA - numB;
      },
      defaultSortOrder: "descend",
      render: (t) => <span className="text-amber-800">{t || "-"}</span>,
    },

    {
      title: <span className="text-amber-700 font-semibold">Plant Name</span>,
      dataIndex: "plant_name",
      width: 60,
      render: (t) => <span className="text-amber-800">{t || "-"}</span>,
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Supplier Name</span>
      ),
      dataIndex: "vendor_name",
      width: 140,
      ellipsis: true,
      render: (t) => (
        <span className="text-amber-800 whitespace-nowrap" title={t || ""}>
          {t || "-"}
        </span>
      ),
    },
    {
      title: <span className="text-amber-700 font-semibold">Quantity</span>,
      dataIndex: "quantity",
      render: (t) => (
        <span className="text-amber-800">{Number(t || 0).toFixed(2)}</span>
      ),
      width: 60,
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Net Weight (Ton)</span>
      ),
      dataIndex: "netWeightTon",
      render: (t) => (
        <span className="text-amber-800">{Number(t || 0).toFixed(3)}</span>
      ),
      width: 60,
    },
    {
      title: <span className="text-amber-700 font-semibold">Valid From</span>,
      dataIndex: "from_date",
      width: 70,
      render: (t) => <span className="text-amber-800">{renderDate(t)}</span>,
    },
    {
      title: <span className="text-amber-700 font-semibold">Valid To</span>,
      dataIndex: "to_date",
      width: 70,
      render: (t) => <span className="text-amber-800">{renderDate(t)}</span>,
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">Extended Up To</span>
      ),
      dataIndex: "extended_upto",
      width: 70,
      render: (t) => <span className="text-amber-800">{renderDate(t)}</span>,
    },
    // {
    //   title: (
    //     <span className="text-amber-700 font-semibold">Extended Up To</span>
    //   ),
    //   // dataIndex: "to_date",
    //   width: 60,
    //   // render: (t) => <span className="text-amber-800">{renderDate(t)}</span>,
    // },
    {
      title: (
        <span className="text-amber-700 font-semibold">Balance Quantity</span>
      ),
      // dataIndex: "to_date",
      width: 60,
      // render: (t) => <span className="text-amber-800">{renderDate(t)}</span>,
    },
    {
      title: (
        <span className="text-amber-700 font-semibold">
          Balance Weight(ton)
        </span>
      ),
      // dataIndex: "to_date",
      width: 60,
      // render: (t) => <span className="text-amber-800">{renderDate(t)}</span>,
    },
    {
      title: <span className="text-amber-700 font-semibold">Status</span>,
      dataIndex: "status",
      width: 75,
      render: (status) => {
        const base = "px-3 py-1 rounded-full text-sm font-semibold";
        if (status === "Approved")
          return (
            <span className={`${base} bg-green-100 text-green-700`}>
              Approved
            </span>
          );
        if (status === "Pending")
          return (
            <span className={`${base} bg-yellow-100 text-yellow-700`}>
              Pending
            </span>
          );
        return (
          <span className={`${base} bg-red-200 text-red-700`}>{status}</span>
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
              size="small"
              type="primary"
              onClick={() => handleApprove(record)}
            >
              Approve
            </Button>
          );
        }

        if (record.status === "Expired") {
          return (
            <div className="flex gap-2">
              <Button
                size="small"
                type="primary"
                onClick={() => openExtendModal(record)}
              >
                Extend
              </Button>

              <Button size="small" danger onClick={() => handleCancel(record)}>
                Cancel
              </Button>
            </div>
          );
        }

        return "-";
      },
    },
    {
      title: <span className="text-amber-700 font-semibold">Actions</span>,
      width: 80,
      render: (record) => (
        <div className="flex gap-3">
          <EyeOutlined
            className="cursor-pointer! text-blue-500!"
            onClick={() => handleViewClick(record)}
          />
          <EditOutlined
            className="cursor-pointer!  text-red-500!"
            onClick={() => handleEditClick(record)}
          />
          {record.status !== "Approved" && (
            <>
              <Popconfirm
                title="Are you sure to delete this broker?"
                onConfirm={() => handleDelete(record)}
                okText="Yes"
                cancelText="No"
                okButtonProps={{ danger: true }}
              >
                <DeleteOutlined className="text-gray-500! cursor-pointer! text-base! hover:text-gray-700!" />
              </Popconfirm>
            </>
          )}
        </div>
      ),
    },
  ];

  // ---------- Calculation helpers ----------
  // compute per-item derived fields and order totals
  const computeAllFromFormValues = (values) => {
    const items = (values.items || []).map((it = {}, idx) => {
      const qty = Number(it.qty || 0);
      const rate = Number(it.rate || 0);

      const gstPercent = Number(it.igstPercent || 0);
      const netWt = Number(it.netWt || 0);
      const discountPercent = Number(it.discountPercent || 0);

      const totalQty = round2(qty);

      // Amount
      const grossAmount = round2(qty * rate);

      // Discount
      const discountAmt = round2((grossAmount * discountPercent) / 100);

      const taxableAmount = round2(grossAmount - discountAmt);

      // GST Amount
      const gstAmount = round2((taxableAmount * gstPercent) / 100);

      const subTotal = round2(taxableAmount + gstAmount);

      const roundedTotal = Math.round(subTotal);

      const roundOff = round2(roundedTotal - subTotal);

      const totalAmt = round2(subTotal + roundOff);

      // Final Total Amount

      return {
        ...it,
        lineKey: it.lineKey || idx + 1,

        totalQty,
        grossAmount,
        discountAmt,
        gstAmount,
        totalAmt,
        roundOff,
        totalNetWt: (netWt * qty) / 1000,
      };
    });

    const orderTotals = {
      // Total Quantity
      totalQty: round2(
        items.reduce((sum, item) => sum + Number(item.qty || 0), 0),
      ),
      totalNetWt: round2(
        items.reduce((sum, item) => sum + Number(item.totalNetWt || 0), 0),
      ),
      totalAmount: round2(
        items.reduce((sum, item) => sum + Number(item.grossAmount || 0), 0),
      ),
      totalGSTAmount: round2(
        items.reduce((sum, item) => sum + Number(item.gstAmount || 0), 0),
      ),
      // Total Gross Amount = Sum of all item Total Amounts
      totalGrossAmount: round2(
        items.reduce((sum, item) => sum + Number(item.totalAmt || 0), 0),
      ),
    };

    return {
      items,
      orderTotals,
    };
  };

  // on form values change, recompute derived fields and set them back

  const handleExport = async () => {
    try {
      const fullData = await getPurchaseContract();

      const exportRows = [];

      fullData.forEach((record) => {
        record.items?.forEach((item) => {
          exportRows.push({
            "Supplier Name": record.vendor_name,
            "Plant Name": record.plant_name,
            "Contract Date": record.created_at, // or contract_date if exists
            "Start Date": record.from_date,
            "End Date": record.to_date,

            "Item Name": item.item_name,
            "Item Code": item.hsn_code,
            Qty: item.qty,
            "Free Qty": item.free_qty,
            "Total Qty": item.total_qty,
            UOM: item.uom,
            Rate: item.rate,

            "Discount %": item.discount_percent,
            "Gross Amount (₹)": item.gross_amount,
            "Discount Amt (₹)": item.discount_amount,

            "SGST %": item.sgst_percent,
            "CGST %": item.cgst_percent,
            "IGST %": item.igst_percent,

            "Total Amount (₹)": item.total_amount,

            "Order Total Qty": record.total_qty,
            "Total Gross Amount": record.gross_amount,
            "Total Discount (₹)": record.total_discount,
            "Total GST (₹)": record.total_gst_amount,

            Status: record.status,
          });
        });
      });

      exportToExcel(exportRows, "All_Purchase_Contract_Details", "SoudaData");
    } catch (error) {
      console.error("Export failed:", error);
    }
  };

  // ---------- Form submit ----------
  const handleFormSubmit = async (values) => {
    try {
      console.log("FORM VALUES", JSON.stringify(values, null, 2));
      const orderTotals = values.orderTotals || {};
      const validItems = (values.items || []).filter(
        (it) =>
          it?.item_name && Number(it.qty || 0) > 0 && Number(it.rate || 0) > 0,
      );

      const payload = {
        organisation: currentOrgId,
        vendor: values.vendor,
        company_group_id: selectedCompanyGroupId, // assuming company group is same as vendor for now
        vendor_name: values.vendor_name,
        plant: values.plant,
        plant_name: values.plant_name,
        created_date: values.soudaDate
          ? dayjs(values.soudaDate).format("YYYY-MM-DD")
          : null,

        from_date: dayjs(values.from_date).format("YYYY-MM-DD"),
        to_date: dayjs(values.to_date).format("YYYY-MM-DD"),

        total_qty: round2(orderTotals.totalQty),
        gross_amount: round2(orderTotals.totalGrossAmount),
        total_discount: 0,
        total_gst_amount: 0,
        total_amount: round2(orderTotals.totalGrossAmount),
        grand_total: round2(orderTotals.totalGrossAmount),
        totalNetWt: round2(orderTotals.totalNetWt),
        items: validItems.map((it) => ({
          product: it.product_id,
          uom: it.base_unit || null,

          qty: round2(it.qty),
          // free_qty: round2(it.freeQty),
          total_qty: round2(it.totalQty),

          rate: round2(it.rate),
          item_name: it.item_name || "",
          hsn_id: it.hsn_id || null,
          hsn_code: it.hsn_code || "",

          discount_percent: round2(it.discountPercent),
          discount_amount: round2(it.discountAmt),

          gross_amount: round2(it.grossAmount),
          net_weight: round2(it.netWt),
          sgst_percent: round2(it.sgstPercent),
          cgst_percent: round2(it.cgstPercent),
          igst_percent: round2(it.igstPercent),

          total_gst_amount: round2(it.totalGST),
          roundoff: round2(it.roundOff),
          total_amount: round2(it.totalAmt),
        })),
      };

      console.log("FINAL PAYLOAD:", payload);
      await addPurchaseContract(payload);

      await fetchPurchaseContracts();
      setIsAddModalOpen(false);
      addForm.resetFields(); // 👈 add karo, add form reset bhi missing tha
      alert("Purchase Contract created successfully");
    } catch (error) {
      console.error("Failed to create purchase contract", error);
      console.error("Backend error response:", error?.response?.data);
      const errorMessage = extractBackendErrorMessage(
        error,
        "Failed to create Purchase Contract",
      );
      message.error(errorMessage);
      alert(errorMessage);
    }
  };

  // An inactive item (Item Master status) cannot go on a contract; the item a line of this contract already has
  // stays in its own dropdown (an old contract keeps its history)
  const usableProducts = (currentProductId) =>
    products.filter(
      (p) => p.is_active !== false || (currentProductId && p.id === currentProductId),
    );

  const ItemsList = ({ form, disabled = false }) => (
    <Form.List name="items">
      {(fields, { add, remove }) => {
        const handleAutoAddRow = () => {
          const getAvailableProducts = (currentFieldName) => {
            const allItems = form.getFieldValue("items") || [];
            const selectedIds = allItems
              .filter((_, idx) => idx !== currentFieldName)
              .map((it) => it?.product_id)
              .filter(Boolean);

            return usableProducts(allItems[currentFieldName]?.product_id).filter(
              (p) => !selectedIds.includes(p.id),
            );
          };

          const items = form.getFieldValue("items") || [];

          const lastItem = items[items.length - 1];
          const nextIndex = items.length;
          if (
            lastItem?.item_name &&
            Number(lastItem?.qty) > 0 &&
            Number(lastItem?.rate) > 0 &&
            items.filter((i) => !i?.item_name && !i?.qty && !i?.rate).length ===
              0
          ) {
            add({
              lineKey: Date.now(),

              qty: 0,
              rate: 0,

              grossAmount: 0,
              gstAmount: 0,
              totalAmt: 0,
            });
            setTimeout(() => {
              setItemDropdownIndex(nextIndex);
              setTimeout(() => {
                const selectEl = itemRefs.current[nextIndex];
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
        // 👇 Ye helper function add karo
        const getAvailableProducts = (currentFieldName) => {
          const allItems = form.getFieldValue("items") || [];
          const selectedIds = allItems
            .filter((_, idx) => idx !== currentFieldName)
            .map((it) => it?.product_id)
            .filter(Boolean);

          return usableProducts(allItems[currentFieldName]?.product_id).filter(
            (p) => !selectedIds.includes(p.id),
          );
        };
        return (
          <>
            <div className="mb-2 flex justify-between items-center">
              <h6 className="text-amber-500">Items</h6>
              {/* {!disabled && (
                <Button
                  type="dashed"
                  icon={<PlusOutlined />}
                  onClick={() =>
                    add({
                      lineKey: new Date().getTime(),
                      item: undefined,

                      qty: 0,
                      // freeQty: 0,
                      totalQty: 0,
                      rate: 0,
                      discountPercent: 0,
                      discountAmt: 0,
                      grossAmount: 0,
                      base_unit: null,
                    })
                  }
                >
                  Add Item
                </Button>
              )} */}
            </div>
            <Row gutter={12} className=" pb-1 mb-0">
              <Col span={6}>Item Name</Col>
              <Col span={2}>Qty</Col>
              <Col span={2}>Unit</Col>
              <Col span={2}>Net Wet(Ton)</Col>
              <Col span={2}>GST %</Col>
              <Col span={2}>Rate</Col>
              <Col span={2}>Amount</Col>
              <Col span={2}>GST Amount</Col>
              <Col span={1}>Ro. Off</Col>
              <Col span={2}>Total Amount</Col>
              <Col span={1}></Col>
            </Row>
            {fields.map((field, index) => (
              <div key={field.key} className="mb-5">
                <Row gutter={12} align="middle">
                  <Col span={6}>
                    <Form.Item
                      {...field}
                      name={[field.name, "item_name"]}
                      style={{ marginBottom: 0 }}
                    >
                      <Select
                        ref={(el) => (itemRefs.current[field.name] = el)}
                        showSearch
                        open={itemDropdownIndex === field.name}
                        onFocus={() => setItemDropdownIndex(field.name)}
                        onDropdownVisibleChange={(visible) => {
                          if (!visible) setItemDropdownIndex(null);
                        }}
                        allowClear
                        optionFilterProp="children"
                        filterOption={(input, option) =>
                          (option?.children ?? "")
                            .toLowerCase()
                            .includes(input.toLowerCase())
                        }
                        placeholder={
                          !selectedVendor
                            ? "Select supplier first"
                            : "Select Item"
                        }
                        disabled={
                          !selectedVendor || products.length === 0 || disabled
                        }
                        onChange={(productId) => {
                          const selected = products.find(
                            (p) => p.id === productId,
                          );
                          const gstPercent =
                            Number(selected?.cgst || 0) +
                            Number(selected?.sgst || 0);
                          form.setFields([
                            {
                              name: ["items", field.name, "product_id"],
                              value: selected?.id,
                            },
                            {
                              name: ["items", field.name, "item_name"],
                              value: selected?.name || "",
                            },
                            {
                              name: ["items", field.name, "base_unit"],
                              value: selected?.base_unit || "",
                            },
                            {
                              name: ["items", field.name, "igstPercent"],
                              value: gstPercent,
                            },

                            // optional
                            {
                              name: ["items", field.name, "netWt"],
                              value: selected?.net_weight || 0,
                            },

                            {
                              name: ["items", field.name, "hsn_code"],
                              value: selected?.hsn_code_value || "",
                            },
                            {
                              name: ["items", field.name, "hsn_id"],
                              value: selected?.hsn_code || null,
                            },
                          ]);
                          setTimeout(() => {
                            const qtyInput =
                              qtyRefs.current[field.name]?.input ||
                              qtyRefs.current[field.name];

                            qtyInput?.focus();

                            if (qtyInput?.select) {
                              qtyInput.select();
                            }
                          }, 100);
                        }}
                      >
                        {getAvailableProducts(field.name).map(
                          (
                            p, // 👈 change here
                          ) => (
                            <Select.Option key={p.id} value={p.id}>
                              {p.name}
                            </Select.Option>
                          ),
                        )}
                      </Select>
                    </Form.Item>
                  </Col>

                  {/* FIX: Qty with proper validation */}
                  <Col span={2}>
                    <Form.Item
                      {...field}
                      name={[field.name, "qty"]}
                      style={{ marginBottom: 0 }}
                      rules={[
                        {
                          validator: (_, value) =>
                            value >= 0
                              ? Promise.resolve()
                              : Promise.reject("Enter valid positive number"),
                        },
                      ]}
                    >
                      <Input
                        ref={(el) => (qtyRefs.current[field.name] = el)}
                        disabled={disabled}
                        onChange={() => {
                          const all = form.getFieldsValue();

                          const computed = computeAllFromFormValues(all || {});

                          form.setFieldsValue({
                            items: computed.items,
                            orderTotals: computed.orderTotals,
                          });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === "Tab") {
                            e.preventDefault();

                            const rateInput =
                              rateRefs.current[
                                field.name
                              ]?.nativeElement?.querySelector("input");

                            rateInput?.focus();
                            rateInput?.select();
                          }
                        }}
                        className="w-full!"
                      />
                    </Form.Item>
                  </Col>

                  <Col span={2}>
                    <Form.Item
                      {...field}
                      name={[field.name, "base_unit"]}
                      style={{ marginBottom: 0 }}
                    >
                      <Input disabled />
                    </Form.Item>
                  </Col>
                  <Col span={2}>
                    <Form.Item
                      name={[field.name, "totalNetWt"]}
                      style={{ marginBottom: 0 }}
                    >
                      <InputNumber
                        className="w-full!"
                        disabled
                        precision={3}
                        formatter={(value) =>
                          value !== undefined
                            ? Number(value).toFixed(3)
                            : "0.000"
                        }
                      />
                    </Form.Item>
                  </Col>
                  <Col span={2}>
                    <Form.Item
                      name={[field.name, "igstPercent"]}
                      style={{ marginBottom: 0 }}
                    >
                      <Input disabled />
                    </Form.Item>
                  </Col>

                  {/* FIX: Rate with proper validation */}
                  <Col span={2}>
                    <Form.Item
                      {...field}
                      name={[field.name, "rate"]}
                      fieldKey={[field.fieldKey, "rate"]}
                      style={{ marginBottom: 0 }}
                    >
                      <InputNumber
                        ref={(el) => (rateRefs.current[field.name] = el)}
                        onFocus={(e) => {
                          setTimeout(() => e.target.select(), 0);
                        }}
                        {...positiveNumberInputProps}
                        disabled={disabled}
                        precision={2}
                        // keeps the trailing zero: 120.90, not 120.9
                        formatter={fixedDecimalsFormatter(2)}
                        step={0.01}
                        defaultValue={0}
                        onChange={() => {
                          const all = form.getFieldsValue();

                          const computed = computeAllFromFormValues(all || {});

                          form.setFieldsValue({
                            items: computed.items,
                            orderTotals: computed.orderTotals,
                          });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Tab" || e.key === "Enter") {
                            e.preventDefault();

                            handleAutoAddRow();
                          }
                        }}
                        className="w-full!"
                      />
                    </Form.Item>
                  </Col>

                  <Col span={2}>
                    <Form.Item
                      {...field}
                      name={[field.name, "grossAmount"]}
                      fieldKey={[field.fieldKey, "grossAmount"]}
                      style={{ marginBottom: 0 }}
                    >
                      <InputNumber
                        className="w-full!"
                        disabled
                        formatter={(value) =>
                          value !== undefined
                            ? Number(value).toFixed(2)
                            : "0.00"
                        }
                      />
                    </Form.Item>
                  </Col>
                  <Col span={2}>
                    <Form.Item
                      {...field}
                      name={[field.name, "gstAmount"]}
                      fieldKey={[field.fieldKey, "gstAmount"]}
                      style={{ marginBottom: 0 }}
                    >
                      <InputNumber
                        className="w-full!"
                        disabled
                        formatter={(value) =>
                          value !== undefined
                            ? Number(value).toFixed(2)
                            : "0.00"
                        }
                      />
                    </Form.Item>
                  </Col>
                  <Col span={1}>
                    <Form.Item
                      {...field}
                      name={[field.name, "roundOff"]}
                      style={{ marginBottom: 0 }}
                    >
                      <InputNumber
                        className="w-full!"
                        disabled
                        formatter={(value) =>
                          value !== undefined
                            ? Number(value).toFixed(2)
                            : "0.00"
                        }
                      />
                    </Form.Item>
                  </Col>
                  <Col span={2}>
                    <Form.Item
                      {...field}
                      name={[field.name, "totalAmt"]}
                      fieldKey={[field.fieldKey, "totalAmt"]}
                      style={{ marginBottom: 0 }}
                    >
                      <InputNumber
                        className="w-full!"
                        disabled
                        formatter={(value) =>
                          value !== undefined
                            ? Number(value).toFixed(2)
                            : "0.00"
                        }
                      />
                    </Form.Item>
                  </Col>
                  <Col span={1}>
                    <Form.Item style={{ marginBottom: 0 }}>
                      <Button
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => remove(field.name)}
                        disabled={disabled}
                      />
                    </Form.Item>
                  </Col>
                </Row>
              </div>
            ))}
          </>
        );
      }}
    </Form.List>
  );
  // ---------- Combined form content (Basic Info, Items, Tax) ----------
  // statusDropdown ({ open, onClose }): only the edit window of the Approve button passes it, to keep the Status list open
  const RenderFormBody = ({ form, disabled = false, statusDropdown }) => (
    <>
      <Card
        size="small"
        style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
        bodyStyle={{ padding: 12 }}
      >
        <h6 className="text-amber-500">Basic Information</h6>
        <Row gutter={16}>
          <Col span={6}>
            <Form.Item
              label="Supplier Name"
              name="vendor"
              rules={[{ required: true }]}
            >
              <Select
                placeholder="Select Supplier"
                showSearch
                optionFilterProp="label"
                onChange={async (vendorId) => {
                  try {
                    setSelectedVendor(vendorId);

                    const detail = await getVendorDetails(vendorId);

                    console.log("VENDOR DETAILS", detail);

                    // Plant Name list = the plants of this supplier; the first one is pre-selected, the user can change it
                    const supplierPlants = (detail?.plants || []).map((p) => ({
                      id: p.id,
                      name: p.plant_name || p.name || "",
                    }));
                    setPlants(supplierPlants);

                    form.setFieldsValue({
                      company_group_name: detail?.company_group_name || "",

                      plant: supplierPlants[0]?.id || null,

                      plant_name: supplierPlants[0]?.name || "",
                    });

                    setSelectedCompanyGroupId(detail?.company_group_id || null);

                    // Load products using COMPANY GROUP ID
                    const productRes = await getProductsByCompany(
                      detail?.company_group_id,
                    );

                    console.log("PRODUCT RESPONSE", productRes);

                    setProducts(productRes?.products || []);
                    setTimeout(() => {
                      contractDateRef.current?.focus();
                    }, 100);
                    form.setFieldsValue({
                      company_group_name: detail?.company_group_name || "",
                      plant: supplierPlants[0]?.id || null,
                      plant_name: supplierPlants[0]?.name || "",

                      items: [
                        {
                          lineKey: Date.now(),
                          qty: 0,
                          rate: 0,
                        },
                      ],
                    });
                  } catch (error) {
                    console.error(error);
                  }
                }}
                disabled={isViewModalOpen}
              >
                {vendors.map((v) => (
                  <Select.Option key={v.id} value={v.id} label={v.name}>
                    {v.name}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
          </Col>
          <Col span={3}>
            <Form.Item label="Company Group" name="company_group_name">
              <Input disabled />
            </Form.Item>
          </Col>
          <Col span={3}>
            {/* The plants of the chosen supplier. A contract that lost its plant shows an empty list here: pick it and Update */}
            <Form.Item
              label="Plant Name"
              name="plant"
              rules={[
                {
                  required: !disabled && plants.length > 0,
                  message: "Select Plant",
                },
              ]}
            >
              <Select
                placeholder="Select Plant"
                showSearch
                optionFilterProp="label"
                disabled={disabled || isViewModalOpen}
                onChange={(plantId) =>
                  form.setFieldsValue({
                    plant_name:
                      plants.find((p) => String(p.id) === String(plantId))
                        ?.name || "",
                  })
                }
              >
                {plants.map((p) => (
                  <Select.Option key={p.id} value={p.id} label={p.name}>
                    {p.name}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
          </Col>
          <Form.Item name="plant_name" hidden>
            <Input />
          </Form.Item>
          <Col span={3}>
            <Form.Item
              label="Contract Date"
              name="soudaDate"
              initialValue={dayjs()}
            >
              <AppDatePicker
                ref={contractDateRef}
                disabledDate={(current) => {
                  // ✅ Aaj ke baad ki date disable
                  if (current && current.isAfter(dayjs(), "day")) {
                    return true;
                  }
                  // ✅ Financial year ke bahar ki date bhi disable
                  return createFinancialYearDisabledDate(selectedFY)(current);
                }}
                onTabComplete={() => {
                  setTimeout(() => validFromRef.current?.focus(), 50);
                }}
              />
            </Form.Item>
          </Col>

          {/* REMOVED Delivery Date; ADDED Start / End */}
          <Col span={3}>
            <Form.Item
              label="Valid From"
              name="from_date"
              initialValue={dayjs()}
            >
              <AppDatePicker
                ref={validFromRef}
                disabledDate={createFinancialYearDisabledDate(selectedFY)}
                onTabComplete={() => {
                  setTimeout(() => validToRef.current?.focus(), 50); // ← was validFromRef
                }}
              />
            </Form.Item>
          </Col>

          <Col span={3}>
            <Form.Item
              label="Valid To"
              name="to_date"
              initialValue={dayjs()}
              rules={[
                {
                  validator: (_, value) => {
                    const fromDate = form.getFieldValue("from_date");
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
                  const fromDate = form.getFieldValue("from_date");
                  if (
                    fromDate &&
                    current &&
                    current.isBefore(dayjs(fromDate), "day")
                  ) {
                    return true;
                  }
                  return createFinancialYearDisabledDate(selectedFY)(current);
                }}
                onTabComplete={() => {
                  setItemDropdownIndex(0);
                  setTimeout(() => {
                    const selectEl = itemRefs.current[0];
                    selectEl?.focus();
                    const inputEl =
                      selectEl?.nativeElement?.querySelector("input");
                    inputEl?.focus();
                  }, 100); // 👈 50ms se 100ms — render ka time do
                }}
              />
            </Form.Item>
          </Col>
          <Col span={3}>
            <Form.Item
              label="Status"
              name="status"
              rules={[{ required: true }]}
            >
              <Select
                ref={statusDropdown ? statusSelectRef : undefined}
                placeholder="Select Status"
                // controlled only while the Approve button keeps the list open; otherwise the Select opens / closes by itself
                open={statusDropdown?.open || undefined}
                onOpenChange={(isOpen) => {
                  if (!isOpen) statusDropdown?.onClose();
                }}
                disabled={
                  disabled ||
                  isAddModalOpen ||
                  (isEditModalOpen && selectedRecord?.status === "Approved")
                }
              >
                {statusOptions.map((opt) => (
                  <Option key={opt} value={opt}>
                    {opt}
                  </Option>
                ))}
              </Select>
            </Form.Item>
          </Col>
        </Row>
      </Card>

      <Card
        size="small"
        style={{ marginBottom: 12, border: "1px solid #FDE68A" }}
        bodyStyle={{ padding: 12 }}
      >
        <ItemsList form={form} disabled={disabled} />
      </Card>

      {/* Optional order-level totals display (read-only) */}
      <Card
        size="small"
        style={{ border: "1px solid #FDE68A" }}
        bodyStyle={{ padding: 12 }}
      >
        {/* <h6 className="text-amber-500">Totals</h6> */}
        <Row gutter={12}>
          <Col span={6}>
            <span className="text-amber-700 font-bold text-2xl">
              Gross Total
            </span>
          </Col>
          <Col span={2}>
            <Form.Item name={["orderTotals", "totalQty"]}>
              <InputNumber disabled className="w-full!" />
            </Form.Item>
          </Col>
          <Col span={2}></Col>
          <Col span={2}>
            <Form.Item name={["orderTotals", "totalNetWt"]}>
              <InputNumber
                className="w-full!"
                disabled
                precision={3}
                formatter={(value) =>
                  value !== undefined ? Number(value).toFixed(3) : "0.000"
                }
              />
            </Form.Item>
          </Col>
          <Col span={2}></Col>
          <Col span={2}></Col>

          <Col span={2}>
            <Form.Item name={["orderTotals", "totalAmount"]}>
              <InputNumber
                className="w-full!"
                disabled
                formatter={(value) =>
                  value !== undefined ? Number(value).toFixed(2) : "0.00"
                }
              />
            </Form.Item>
          </Col>

          <Col span={2}>
            <Form.Item name={["orderTotals", "totalGSTAmount"]}>
              <InputNumber
                className="w-full!"
                disabled
                formatter={(value) =>
                  value !== undefined ? Number(value).toFixed(2) : "0.00"
                }
              />
            </Form.Item>
          </Col>
          <Col span={1}></Col>

          <Col span={2}>
            <Form.Item name={["orderTotals", "totalGrossAmount"]}>
              <InputNumber
                className="w-full!"
                disabled
                formatter={(value) =>
                  value !== undefined ? Number(value).toFixed(2) : "0.00"
                }
              />
            </Form.Item>
          </Col>
        </Row>
      </Card>
    </>
  );

  return (
    <div>
      {/* Header */}
      <div className="flex justify-between items-center mb-4">
        <div className="flex gap-2">
          <Input
            prefix={<SearchOutlined className="text-amber-600!" />}
            placeholder="Search..."
            className="w-64! border-amber-300!"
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
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
            onClick={() => {
              setSearchText("");
              setUsageFilter("all");
              fetchPurchaseContracts();
            }}
          >
            Reset
          </Button>
        </div>

        <div className="flex gap-2">
          <Button
            icon={<DownloadOutlined />}
            onClick={handleExport}
            className="border-amber-400! text-amber-700! hover:bg-amber-100!"
          >
            Export
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="bg-amber-500! hover:bg-amber-600! border-none!"
            onClick={() => {
              addForm.resetFields();
              setPlants([]);
              // initialize an empty item row
              addForm.setFieldsValue({
                status: "Pending",
                items: [
                  {
                    lineKey: new Date().getTime(),
                    item: undefined,

                    qty: 0,
                    // freeQty: 0,
                    totalQty: 0,
                    rate: 0,
                    discountPercent: 0,
                    grossAmount: 0,
                    base_unit: null,
                    sgstPercent: 0,
                    cgstPercent: 0,
                    igstPercent: 0,
                    tcsAmt: 0,
                  },
                ],
                orderTotals: {
                  totalQty: 0,
                  totalGrossAmount: 0,
                },
                soudaDate: dayjs(),
              });
              setIsAddModalOpen(true);
            }}
          >
            Add New
          </Button>
        </div>
      </div>

      {/* Table */}

      <div className="border border-amber-300 rounded-lg p-4 shadow-md bg-white">
        <h2 className="text-lg font-semibold text-amber-700 mb-0">
          Purchase Contract Records
        </h2>
        <Table
          columns={columns}
          dataSource={visibleData}
          loading={loading}
          pagination={false}
          rowKey="key"
          size="small"
          scroll={{
            x: 1500,
            y: 650,
          }}
          className="[&_.ant-table-cell]:!px-2 [&_.ant-table-cell]:!py-1 [&_.ant-table-thead_th]:!py-1.5"
        />
      </div>

      {/* Add Modal */}
      <Modal
        title={
          <div className="flex justify-between items-center">
            <span className="text-amber-700 text-2xl font-semibold">
              Add New Purchase Contract{" "}
            </span>
          </div>
        }
        open={isAddModalOpen}
        onCancel={() => {
          addForm.resetFields();

          setIsAddModalOpen(false);
        }}
        footer={null}
        width={1600}
      >
        <Form
          form={addForm}
          layout="vertical"
          onFinish={(vals) => handleFormSubmit(vals, "add")}
        >
          <RenderFormBody form={addForm} disabled={false} />
          <div className="flex justify-end gap-2 mt-4">
            <Button
              onClick={() => setIsAddModalOpen(false)}
              className="border-amber-400! text-amber-700! hover:bg-amber-100!"
            >
              Cancel
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              className="bg-amber-500! border-none!"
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
            Edit Purchase Contract
            {selectedRecord?.souda_number
              ? ` (${selectedRecord.souda_number})`
              : ""}
          </span>
        }
        open={isEditModalOpen}
        // Approve button: once the window is fully open, its Status list opens
        afterOpenChange={(opened) => setStatusDropdownOpen(opened && isApproving)}
        onCancel={() => {
          editForm.resetFields();
          setIsEditModalOpen(false);
        }}
        footer={null}
        width={1600}
      >
        <Form
          form={editForm}
          layout="vertical"
          onFinish={handleEditSubmit} // ✅ THIS IS WHERE YOU ADD
        >
          {isApproving && selectedRecord?.status === "Pending" && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message="This contract is waiting for approval. Check it, choose the Status (Approved or Rejected) and click Update. Close this window to keep it Pending."
            />
          )}
          {selectedRecord?.status === "Approved" && (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 12 }}
              message="This contract is approved. You can correct the dates, qty and rate. Qty cannot go below what purchase invoices have already used, and an item that an invoice used cannot be removed."
            />
          )}
          <RenderFormBody
            form={editForm}
            disabled={false}
            statusDropdown={{
              open: statusDropdownOpen,
              onClose: () => setStatusDropdownOpen(false),
            }}
          />

          <div className="flex justify-end gap-2 mt-4">
            <Button onClick={() => setIsEditModalOpen(false)}>Cancel</Button>

            <Button
              type="primary"
              htmlType="submit"
              className="bg-amber-500! border-none"
            >
              Update
            </Button>
          </div>
        </Form>
      </Modal>

      {/* View Modal */}
      <Modal
        title={
          <span className="text-amber-700 text-2xl font-semibold">
            View Purchase Contract
          </span>
        }
        open={isViewModalOpen}
        onCancel={() => {
          viewForm.resetFields();
          setIsViewModalOpen(false);
        }}
        footer={null}
        width={1600}
      >
        <Form form={viewForm} layout="vertical">
          <RenderFormBody form={viewForm} disabled={true} />
        </Form>
      </Modal>
      <Modal
        title="Extend Purchase Contract"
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
