# Stock Report (In-Transit Stock / Physical Stock) - Backend Change Request

**Audience:** backend developer (`DMS-Backend`, `sales` and `purchase` apps)
**Frontend screen:** `adminfrontend/src/modules/DMS/pages/module/purchase/StockReport.jsx`
**Endpoint to change:** `GET /sales/invoices/stock-status/` (`SaleInvoiceViewSet.stock_status`, `sales/views.py`)

---

## 1. What the business wants

The Stock Report screen now has two top-level options:

| Option | Meaning |
|---|---|
| **In-Transit Stock** | Goods that are still **on the vehicle**: purchase invoices created, but the invoice item has **not been received** yet (as on the selected date). |
| **Physical Stock** | Goods that have been **received** (Receive form, "Mark Invoice as Received") and have **not been used in a Sale Invoice** yet. This is the stock physically lying at Direct / a Depot. |

Both options use the same filters and the same report layout:

* **Supplier / Company** - default is **All**. A single supplier can still be chosen.
* **Direct / Depot** - `Direct`, plus the depots that are offered in the Receive form
  (`GET /organisation/organisation-branches/all-branches/`, model `OrgDepoDetails`).
* **As on date** - always defaults to **today**. The user may change it; the report must then show the position **as on that date**.

Report layout (rendering is done by the frontend, see section 5):

```
A    GROUP NAME 1
1    Item ...
2    Item ...
     GROUP SUBTOTAL
B    GROUP NAME 2
3    Item ...
```

