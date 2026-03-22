/* ============================================================
   BridgePoint AI – parser.js
   Excel / CSV parsing, county format auto-detection,
   data normalization, and deal scoring engine.

   Fully supports the Wise County, TX CSCD format
   (MM031626.xlsx and similar TaxRoll exports).
   ============================================================ */

/* -------------------------------------------------------
   TEXAS SPTB CODE → PROPERTY TYPE
   Standard Property Tax Board classification codes used by
   all Texas appraisal districts.
------------------------------------------------------- */
const SPTB_CODES = {
  // Residential
  '000': 'Exempt',
  '001': 'Residential – Homestead',
  '002': 'Residential',
  '003': 'Residential – Multi',
  '010': 'Residential',
  '011': 'Residential – Duplex',
  '012': 'Multi-Family',
  '017': 'Mobile Home',
  '019': 'Residential',
  // Vacant / Land
  '020': 'Land – Residential',
  '021': 'Land – Acreage',
  '022': 'Land – Farm/Ranch',
  '023': 'Land – Timberland',
  '024': 'Land – Commercial',
  '025': 'Land – Industrial',
  '026': 'Land – Multi-family',
  '027': 'Land – Other',
  '028': 'Land – Commercial Acreage',
  '029': 'Land – Vacant Commercial',
  // Commercial
  '030': 'Commercial',
  '031': 'Commercial – Retail',
  '032': 'Commercial – Office',
  '033': 'Commercial – Warehouse',
  '034': 'Commercial – Hotel/Motel',
  '035': 'Commercial – Special Purpose',
  '036': 'Commercial – Other',
  // Industrial
  '040': 'Industrial',
  '041': 'Industrial – Manufacturing',
  '042': 'Industrial – Processing',
  // Minerals / Oil & Gas
  '050': 'Mineral Interest',
  '051': 'Personal Property',
  '052': 'Mineral – Gas',
  '053': 'Mineral – Other',
  // Agricultural
  '060': 'Agricultural',
  '061': 'Agricultural – Timber',
  '062': 'Agricultural – Wildlife',
  '063': 'Agricultural – Other',
  // Special
  '070': 'Special Inventory',
  '080': 'Utility',
  '086': 'Utility – Real',
  '091': 'Railroad',
  '098': 'Industrial Personal',
  '107': 'Commercial – Other',
  '140': 'Exempt – Other',
};

/* -------------------------------------------------------
   WISE COUNTY TX CSCD FORMAT DETECTION
   Detects the specific column layout used by Wise County
   and similar Texas CSCD (Certified Statements of Delinquency)
   exports.
------------------------------------------------------- */
const WISE_COUNTY_SIGNATURE = [
  'account number', 'sptb code', 'roll code', 'name1', 'tax unit codes',
  'total amount due', 'delinquency date', 'levy',
];

/**
 * Detect if this is a Wise County / Texas CSCD format file.
 * @param {string[]} headers - lowercased header list
 * @returns {boolean}
 */
function isWiseCountyFormat(headers) {
  const lower = headers.map(h => h.trim().toLowerCase());
  const matched = WISE_COUNTY_SIGNATURE.filter(sig => lower.includes(sig));
  return matched.length >= 5; // at least 5 of 8 signature fields present
}

/* -------------------------------------------------------
   WISE COUNTY SPECIFIC NORMALIZER
------------------------------------------------------- */

/**
 * Normalize a single row from a Wise County CSCD Excel export.
 * Handles split address columns, SPTB codes, zero-padded numbers,
 * and years-delinquent estimation from Levy vs Amount Due.
 * @param {Object} row
 * @param {number} index
 * @returns {Object} normalized property
 */
