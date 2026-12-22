// Invoice round off: the Total is rounded to a whole rupee. A decimal of .50 or more goes up to the next
// rupee, anything below .50 goes down. `roundOff` is the variance that was added (+) or taken off (-),
// and `grandTotal` is the rounded value the invoice is saved and shown with.
export const roundInvoiceTotal = (total) => {
  // work on 2 decimals first, so a float sum like 1000.4999999999 is read as 1000.50
  const exact = Number(Number(total || 0).toFixed(2));
  const grandTotal = Math.sign(exact) * Math.round(Math.abs(exact));
  // `|| 0` keeps a "-0" from showing up when nothing was rounded
  const roundOff = Number((grandTotal - exact).toFixed(2)) || 0;
  return { grandTotal: grandTotal || 0, roundOff };
};
