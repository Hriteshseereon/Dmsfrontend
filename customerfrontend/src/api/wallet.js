import api from "./axios";
import useSessionStore from "../store/sessionStore";

/** Wallet / credit ledger entries of the logged-in customer. */
export const getCustomerLedger = async () => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/customers/my-credit/ledger/", {
    params: { organisation_id: currentOrgId },
  });
  return Array.isArray(res.data) ? res.data : [];
};

export const getCustomerCreditSummary = async () => {
  const { currentOrgId } = useSessionStore.getState();
  const res = await api.get("/customers/my-credit/summary/", {
    params: { organisation_id: currentOrgId },
  });
  return res.data;
};