Groups are lettered A, B, C ... on the left, items carry a running serial number 1, 2, 3 ... (not the item's own code).

---

## 2. Problems in the current implementation

`stock_status` today does this:

1. It takes **purchase invoices whose `created_at >= as_on_date 00:00 IST`** - i.e. invoices created **on or after** the date, not the stock position **as on** the date.
2. It never looks at `StockInTransit.status` / `stock_received_on`, so it cannot tell *in transit* from *received*.
3. It subtracts sale invoices that were also created **on or after** that date.
4. It filters the supplier with `icontains` and has no "all suppliers" mode in the UI (the frontend always sent one supplier).
5. For a depot it matches by `icontains` on the name instead of the depot id.

Result: the numbers do not represent either "stock in transit" or "stock in hand". Please rewrite the query logic as below. The response shape stays the same, so the table rendering does not change.

---

## 3. New request contract

`GET /sales/invoices/stock-status/`

| Param | Type | Required | Notes |
|---|---|---|---|
| `organisation` | uuid | yes | unchanged |
| `stock_type` | `intransit` \| `physical` | yes (default `intransit` if missing, for old clients) | **new** |
| `supplier_name` | string | no | **Omitted (or `all`) = all suppliers.** The frontend omits it for "All". |
| `vendor_id` | uuid | no | unchanged |
| `is_direct` | bool | no | `true` = Direct |
| `plant_name` | string | no | depot name (display / fallback) |
| `depo_id` | uuid | no | **new in practice** - id of `OrgDepoDetails`; the frontend now sends it for every depot. Filter by this id first; use the name only as a fallback. |
| `as_on_date` | `YYYY-MM-DD` | no | default = today (IST). Treat the date as **inclusive, end of that day IST**. |

`summary-stock-statement` is not changed by this request, except that it must also work with no `supplier_name` (All) and with `depo_id`.

### Response (same shape as today)

```json
{
  "company_name": "All Suppliers",
  "depo_name": "Direct",
  "is_direct": true,
  "stock_type": "intransit",
  "as_on_date": "2026-12-11",
  "groups": [
    {
      "group_name": "EDIBLE OIL",
      "items": [
        {
          "sl_no": 1,
          "product_id": "…",
          "item_name": "…",
          "unit": "TIN",
          "qty": "120.000",
          "rate": "1230.00",
          "amount": "147600.00",
          "net_wt_per_unit": "15.000",
          "total_net_wt": "1800.000",
          "gross_wt_per_unit": "15.600",
          "total_gross_wt": "1872.000"
        }
      ],
      "subtotal": { "qty": "…", "amount": "…", "total_net_wt": "…", "total_gross_wt": "…" }
    }
  ]
}
```

Additions / rules:

* Add `"stock_type"` to the response (echo of the request).
* `company_name`: the supplier name, or `"All Suppliers"` when no supplier was sent.
* **Sort `groups` by `group_name` (A-Z) and `items` by `item_name` (A-Z)** so that the letters A, B, C and the serial numbers are stable between calls. The frontend assigns the letters/serials itself; the backend `sl_no` is still sent (running counter over the whole report) but is not relied on.
* Optionally add a `grand_total` object with the same four keys as `subtotal`.
* Items with `qty == 0` after the calculation should be **left out** of the response.

---

## 4. Calculation rules

Let **D** = `as_on_date` (end of day, IST) and **F** = the Direct / Depot filter.

### 4.1 `stock_type = intransit`  (still on the vehicle)

Source: `PurchaseInvoiceItem` joined with its `StockInTransit` row (related name `stock_in_transits`).

An item counts as in transit when **all** of these are true:

1. `invoice.invoice_date <= D` (use the invoice date field, not `created_at`).
2. The item has **no received record on D**, i.e. one of:
   * no `StockInTransit` row for the item, or
   * its `status != "Received"`, or
   * `status == "Received"` but `stock_received_on > D` (it was received after the selected date, so on D it was still in transit).
3. Supplier filter matches (see 4.3).
4. Destination filter F matches. Before receiving, the destination is only known from the invoice: use `PurchaseInvoice.depo` (null / `ship_to == "Direct"` = Direct). *Please confirm this is the right field; if the destination is stored elsewhere, use that.*

Quantity = `PurchaseInvoiceItem.qty` (full invoiced quantity - an item is received as a whole through the Receive form).

### 4.2 `stock_type = physical`  (received, not yet sold)

Received side - `StockInTransit` rows with:

* `status == "Received"` and `stock_received_on <= D`
* location filter F:
  * Direct: `to_be_received_at in ("direct", "both")`, quantity = `direct_qty`
  * Depot: `depo_id == depo_id` and `to_be_received_at in ("depo", "both")`, quantity = `depo_qty`
* `direct_qty` / `depo_qty` are already **net of the claim / shortage quantity** entered in the Receive form - do not subtract the claim again.

Sold side - subtract **Sale Invoice items** (`SaleInvoiceItem`) with:

* `sale_invoice.invoice_date <= D`
* sale invoice not cancelled / deleted
* same location: `plant_name == "Direct"` (or `plant` null) for Direct, otherwise the same depot / plant
* matched to the received item by `product_id` + unit (fall back to `sale_contract_item_id`, then to the lower-cased item name, as the current code does)

`physical_qty = max(0, received_qty - sold_qty)` per (product, unit).

> Open point: a Sale Invoice has no foreign key to a purchase invoice or supplier. When a supplier filter is applied, the sold quantity can only be matched by product (and, if available, through the sale contract's supplier / vendor). Please decide the matching rule and keep it consistent with the existing `stock_status` behaviour; document it in the code.

### 4.3 Supplier filter (both types)

* No `supplier_name` / `vendor_id` -> **all suppliers**, no filter.
* With `vendor_id` -> `vendor_id` or `company_group_id` match (as today).
* With `supplier_name` -> prefer an exact, case-insensitive match on `supplier_name` / `vendor.name`; keep `icontains` only as a fallback.

### 4.4 Common calculation (unchanged)

* Group = product group name (`OTHERS` if none).
* `net_wt_per_unit`, `gross_wt_per_unit`, `rate` are resolved by the existing `_resolve_item_weights_and_rate(...)`.
* `amount = qty * rate` (2 dp), `total_net_wt = qty * net_wt_per_unit` and `total_gross_wt = qty * gross_wt_per_unit` (3 dp), group `subtotal` = sums of the rows.

---

## 5. What the frontend already does (no backend work)

* Top tabs *In-Transit Stock* / *Physical Stock* send `stock_type=intransit|physical`.
* "All" suppliers: `supplier_name` is **not sent**.
* Direct: `is_direct=true&plant_name=Direct`. Depot: `is_direct=false&plant_name=<depot name>&depo_id=<OrgDepoDetails id>`.
* `as_on_date` is sent as `YYYY-MM-DD`; it defaults to today and the report is re-fetched when the date changes.
* Group letters (A, B, C ...) and the running serial number (1, 2, 3 ...) are generated in the browser from the order of `groups` / `items` in the response, and are also used for the Excel export.
* Until the backend change is deployed, the screen still works against the old endpoint (it ignores `stock_type`), but the numbers will be the old, incorrect ones.

---

## 6. Suggested tests

1. Invoice created and **not received**: appears in `intransit` for dates >= its invoice date; does not appear in `physical`.
2. Same invoice received on day R: `intransit` with `as_on_date < R` still shows it, with `as_on_date >= R` does not; `physical` shows it for `as_on_date >= R` only.
3. Received quantity with a claim of 2: `physical` quantity = `direct_qty` / `depo_qty` (already net of the 2).
4. Sale invoice on day S for part of the quantity: `physical` is reduced for `as_on_date >= S` and unchanged before S.
5. Depot filter: stock received to depot A is not shown for depot B or Direct.
6. No `supplier_name`: rows of all suppliers are summed per product; with a supplier the result only contains that supplier.
7. Groups/items come sorted A-Z; zero-quantity items are not returned.
8. Reverting a received invoice to Pending (the Pending button on the In-Transit screen deletes its `StockInTransit` rows) moves it back from `physical` to `intransit`.