function normalizeWiseCountyRow(row, index) {
  const get = (col) => (row[col] ?? '').toString().trim();

  /* -- Owner Name: Name1 + optional Name2 -- */
  const name1 = get('Name1');
  const name2 = get('Name2');
  const ownerName = cleanString([name1, name2].filter(Boolean).join(' / '));

  /* -- Situs Address: Street Number + Street Name -- */
  const streetNum  = get('Street Number').replace(/^0+/, '').trim(); // strip leading zeros
  const streetName = get('Street Name').trim();
  const situsAddress = cleanString(
    streetNum && streetName ? `${streetNum} ${streetName}` :
    streetNum               ? streetNum                     :
    streetName              ? streetName                    : ''
  );

  /* -- Mailing Address: Address1 + Address2 + City + State + Zip -- */
  const addr1 = get('Address1');
  const addr2 = get('Address2');
  const city  = get('City');
  const state = get('State');
  const zip   = get('Postal Code').substring(0, 5); // trim zip+4
  const mailingAddress = [addr1, addr2, city && state ? `${city}, ${state}` : city || state, zip]
    .filter(Boolean).join(' ');

  /* -- Parcel: Account Number -- */
  const parcelNumber = get('Account Number');

  /* -- Assessed Value: Value field (zero-padded int, e.g. "00000273450") -- */
  const assessedValue = parseCurrency(get('Value'));

  /* -- Delinquent Amount: Total Amount Due -- */
  const delinquentAmount = parseCurrency(get('Total Amount Due'));
  const levy             = parseCurrency(get('Levy')) || 1;

  /* -- Years Delinquent: estimated from (Total Amount Due / Annual Levy) ratio --
     Texas penalty structure adds ~23% in year 1, ~35% cumulative by year 2, etc.
     Simple estimate: floor(delinquent / levy). Capped at 20, min 1.          */
  const ratio          = delinquentAmount / levy;
  const yearsDelinquent = Math.min(20, Math.max(1, Math.round(ratio)));

  /* -- Property Type: SPTB Code → label -- */
  const sptbCode    = get('SPTB Code').padStart(3, '0');
  const propertyType = SPTB_CODES[sptbCode] ?? `SPTB ${sptbCode}`;

  /* -- Acreage: strip leading zeros -- */
  const acreage = parseFloat(get('Acres').replace(/[^0-9.]/g, '')) || 0;

  /* -- Extra fields for modal / detail view -- */
  const yearBuilt     = get('Year Built').replace(/^0+/, '') || null;
  const legalDesc     = cleanString(get('Legal Description'));
  const rollCode      = get('Roll Code');
  const sqft          = parseInt(get('Square Feet').replace(/^0+/, '')) || 0;
  const exemptions    = get('Exemption Codes');
  const taxUnits      = get('Tax Unit Codes');
  const apprDistNum   = get('Appraisal District Number');

  const prop = {
    id:               parcelNumber || `BP-WC-${index}`,
    ownerName,
    situsAddress,
    mailingAddress,
    parcelNumber,
    assessedValue,
    delinquentAmount,
    yearsDelinquent,
    propertyType,
    acreage,
    // Wise County extras (shown in modal)
    sptbCode,
    rollCode,
    legalDesc,
    yearBuilt,
    sqft,
    levy,
    exemptions,
    taxUnits,
    apprDistNum,
    raw: { ...row },
  };

  prop.dealScore      = scoreProperty(prop);
  prop.isHighPriority = prop.dealScore >= 70;

  return prop;
}

/* -------------------------------------------------------
   GENERIC FIELD MAPPING DICTIONARY
   Used for non-Wise County county formats.
------------------------------------------------------- */
const FIELD_MAP = {
  ownerName: [
    'owner', 'owner name', 'ownername', 'taxpayer', 'taxpayer name',
    'account owner', 'legal owner', 'property owner', 'grantee', 'owner_name',
    'name', 'name1', 'parcel owner', 'owner of record', 'grantor',
  ],
  situsAddress: [
    'situs', 'situs address', 'property address', 'site address', 'location',
    'street address', 'address', 'prop address', 'parcel address', 'situs_address',
    'physical address', 'property location', 'property site',
  ],
  mailingAddress: [
    'mailing', 'mailing address', 'mail address', 'correspondence address',
    'billing address', 'owner address', 'tax bill address', 'mailing_address',
    'mail_address', 'send to', 'address1',
  ],
  parcelNumber: [
    'parcel', 'parcel number', 'parcel #', 'parcel id', 'apn', 'pin',
    'account number', 'account #', 'tax account', 'folio', 'folio number',
    'parcel_number', 'parcel_id', 'tax id', 'property id',
    'assessor parcel number', 'parcel no',
  ],
  assessedValue: [
    'assessed value', 'assessed', 'assessed val', 'total assessed',
    'appraised value', 'market value', 'total value', 'property value',
    'assessed_value', 'appraisal', 'tax value', 'assessment', 'total assessed value',
    'taxable value', 'value',
  ],
  delinquentAmount: [
    'delinquent', 'delinquent amount', 'delinquent amt', 'amount delinquent',
    'tax due', 'taxes due', 'amount due', 'total due', 'balance due',
    'delinquent tax', 'unpaid taxes', 'delinquent_amount', 'past due',
    'outstanding balance', 'total delinquent', 'tax delinquent', 'arrears',
    'total amount due',
  ],
  yearsDelinquent: [
    'years', 'years delinquent', 'yrs delinquent', 'year', 'number of years',
    'delinquent years', 'years past due', 'years_delinquent', 'years overdue',
    'years delinquent tax',
  ],
  propertyType: [
    'type', 'property type', 'land use', 'land use code', 'use type',
    'class', 'property class', 'property_type', 'use code', 'land use type',
    'classification', 'property classification', 'zoning', 'prop type', 'sptb code',
  ],
  acreage: [
    'acreage', 'acres', 'lot size', 'lot acres', 'land area', 'square feet',
    'sq ft', 'sqft', 'area', 'size', 'lot sqft', 'building area', 'heated area',
    'total area', 'total sqft', 'land size',
  ],
};

