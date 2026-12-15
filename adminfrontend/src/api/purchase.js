import api from "./axios";

import useSessionStore from "../store/sessionStore";

//dashboard
export const getDashboardData = async () => {
  const currentOrgId = useSessionStore.getState().currentOrgId;

  const res = await api.get(`/purchase/dashboard/`, {
    params: {
      organisation: currentOrgId,
    },
  });

  return res.data.data; // directly return "data"
};

//  PURCHASE CONTRACTS
//fetch all purchase contracts
export const getPurchaseContract = async () => {
  const {currentOrgId,selectedFY} = useSessionStore.getState();

  const res = await api.get("/purchase/contracts/", {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
}

export const getPurchaseValidContractGroups = async () => {
  const { currentOrgId, selectedFY } = useSessionStore.getState();
  const res = await api.get("/purchase/contracts/approved-dropdown/", {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
};


export const getCompanies = async () => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/vendors/company-groups/", {
    params: { organisation: currentOrgId },
  });
  return res.data;
};

export const getProductsByCompany = async (companyId) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/product/products/by-company-group/", {
    params: {
      organisation: currentOrgId,
      company_group: companyId,
    },
  });
  return res.data;
};
//fetch purchase contract by id
export const getPurchaseContractById = async (contractId) => {
  const {currentOrgId,selectedFY} = useSessionStore.getState();

  const res = await api.get(`/purchase/contracts/${contractId}/`, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
}
//fetch all vendor
export const getAllVendor = async () => {
  const res = await api.get("/vendors/vendors/");
  return res.data;
}

// fetch plants for a specific vendor
export const getPlantsByVendor = async (vendorId) => {
  const res = await api.get("vendors/vendor-plants/", {
    params: { vendor_id: vendorId },
  });
  return res.data; // expected: array of plants for this vendor
};

//fetch all Product
export const getproductbyVendor = async (vendorId) => {
  const res = await api.get(`/product/products/by-vendor`, {
    params: { vendor: vendorId }
  });
  return res.data;
}
// add purchase contract
export const addPurchaseContract = async (payload) => {
  const {currentOrgId,selectedFY} = useSessionStore.getState();
  const res = await api.post("/purchase/contracts/", payload, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
};

// delete purchase contract
export const deletePurchaseContract = async (contractId) => {
  const {currentOrgId,selectedFY} = useSessionStore.getState();
  const res = await api.delete(`/purchase/contracts/${contractId}/`, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
};
 //update purchase contract
export const updatePurchaseContract = async (contractId, payload) => {
  const {currentOrgId,selectedFY} = useSessionStore.getState();
  const res = await api.put(`/purchase/contracts/${contractId}/`,payload, {
    
    params: { organisation: currentOrgId, financial_year: selectedFY }  
  });

  return res.data;
};

// PURCHASE ORDERS


// create purchase order api
export const createpurchaseOrder = async (payload) => {
    const {currentOrgId,selectedFY} = useSessionStore.getState();
    const res =  await api.post("/purchase/sales-contract-orders/",payload,{
      params: { organisation: currentOrgId, financial_year: selectedFY },
     
    });
    return res.data;
}

export const filterPurchaseContracOrder = async (data) => {
    const {currentOrgId,selectedFY} = useSessionStore.getState();
  const res = await api.get(`/purchase/sales-contract-orders/available-contracts/`,{
    params: { organisation: currentOrgId, financial_year: selectedFY,start_date:data.startdate,end_date:data.enddate }
  });
  return res.data; 
}

export const getPurchaseSalesContractOrders = async () => {
  const { currentOrgId, selectedFY } = useSessionStore.getState();
  const res = await api.get("/purchase/sales-contract-orders/", {
    params: { organisation: currentOrgId, financial_year: selectedFY },
  });
  return res.data;
}

export const getPurchaseSalesContractOrderById = async (orderId) => {
  const { currentOrgId, selectedFY } = useSessionStore.getState();
  const res = await api.get(`/purchase/sales-contract-orders/${orderId}/`, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
}

export const updatePurchaseSalesContractOrder = async (orderId, payload) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.patch(`/purchase/sales-contract-orders/${orderId}/`, payload, {
    params: { organisation: currentOrgId }
  });
  return res.data;
}

// download purchase order (sales-contract-order) PDF
export const downloadPurchaseOrderPDF = async (orderId) => {
  const { currentOrgId } = useSessionStore.getState();

  const res = await api.get(
    `/purchase/sales-contract-orders/${orderId}/download-pdf/`,
    {
      params: { organisation: currentOrgId },
      responseType: "blob",
    },
  );

  const url = window.URL.createObjectURL(
    new Blob([res.data], { type: "application/pdf" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `purchase_order_${orderId}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);

  return res.data;
};

//fetch all purchase orders
export const getPurchaseOrder = async () => {
  const {currentOrgId,selectedFY} = useSessionStore.getState();
  const res = await api.get("/purchase/orders/", {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
}
//fetch all purchase souda
export const getSoudaByContractId = async (contractId) => {
  const {currentOrgId,selectedFY} = useSessionStore.getState();
  const res = await api.get(`/purchase/contracts/${contractId}/`, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
}

//add purchase order
export const addPurchaseOrder = async (payload) => {
  const { currentOrgId, selectedFY } = useSessionStore.getState(); // ✅ destructure

  const res = await api.post(
    "/purchase/orders/",
    payload,
    {
      params: {
        organisation: currentOrgId,
        
        // ✅ real UUID
        financial_year: selectedFY,
      },
    }
  );

  return res.data;
};

//get purchase order by id
export const getPurchaseOrderById = async (orderId) => {
  const { currentOrgId, selectedFY } = useSessionStore.getState(); // ✅ destructure
  const res = await api.get(`/purchase/orders/${orderId}/`, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
};

//update purchase order
export const updatePurchaseOrder = async (orderId, payload) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState(); 
  const res = await api.put(
    `/purchase/orders/${orderId}/`,
    payload,
    {
      params: {
        organisation: currentOrgId, 
        financial_year: selectedFY,
      },
    }
  );
  return res.data;
}
// fetch all sales orders for dropdown (by vendor)
export const getAllSalesOrder = async (company_group_id) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();

  const res = await api.get("/sales/orders/by-vendor/", {
    params: {
      organisation: currentOrgId,
      company_group_id: company_group_id,
      financial_year: selectedFY,
    },
  });

  return res.data;
};


// PURCHASE INVOICES
//fetch all purchase invoices
export const getPurchaseInvoice = async () => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.get("/purchase/invoices/", {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
};
//Transport Assignments
//add Transport Assignments
export const addPurchaseInvoice = async (payload) => {
  const currentOrgId = useSessionStore.getState().currentOrgId;
  const res = await api.post("/purchase/invoices/", payload, {
    params: { organisation: currentOrgId }
  });
  return res.data;
}
//fetch Purchase Invoice by id
export const getPurchaseInvoiceById = async (invoiceId) => {
  const { currentOrgId, selectedFY } = useSessionStore.getState();
  const res = await api.get(`/purchase/invoices/${invoiceId}/`, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
};


//Assign dropdown
export const getAllTransport = async () => {
  const { currentOrgId } = useSessionStore.getState();
  try {
    const res = await api.get("/transport/transporters/", {
      params: currentOrgId ? { organisation: currentOrgId } : {},
    });
    return res.data;
  } catch (err) {
    try {
      const fallbackRes = await api.get("/transport/dropdown/transporters/");
      return fallbackRes.data;
    } catch {
      return [];
    }
  }
};

//Assign to transport
export const addAssignment= async (payload) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.post("/transport/assignments/", payload, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
}
///Purchase Invoice 

//fetch purchase invoice by id
export const getInvoiceById = async (invoiceId) => {
  const res = await api.get(`/purchase/vendor-purchase-invoices/${invoiceId}/`);
  return res.data;
};
//fetch all purchase invoice 
export const getAllInvoice = async () => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.get(`/purchase/vendor-purchase-invoices/`, {
    params: { organisation: currentOrgId, financial_year: selectedFY },
  });
  return res.data;
};
//add purchase invoice

export const addInvoice = async (payload) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();

  const res = await api.post(
    `purchase/vendor-purchase-invoices/`,
    payload,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
      params: { organisation: currentOrgId, financial_year: selectedFY },
    }
  );

  return res.data;
};
//update purchase invoice
export const updateInvoice = async (invoiceId, payload) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.put(
    `purchase/vendor-purchase-invoices/${invoiceId}/`,
    payload,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
      params: { organisation: currentOrgId, financial_year: selectedFY },
    }
  );
  return res.data;
};

// PURCHASE RETURNS
//fetch deliverd advices for dropdown
export const getDeliveredAdvice = async () => {
  const res = await api.get("/purchase/returns/delivered-loading-advice-dropdown/");
  return res.data;
}

//fetch deliverd advices for dropdown data by id
export const getDeliveredAdviceById = async (loadingAdviceId) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.get(
    `/purchase/returns/loading-advice-prefill/`,
    {
      params: {
        loading_advice_id: loadingAdviceId,
        organisation: currentOrgId,
        financial_year: selectedFY,
      },
    }
  );
  return res.data;
};

//fetch all purchase returns
export const getPurchaseReturn = async () => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.get("purchase/returns/", {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
}
//add purchase return
export const addPurchaseReturn = async (payload) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.post("/purchase/returns/", payload, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
}
//fetch purchase return by id
export const getPurchaseReturnById = async (returnId) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.get(`/purchase/returns/${returnId}/`, {
    params: { organisation: currentOrgId, financial_year: selectedFY }
  });
  return res.data;
};
//update purchase return
export const updatePurchaseReturn = async (returnId, payload) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState(); 
  const res = await api.put(
    `/purchase/returns/${returnId}/`,
    payload,
    {
      params: {
        organisation: currentOrgId, 
        financial_year: selectedFY,
      },
    }
  );
  return res.data;
}
//loding advice
//get all loading Advices
export const getLoadingAdvice = async () => 

  {
    const { currentOrgId,selectedFY } = useSessionStore.getState();
    const res = await api.get("/transport/loading-advices/", {
      params: { organisation: currentOrgId, financial_year: selectedFY }
    }); 
    return res.data; 
  }
//get loading advice by id
export const getLoadingAdviceById = async (adviceId) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.get(`/transport/loading-advices/${adviceId}/`,
    {
      params: { organisation: currentOrgId, financial_year: selectedFY }
    }
  );
  return res.data;
}
//update loading advice
export const updateLoadingAdvice = async (adviceId, payload) => {
  const { currentOrgId,selectedFY } = useSessionStore.getState();
  const res = await api.put(
    `/transport/loading-advices/${adviceId}/`,
    payload,
    {
      params: {
        organisation: currentOrgId,
        financial_year: selectedFY,

      },
    }
  );
  return res.data;
}


// get all the venfor details for dropdown in purchase order form
export const getVendorDetails = async (vendorId) => {
  const { currentOrgId } = useSessionStore.getState();

  const res = await api.get(
    "/vendors/vendor-plants-by-vendor/",
    {
      params: {
        organisation: currentOrgId,
        vendor_id: vendorId,
      },
    }
  );

  return res.data;
};
export const getVendors = async () => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/vendors/vendors/", { params: { organisation: currentOrgId } });
  return res.data;
}

export const getVendorById = async (vendorId) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get(`/vendors/vendors/${vendorId}/`, {
    params: { organisation: currentOrgId },
  });
  return res.data;
};

// Next LR number for a supplier, built from the LS Serial set in Supplier Master (e.g. "LR/BHD/001").
// Suppliers without a serial get the default "SR/HLD/0001" series.
export const getNextPurchaseLrNo = async (vendorId) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/purchase/purchase-invoices/generate-lr-number/", {
    params: { organisation: currentOrgId, vendor: vendorId },
  });
  return res.data?.next_lr_no || res.data?.lr_no || "";
};

export const getVehiclePlacements = async () => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/transport/vehicle-placements/", {
    params: { organisation: currentOrgId },
  });
  return res.data;
};

export const updateVehiclePlacement = async (id, formData) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.patch(`/transport/vehicle-placements/${id}/`, formData, {
    headers: {
      "Content-Type": "multipart/form-data",
    },
    params: { organisation: currentOrgId },
  });
  return res.data;
};

export const getFreightDetails = async () => {
  const { currentOrgId, selectedFY } = useSessionStore.getState();
  const res = await api.get("/transport/freight-details/", {
    params: { organisation: currentOrgId, financial_year: selectedFY },
  });
  return res.data;
};

export const createFreightDetails = async (payload) => {
  const { currentOrgId, selectedFY } = useSessionStore.getState();
  const res = await api.post("/transport/freight-details/", payload, {
    params: { organisation: currentOrgId, financial_year: selectedFY },
  });
  return res.data;
};

export const updateFreightDetails = async (id, payload) => {
  const { currentOrgId, selectedFY } = useSessionStore.getState();
  const res = await api.patch(`/transport/freight-details/${id}/`, payload, {
    params: { organisation: currentOrgId, financial_year: selectedFY },
  });
  return res.data;
};

// Purchase Entry Workflow endpoints
export const getInvoiceSuppliers = async () => {
  const res = await api.get("/purchase/invoices/suppliers/");
  return res.data;
};

export const getAvailableVehicles = async (vehicleNo = "") => {
  const res = await api.get("/purchase/invoices/available-vehicles/", {
    params: vehicleNo ? { vehicle_no: vehicleNo } : {},
  });
  return res.data;
};

export const getSoudaRates = async (vendorId, itemName) => {
  const res = await api.get("/purchase/invoices/souda-rates/", {
    params: { vendor: vendorId, item_name: itemName },
  });
  return res.data;
};

export const getFreightLocations = async (place) => {
  const res = await api.get("/purchase/invoices/freight-locations/", {
    params: { place },
  });
  return res.data;
};

export const getPurchaseInvoices = async (filters = {}) => {
  const res = await api.get("/purchase/invoices/", {
    params: { ...filters },
  });
  return res.data;
};

// Live TDS preview for a purchase invoice: the supplier's cumulative purchases in the FY vs the TDS Master
// threshold. Mirrors what the server calculates when the invoice is saved (purchase/services/tds_service.py),
// so pass the same inputs the save payload carries: vendor, supplier GST / name, invoice date and grand total.
// `invoiceId` excludes the invoice being edited from the supplier's prior purchases.
export const calculatePurchaseInvoiceTds = async (
  { vendorId, supplierName, supplierGst, amount, invoiceDate, invoiceId },
  { signal } = {},
) => {
  const { currentOrgId } = useSessionStore.getState();
  const params = {
    organisation: currentOrgId,
    vendor_id: vendorId,
    amount,
  };
  if (supplierName) params.supplier_name = supplierName;
  if (supplierGst) params.supplier_gst = supplierGst;
  if (invoiceDate) params.invoice_date = invoiceDate; // DD-MM-YYYY or YYYY-MM-DD
  if (invoiceId) params.invoice_id = invoiceId;
  const res = await api.get("/purchase/invoices/calculate-tds/", {
    params,
    signal,
  });
  return res.data;
};

// File fields on a purchase invoice. When any of them holds a file the request is sent as multipart.
const INVOICE_FILE_FIELDS = ["invoice_copy", "lr_copy"];

const isUploadFile = (value) =>
  value instanceof File ||
  Boolean(value && typeof value === "object" && value.originFileObj);

// JSON body normally; multipart/form-data when a file is attached
const buildInvoiceRequestBody = (payload) => {
  const hasFile = INVOICE_FILE_FIELDS.some((field) => isUploadFile(payload[field]));
  if (!hasFile) return { dataToPost: payload, headers: {} };

  const formData = new FormData();
  Object.keys(payload).forEach((key) => {
    if (key === "items") {
      // In multipart the items must go as items[0]field keys. The server ignores one JSON string here
      // and saves the invoice without any item.
      (payload.items || []).forEach((item, index) => {
        Object.entries(item).forEach(([field, value]) => {
          if (value !== null && value !== undefined) {
            formData.append(`items[${index}]${field}`, value);
          }
        });
      });
    } else if (INVOICE_FILE_FIELDS.includes(key)) {
      if (isUploadFile(payload[key])) {
        formData.append(key, payload[key].originFileObj || payload[key]);
      }
    } else if (payload[key] !== null && payload[key] !== undefined) {
      formData.append(key, payload[key]);
    }
  });
  return { dataToPost: formData, headers: { "Content-Type": "multipart/form-data" } };
};

export const createPurchaseInvoice = async (payload) => {
  const { currentOrgId, selectedFY } = useSessionStore.getState();

  const { dataToPost, headers } = buildInvoiceRequestBody(payload);

  const params = {};
  if (currentOrgId) params.organisation = currentOrgId;
  if (selectedFY) params.financial_year = selectedFY;

  console.log("createPurchaseInvoice dispatching POST /purchase/invoices/ with:", {
    dataToPost,
    params,
    headers,
  });
  
  const res = await api.post("/purchase/invoices/", dataToPost, {
    params,
    headers,
  });
  return res.data;
};

export const updatePurchaseInvoice = async (id, payload) => {
  const { currentOrgId } = useSessionStore.getState();

  const { dataToPost, headers } = buildInvoiceRequestBody(payload);

  const res = await api.patch(`/purchase/invoices/${id}/`, dataToPost, {
    params: { organisation: currentOrgId },
    headers,
  });
  return res.data;
};

// ==========================================
// 🔹 STOCK IN TRANSIT APIs
// ==========================================

export const getTransitSuppliers = async () => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/purchase/stock-in-transit/suppliers/", {
    params: { organisation: currentOrgId },
  });
  return res.data;
};

export const getTransitPendingItems = async (supplierName) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/purchase/stock-in-transit/pending-items/", {
    params: {
      organisation: currentOrgId,
      ...(supplierName ? { supplier_name: supplierName } : {}),
    },
  });
  return res.data;
};

export const getStockInTransit = async (params = {}) => {
  const { currentOrgId, selectedFY } = useSessionStore.getState();
  const res = await api.get("/purchase/stock-in-transit/", {
    params: {
      organisation: currentOrgId,
      financial_year: selectedFY,
      ...params,
    },
  });
  return res.data;
};

export const getVehicleInvoices = async (vehicleNo, lrNo) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/purchase/stock-in-transit/vehicle-invoices/", {
    params: {
      organisation: currentOrgId,
      vehicle_no: vehicleNo,
      lr_no: lrNo,
    },
  });
  return res.data;
};

export const getDepoDetails = async () => {
  const { currentOrgId } = useSessionStore.getState();
  try {
    const res = await api.get(
      "/organisation/organisation-branches/all-branches/",
      {
        params: { organisation: currentOrgId },
      }
    );
    return res.data;
  } catch (err) {
    try {
      const depotsRes = await api.get("/organisation/depots/", {
        params: { organisation: currentOrgId },
      });
      return depotsRes.data;
    } catch (depotsErr) {
      try {
        const fallbackRes = await api.get(
          "/organisation/organisation-branches/",
          {
            params: { organisation: currentOrgId },
          }
        );
        return fallbackRes.data;
      } catch (fallbackErr) {
        console.warn(
          "Could not fetch depo/branches details from backend:",
          fallbackErr
        );
        return [];
      }
    }
  }
};

export const getOrganisationBranches = async () => {
  const { currentOrgId } = useSessionStore.getState();
  try {
    const res = await api.get(
      "/organisation/organisation-branches/all-branches/",
      {
        params: { organisation: currentOrgId },
      }
    );
    return res.data;
  } catch (err) {
    try {
      const res = await api.get("/organisation/organisation-branches/", {
        params: { organisation: currentOrgId },
      });
      return res.data;
    } catch (fallbackErr) {
      console.warn("Could not fetch organisation branches:", fallbackErr);
      return [];
    }
  }
};

export const getDepots = async () => {
  const { currentOrgId } = useSessionStore.getState();
  try {
    const res = await api.get("/organisation/depots/", {
      params: { organisation: currentOrgId },
    });
    return res.data;
  } catch (err) {
    try {
      const res = await api.get(
        "/organisation/organisation-branches/all-branches/",
        {
          params: { organisation: currentOrgId },
        }
      );
      return res.data;
    } catch (fallbackErr) {
      console.warn("Could not fetch depots:", fallbackErr);
      return [];
    }
  }
};

export const createStockInTransit = async (payload) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.post("/purchase/stock-in-transit/", payload, {
    params: { organisation: currentOrgId },
  });
  return res.data;
};

export const updateStockInTransit = async (id, payload) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.patch(`/purchase/stock-in-transit/${id}/`, payload, {
    params: { organisation: currentOrgId },
  });
  return res.data;
};

// Removes one received-stock record, which puts that invoice item back to "Pending" in the In-Transit screen
export const deleteStockInTransit = async (id) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.delete(`/purchase/stock-in-transit/${id}/`, {
    params: { organisation: currentOrgId },
  });
  return res.data;
};


