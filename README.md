# BridgePoint AI – Property Intelligence System

A local-first, front-end platform for importing county tax-delinquent Excel files, normalizing the data, scoring deals, and surfacing high-priority real estate leads.

---

## File Structure

```
BridgePoint Data/
├── index.html      # Main HTML — all sections, modals, CDN imports
├── styles.css      # Custom animations, glow effects, component styles
├── script.js       # App controller — state, table, filters, pagination, modal
├── database.js     # IndexedDB wrapper — CRUD for local persistence
├── parser.js       # SheetJS Excel parsing, column auto-detection, deal scoring
├── analytics.js    # Chart.js renders, dashboard KPIs, CSV export
└── README.md
```

---

## Running Locally

Because this app reads local files with IndexedDB and ES modules, you need to serve it over HTTP (not `file://`).

### Option 1 — Python (no install required)
```bash
cd "BridgePoint Data"
python3 -m http.server 8080
# Open: http://localhost:8080
```

### Option 2 — Node.js (npx, no install required)
```bash
cd "BridgePoint Data"
npx serve .
# Open the URL shown in terminal
```

### Option 3 — VS Code Live Server
Install the **Live Server** extension, right-click `index.html` → **Open with Live Server**.

---

## How to Use

1. **Import Data** — Click "Import Data" or drag-drop an Excel/CSV file onto the upload zone.
2. **Review Mapping** — The engine auto-detects columns. Review the mapping and click "Confirm Import."
3. **Dashboard** — KPI cards update instantly: total properties, total delinquent amount, average years delinquent, and high-priority lead count.
4. **Browse Properties** — Use the sortable, filterable, paginated table. Search by owner, address, or parcel number.
5. **Property Detail** — Click any row to open the detail modal with a Google Maps link and equity estimate.
6. **Analytics** — Scroll to the Analytics section for four auto-generated charts and the top 10 priority leads.
7. **Export** — Click "Export CSV" to download a cleaned, scored dataset.

---

## Deal Scoring Formula

```
Score = (YearsDelinquent × 0.3 × 10)
      + (DelinquentAmount ÷ 10,000 × 0.4 × 10)
      + (AssessedValue ÷ 100,000 × 0.3 × 10)
```

- **High Priority (≥ 70)** — Green badge, flagged in analytics
- **Medium (40–69)** — Gold badge
- **Low (< 40)** — Gray badge

---

## Supported Excel Column Names

The parser recognizes dozens of county-specific naming conventions. Key examples:

| Schema Field       | Recognized Variations                                         |
|--------------------|---------------------------------------------------------------|
| Owner Name         | owner, taxpayer, property owner, legal owner, grantee         |
| Property Address   | situs, site address, property location, physical address      |
| Parcel Number      | parcel, apn, pin, folio, account number, tax id               |
| Assessed Value     | assessed value, appraised value, market value, tax value       |
| Delinquent Amount  | delinquent, taxes due, amount due, balance due, arrears       |
| Years Delinquent   | years, yrs delinquent, years past due                         |
| Property Type      | type, land use, class, zoning, property classification        |

---

## Tech Stack

| Library    | Version  | Purpose                          |
|------------|----------|----------------------------------|
| Tailwind   | CDN Play | Utility-first CSS                |
| SheetJS    | 0.18.5   | Excel/CSV parsing                |
| Chart.js   | 4.4.0    | Analytics charts                 |
| IndexedDB  | Native   | Local persistent storage         |
| Inter      | Google   | Typography                       |

---

## Data Privacy

All data is processed **entirely in the browser**. No property data is uploaded to any server. IndexedDB stores data locally in your browser and persists between sessions.