/* -------------------------------------------------------
   GENERIC TYPE LABELS
------------------------------------------------------- */
const TYPE_LABELS = {
  'r': 'Residential',  'res': 'Residential',  '1': 'Residential',
  'sfr': 'Residential', 'single family': 'Residential', 'sf': 'Residential',
  'residential': 'Residential', 'dwelling': 'Residential',
  'c': 'Commercial',  'com': 'Commercial',  '2': 'Commercial',
  'commercial': 'Commercial', 'retail': 'Commercial', 'office': 'Commercial',
  'l': 'Land',  'land': 'Land',  'vacant': 'Land',  '0': 'Land',
  'unimproved': 'Land',  'vacant land': 'Land',  'raw land': 'Land',
  'i': 'Industrial',  'ind': 'Industrial',  '3': 'Industrial',
  'industrial': 'Industrial',  'warehouse': 'Industrial',
  'mfr': 'Multi-Family',  'multi': 'Multi-Family',  'mf': 'Multi-Family',
  'multi-family': 'Multi-Family',  'multifamily': 'Multi-Family',
  'duplex': 'Multi-Family',  'triplex': 'Multi-Family',  'apartment': 'Multi-Family',
  'mobile': 'Mobile Home',  'mh': 'Mobile Home',  'manufactured': 'Mobile Home',
  'ag': 'Agricultural',  'agriculture': 'Agricultural',  'farm': 'Agricultural',
  'agricultural': 'Agricultural',  'ranch': 'Agricultural',
};

/* -------------------------------------------------------
   FILE PARSING
------------------------------------------------------- */

/**
 * Parse an uploaded File object (.xlsx, .xls, .csv).
 * @param {File} file
 * @returns {Promise<{headers: string[], rows: object[]}>}
 */
async function parseFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data     = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });

        const sheetName = workbook.SheetNames[0];
        const sheet     = workbook.Sheets[sheetName];

        const rawRows = XLSX.utils.sheet_to_json(sheet, {
          defval: '',
          raw: false,
        });

        if (!rawRows.length) {
          reject(new Error('The file appears to be empty or has no data rows.'));
          return;
        }

        const headers = Object.keys(rawRows[0]);
        resolve({ headers, rows: rawRows });
      } catch (err) {
        reject(new Error(`Failed to parse file: ${err.message}`));
      }
    };

    reader.onerror = () => reject(new Error('Could not read the file.'));
    reader.readAsArrayBuffer(file);
  });
}

/* -------------------------------------------------------
   GENERIC COLUMN AUTO-DETECTION
------------------------------------------------------- */
function detectColumns(headers) {
  const columnMap = {};
  const normalizedHeaders = headers.map(h => h.trim().toLowerCase());

  for (const [schemaKey, synonyms] of Object.entries(FIELD_MAP)) {
    let matched = null;

    for (const syn of synonyms) {
      const idx = normalizedHeaders.indexOf(syn.toLowerCase());
      if (idx !== -1) { matched = headers[idx]; break; }
    }

    if (!matched) {
      for (const header of headers) {
        const h = header.trim().toLowerCase();
        for (const syn of synonyms) {
          if (h.includes(syn.toLowerCase()) || syn.toLowerCase().includes(h)) {
            matched = header; break;
          }
        }
        if (matched) break;
      }
    }

    columnMap[schemaKey] = matched;
  }

  return columnMap;
}

