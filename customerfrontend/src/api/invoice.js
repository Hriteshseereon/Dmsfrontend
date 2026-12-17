import api from "./axios";
import useSessionStore from "../store/sessionStore";

/** All sale invoices raised for the logged-in customer. */
export const getInvoices = async () => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/sales/customer/invoices/", {
    params: { organisation: currentOrgId },
  });
  return Array.isArray(res.data) ? res.data : [];
};

export const getInvoiceById = async (saleInvoiceId) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get(`/sales/customer/invoices/${saleInvoiceId}/`, {
    params: { organisation: currentOrgId },
  });
  return res.data;
};

/** Invoice PDF as a Blob. */
export const downloadInvoice = async (saleInvoiceId) => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get(
    `/sales/customer/invoices/${saleInvoiceId}/download-pdf/`,
    { params: { organisation: currentOrgId }, responseType: "blob" },
  );
  return res.data;
};
