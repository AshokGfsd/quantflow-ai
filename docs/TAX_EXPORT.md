# Tax and accounting export

**Trade Journal → Tax and accounting export** shows a financial year's trade-wise profit and loss from the paper ledger, and downloads it as CSV. `GET /api/paper/tax-export?fy=2026-27&format=json|csv` does the same; `fy` defaults to the current year.

**These are simulated paper trades.** The export follows the shape of a capital-gains statement so it can be reviewed in a spreadsheet, but it is not a tax statement or tax advice. For real trades, use your broker's statements and a tax professional.

## Method

- **Matching:** buys are matched to sells first-in, first-out, per instrument.
- **Charges:** each fill's charges (brokerage and statutory, or the flat fee) are split across the lots it belongs to by quantity. The part that closes a fill takes any remainder, so the parts add up exactly. STT is shown separately when the fill used the statutory cost model.
- **Year:** a lot counts in the financial year of its sell. Financial years run 1 April to 31 March, in IST.
- **Categories:**
  - **Intraday:** bought and sold on the same IST date.
  - **Long term:** sold after the first anniversary of the buy date.
  - **Short term:** everything else.
- **Leftovers:** open lots at export time, and sells with no matching buy in the ledger, are counted and returned separately (`openAtExport`, `unmatchedSells`).

## CSV

- **Header:** two `#` comment lines (disclaimer and method), then one row per lot with dates in IST and amounts in rupees, then one total row per category.
- **Safety:** text that a spreadsheet would run as a formula (starting with `=`, `+`, `-` or `@` and not a number) gets a leading apostrophe.
- **Limit:** the ledger export limit of 20,000 fills applies.