/* -------------------------------------------------------
   GENERIC ROW NORMALIZER (non-Wise County)
------------------------------------------------------- */
function normalizeRow(rawRow, columnMap, index) {
  const get = (key) => {
    const col = columnMap[key];
    return col ? (rawRow[col] ?? '') : '';
  };

  const property = {
    id:               generateId(rawRow, columnMap, index),
    ownerName:        cleanString(get('ownerName')),
    situsAddress:     cleanString(get('situsAddress')),
    mailingAddress:   cleanString(get('mailingAddress')),
    parcelNumber:     cleanString(get('parcelNumber')),
    assessedValue:    parseCurrency(get('assessedValue')),
    delinquentAmount: parseCurrency(get('delinquentAmount')),
    yearsDelinquent:  parseYears(get('yearsDelinquent')),
    propertyType:     normalizePropertyType(get('propertyType')),
    acreage:          parseFloat(String(get('acreage')).replace(/[^0-9.]/g, '')) || 0,
    raw:              { ...rawRow },
  };

  property.dealScore      = scoreProperty(property);
  property.isHighPriority = property.dealScore >= 70;
  return property;
}

function generateId(rawRow, columnMap, index) {
  const parcelCol = columnMap['parcelNumber'];
  if (parcelCol && rawRow[parcelCol]) {
    return String(rawRow[parcelCol]).trim().replace(/\s+/g, '-').toUpperCase();
  }
  return `BP-${Date.now()}-${index}`;
}

/* -------------------------------------------------------
   VALUE CLEANERS
------------------------------------------------------- */

