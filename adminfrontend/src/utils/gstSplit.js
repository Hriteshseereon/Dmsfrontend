// CGST and SGST are the two halves of one GST amount (taxable amount x GST %): at 5 % a 100.00 taxable item carries
// 2.50 + 2.50. When the user changes one of them by hand the other one takes the rest, so the pair still adds up to
// the same GST (CGST 2 + SGST 2 -> CGST typed as 3 -> SGST becomes 1).
//
// `item` is the row as it stands (taxable_amount, gst_percent, sgst_amount, cgst_amount, igst_amount),
// `editedField` is "sgst_amount" or "cgst_amount" and `value` is what the user typed.
// Returns only the field that has to change: { <the other field>: amount }.
const round2 = (n) => Number(Number(n || 0).toFixed(2));

export const balanceCgstSgst = (item, editedField, value) => {
  const other = editedField === "sgst_amount" ? "cgst_amount" : "sgst_amount";
  const otherNow = Number(item?.[other] || 0);
  const igst = Number(item?.igst_amount || 0);

  // A row that carries IGST (and no CGST / SGST) is not a pair, so there is nothing to balance
  if (igst > 0 && otherNow <= 0) return {};

  // Without a GST % there is no pair total to keep (an old row): the two boxes are left independent
  const gstPercent = Number(item?.gst_percent || 0);
  if (!(gstPercent > 0)) return {};

  const pairTotal = round2((Number(item?.taxable_amount || 0) * gstPercent) / 100);
  const typed = Math.max(0, round2(value));
  return { [other]: Math.max(0, round2(pairTotal - typed)) };
};
