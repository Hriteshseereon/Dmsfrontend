import api from "./axios";
import useSessionStore from "../store/sessionStore";

/**
 * Master-data approval (admin only).
 * Works for every master ViewSet that uses the backend MasterApprovalMixin.
 *
 * `endpoint` is the list URL of the master WITH a trailing slash, e.g.
 *   "/vendors/vendors/", "/customers/customers/", "/brokers/broker/"
 */
const buildUrl = (endpoint, id, action) =>
  `${String(endpoint).replace(/\/+$/, "")}/${id}/${action}/`;

// POST <endpoint>/<id>/approve/  -> makes the record Active
export const approveMaster = async (endpoint, id) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.post(
    buildUrl(endpoint, id, "approve"),
    {},
    { params: { organisation: currentOrgId } },
  );
  return res.data;
};

// POST <endpoint>/<id>/toggle-status/  -> body { is_active } (omit to flip)
export const setMasterActive = async (endpoint, id, isActive) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.post(
    buildUrl(endpoint, id, "toggle-status"),
    typeof isActive === "boolean" ? { is_active: isActive } : {},
    { params: { organisation: currentOrgId } },
  );
  return res.data;
};

// Master list endpoints (actual routes mounted in dms_backend/urls.py)
export const MASTER_ENDPOINTS = {
  customer: "/customers/customers/",
  vendor: "/vendors/vendors/",
  companyGroup: "/vendors/company-groups/",
  broker: "/brokers/broker/",
  transporter: "/transport/transporters/",
  transportOwner: "/transport/transport-owner-masters/",
  vehicle: "/transport/vehicle-masters/",
  driver: "/transport/driver-masters/",
  freight: "/transport/freight-masters/",
  productGroup: "/product/product-groups/",
  unit: "/product/units/",
  hsn: "/product/hsn/",
  sac: "/product/sac/",
  product: "/product/products/",
  unitConversion: "/product/product-unit-conversions/",
  packaging: "/product/packagings/",
  unitGroup: "/product/unit-groups/",
  productPrice: "/product/product-prices/",
  priceUpdate: "/price-update/price-updates/",
  tds: "/administration/tds-master/",
  dispatchDistance: "/administration/dispatch-distance-master/",
  assetCategory: "/assets/categories/",
  asset: "/assets/assets/",
};