function cleanString(val) {
  if (!val) return '';
  return String(val).trim().replace(/\s+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function parseCurrency(val) {
  if (val === null || val === undefined || val === '') return 0;
  const cleaned = String(val).replace(/[$,\s]/g, '').replace(/[()]/g, '').trim();
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : Math.abs(num);
}

function parseYears(val) {
  if (!val) return 0;
  const str = String(val).replace(/[^0-9.]/g, '');
  const num = parseFloat(str);
  return isNaN(num) ? 0 : Math.round(Math.abs(num));
}

function normalizePropertyType(val) {
  if (!val) return 'Unknown';
  // Check if it's a Texas SPTB code
  const padded = String(val).trim().padStart(3, '0');
  if (SPTB_CODES[padded]) return SPTB_CODES[padded];
  const key = String(val).trim().toLowerCase();
  return TYPE_LABELS[key] ?? cleanString(val) ?? 'Unknown';
}

/* -------------------------------------------------------
   DEAL SCORING ENGINE  (calibrated for Wise County TX scale)
   ──────────────────────────────────────────────────────
   yearsScore  = min(yearsDelinquent ÷ 5, 1) × 30   → max 30 pts at ≥5 years
   delinqScore = min(delinquentAmount ÷ 25000, 1) × 40 → max 40 pts at ≥$25K
   valueScore  = min(assessedValue ÷ 200000, 1) × 30  → max 30 pts at ≥$200K
   Mineral/Exempt penalty: −20 pts (not targetable real estate)
   Capped at 100.
------------------------------------------------------- */
function scoreProperty(property) {
  const yearsScore  = Math.min(property.yearsDelinquent / 5,   1) * 30;
  const delinqScore = Math.min(property.delinquentAmount / 25000, 1) * 40;
  const valueScore  = Math.min(property.assessedValue / 200000, 1) * 30;

  let raw = yearsScore + delinqScore + valueScore;

  // Penalize mineral interests, personal property, exempt — not targetable real estate
  if (['Mineral Interest', 'Personal Property', 'Exempt', 'Exempt – Other'].includes(property.propertyType)) {
    raw = Math.max(0, raw - 20);
  }

  return Math.min(Math.round(raw), 100);
}

function getPriorityLabel(score) {
  if (score >= 70) return { label: 'High',   cssClass: 'score-high',   priorityClass: 'priority-high'   };
  if (score >= 40) return { label: 'Medium', cssClass: 'score-medium', priorityClass: 'priority-medium' };
  return                  { label: 'Low',    cssClass: 'score-low',    priorityClass: 'priority-low'    };
}

/* -------------------------------------------------------
   FULL PIPELINE — FORMAT-AWARE
------------------------------------------------------- */

/**
 * Parse a file, auto-detect format, normalize all rows.
 * @param {File} file
 * @returns {Promise<{ properties, columnMap, rawCount, formatName }>}
 */
async function parseAndNormalize(file) {
  const { headers, rows } = await parseFile(file);
  const lowerHeaders      = headers.map(h => h.trim().toLowerCase());

  let properties;
  let columnMap;
  let formatName;

  if (isWiseCountyFormat(lowerHeaders)) {
    // ── Wise County / Texas CSCD format ──────────────────
    formatName = 'Wise County TX (CSCD Format)';
    columnMap  = {}; // not used for display in this path; build pseudo-map for preview
    Object.entries(FIELD_MAP).forEach(([key]) => { columnMap[key] = null; });
    // Fill in what we know maps to
    columnMap.ownerName        = 'Name1';
    columnMap.situsAddress     = 'Street Number + Street Name';
    columnMap.mailingAddress   = 'Address1 + City + State + ZIP';
    columnMap.parcelNumber     = 'Account Number';
    columnMap.assessedValue    = 'Value';
    columnMap.delinquentAmount = 'Total Amount Due';
    columnMap.yearsDelinquent  = '(Estimated from Levy ratio)';
    columnMap.propertyType     = 'SPTB Code';
    columnMap.acreage          = 'Acres';

    properties = rows
      .map((row, i) => normalizeWiseCountyRow(row, i))
      .filter(p => p.ownerName || p.situsAddress || p.parcelNumber);
  } else {
    // ── Generic format ────────────────────────────────────
    formatName = 'Generic County Format';
    columnMap  = detectColumns(headers);
    properties = rows
      .map((row, i) => normalizeRow(row, columnMap, i))
      .filter(p => p.ownerName || p.situsAddress || p.parcelNumber);
  }

  return { properties, columnMap, rawCount: rows.length, formatName };
}

/* -------------------------------------------------------
   SAMPLE DATA GENERATOR
------------------------------------------------------- */

const SAMPLE_OWNERS = [
  'Johnson Family Trust', 'Marcus Williams', 'Elena Rodriguez', 'Robert Chen',
  'Patel Holdings LLC', 'Sandra & James Moore', 'William Davis Jr',
  'First National Properties', 'Angela Thompson', 'David Kim',
  'Sunrise Investments LLC', 'Patricia Nelson', 'Carlos Mendoza',
  'Oak Street Holdings', 'Jennifer Walsh', 'Thomas Brown III',
  'Greenfield Capital', "Mary O'Brien", 'Raymond Jackson',
  'Desert Wind Properties',
];

const SAMPLE_STREETS = [
  '123 Oak Street', '456 Maple Ave', '789 Pine Road', '1200 Elm Blvd',
  '34 Willow Lane', '567 Cedar Drive', '890 Birch Court', '2341 Spruce Way',
  '100 River Road', '555 Sunset Blvd', '76 Highland Ave', '432 Valley Road',
  '19 Lakeside Drive', '678 Forest Path', '221 Harbor View',
  '903 Desert Rose', '47 Colonial Way', '800 Magnolia Street',
  '1415 Peach Tree Ln', '3300 Coral Ridge',
];

const SAMPLE_CITIES = [
  'Bridgeport, TX 76426', 'Decatur, TX 76234', 'Alvord, TX 76225',
  'Boyd, TX 76023', 'Newark, TX 76071', 'Aurora, TX 76078',
  'Rhome, TX 76078', 'Chico, TX 76431', 'Poolville, TX 76076',
  'Springtown, TX 76082',
];

const SAMPLE_TYPES = [
  'Residential – Homestead', 'Residential', 'Land – Residential',
  'Land – Commercial', 'Commercial', 'Multi-Family', 'Agricultural', 'Mobile Home',
];

function generateSampleData(count = 50) {
  return Array.from({ length: count }, (_, i) => {
    const yearsDelinquent  = Math.floor(Math.random() * 10) + 1;
    const assessedValue    = Math.floor(Math.random() * 400000) + 50000;
    const delinquentAmount = Math.floor(yearsDelinquent * assessedValue * 0.012 * (1 + Math.random() * 0.5));
    const propertyType     = SAMPLE_TYPES[Math.floor(Math.random() * SAMPLE_TYPES.length)];
    const city             = SAMPLE_CITIES[Math.floor(Math.random() * SAMPLE_CITIES.length)];

    const prop = {
      id:               `SAMPLE-${String(i + 1).padStart(4, '0')}`,
      ownerName:        SAMPLE_OWNERS[i % SAMPLE_OWNERS.length],
      situsAddress:     `${SAMPLE_STREETS[i % SAMPLE_STREETS.length]}, ${city}`,
      mailingAddress:   `PO Box ${Math.floor(Math.random() * 9999) + 100}, ${city}`,
      parcelNumber:     `${Math.floor(Math.random() * 99)}-${Math.floor(Math.random() * 999)}-${Math.floor(Math.random() * 9999).toString().padStart(4, '0')}`,
      assessedValue,
      delinquentAmount,
      yearsDelinquent,
      propertyType,
      acreage:          Math.round(Math.random() * 5 * 100) / 100,
      raw:              {},
    };

    prop.dealScore      = scoreProperty(prop);
    prop.isHighPriority = prop.dealScore >= 70;
    return prop;
  });
}
