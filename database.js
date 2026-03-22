/* ============================================================
   BridgePoint AI – database.js
   IndexedDB wrapper for local property data storage.
   All data stays in the user's browser — nothing is sent
   to any server.
   ============================================================ */

class PropertyDatabase {
  constructor() {
    this.dbName    = 'BridgePointAI';
    this.storeName = 'properties';
    this.version   = 1;
    this.db        = null;
  }

  /* ---------- Initialize / open the database ---------- */
  async init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.version);

      // Create object store on first run (or version bump)
      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains(this.storeName)) {
          const store = db.createObjectStore(this.storeName, { keyPath: 'id' });

          // Indexes for fast lookups
          store.createIndex('ownerName',        'ownerName',        { unique: false });
          store.createIndex('parcelNumber',     'parcelNumber',     { unique: false });
          store.createIndex('delinquentAmount', 'delinquentAmount', { unique: false });
          store.createIndex('yearsDelinquent',  'yearsDelinquent',  { unique: false });
          store.createIndex('dealScore',        'dealScore',        { unique: false });
          store.createIndex('propertyType',     'propertyType',     { unique: false });
        }
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        resolve(this.db);
      };

      request.onerror = (event) => {
        console.error('[DB] Failed to open IndexedDB:', event.target.error);
        reject(event.target.error);
      };
    });
  }

  /* ---------- Helper: open a transaction ---------- */
  _tx(mode = 'readonly') {
    return this.db
      .transaction([this.storeName], mode)
      .objectStore(this.storeName);
  }

  /* ---------- Wrap IDB request in a Promise ---------- */
  _promisify(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = (e) => resolve(e.target.result);
      request.onerror   = (e) => reject(e.target.error);
    });
  }

  /* -------------------------------------------------------
     CRUD Operations
  ------------------------------------------------------- */

  /**
   * Bulk-insert an array of normalized property objects.
   * Replaces any existing record with the same id.
   * @param {Array} properties
   * @returns {Promise<number>} count inserted
   */
  async addProperties(properties) {
    return new Promise((resolve, reject) => {
      const tx    = this.db.transaction([this.storeName], 'readwrite');
      const store = tx.objectStore(this.storeName);

      let count = 0;

      properties.forEach((prop) => {
        const req = store.put(prop); // put = upsert
        req.onsuccess = () => count++;
      });

      tx.oncomplete = () => resolve(count);
      tx.onerror    = (e) => reject(e.target.error);
    });
  }

  /**
   * Retrieve all properties from the store.
   * @returns {Promise<Array>}
   */
  async getAllProperties() {
    return this._promisify(this._tx('readonly').getAll());
  }

  /**
   * Retrieve a single property by its id.
   * @param {string} id
   * @returns {Promise<Object|undefined>}
   */
  async getProperty(id) {
    return this._promisify(this._tx('readonly').get(id));
  }

  /**
   * Update fields on an existing property.
   * @param {string} id
   * @param {Object} updates - Partial fields to merge
   * @returns {Promise}
   */
  async updateProperty(id, updates) {
    const existing = await this.getProperty(id);
    if (!existing) throw new Error(`Property ${id} not found`);
    const merged = { ...existing, ...updates };
    return this._promisify(this._tx('readwrite').put(merged));
  }

  /**
   * Delete a single property record.
   * @param {string} id
   */
  async deleteProperty(id) {
    return this._promisify(this._tx('readwrite').delete(id));
  }

  /**
   * Drop all records from the store (start fresh).
   * @returns {Promise}
   */
  async clearAll() {
    return this._promisify(this._tx('readwrite').clear());
  }

  /**
   * Count total records in the store.
   * @returns {Promise<number>}
   */
  async getCount() {
    return this._promisify(this._tx('readonly').count());
  }

  /**
   * Query properties by index with optional range.
   * @param {string} indexName - e.g. 'dealScore'
   * @param {IDBKeyRange|null} range
   * @returns {Promise<Array>}
   */
  async queryByIndex(indexName, range = null) {
    return new Promise((resolve, reject) => {
      const store   = this._tx('readonly');
      const index   = store.index(indexName);
      const request = range ? index.getAll(range) : index.getAll();
      request.onsuccess = (e) => resolve(e.target.result);
      request.onerror   = (e) => reject(e.target.error);
    });
  }

  /**
   * Get high-priority leads (dealScore >= threshold).
   * @param {number} threshold - default 70
   * @returns {Promise<Array>}
   */
  async getHighPriorityLeads(threshold = 70) {
    const range = IDBKeyRange.lowerBound(threshold);
    return this.queryByIndex('dealScore', range);
  }
}

/* Export singleton */
const db = new PropertyDatabase();
