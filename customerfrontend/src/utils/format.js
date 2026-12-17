import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";

dayjs.extend(customParseFormat);

const DATE_FORMATS = ["DD-MM-YYYY HH:mm:ss", "DD-MM-YYYY", "YYYY-MM-DD"];

/** Parse the backend's dd-mm-yyyy (or ISO) dates; returns a dayjs or null. */
export const parseDate = (value) => {
  if (!value) return null;
  const d = dayjs(value, DATE_FORMATS, true);
  if (d.isValid()) return d;
  const fallback = dayjs(value);
  return fallback.isValid() ? fallback : null;
};

export const fmtDate = (value) => {
  const d = parseDate(value);
  return d ? d.format("DD-MM-YYYY") : "-";
};

export const toNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** Indian-grouped rupee amount with 2 decimals. */
export const fmtMoney = (value) =>
  `₹${toNumber(value).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export const fmtQty = (value) =>
  toNumber(value).toLocaleString("en-IN", { maximumFractionDigits: 3 });

export const STATUS_COLORS = {
  Invoiced: "default",
  Dispatched: "blue",
  "In-Transit": "blue",
  "Out for Delivery": "orange",
  "Partially Delivered": "gold",
  Delivered: "green",
};
