(function (global) {
  "use strict";

  const DB_NAME = "DayLedgerDB";
  const DB_VERSION = 1;
  const STORE_TX = "transactions";
  const STORE_META = "settings";
  const FALLBACK_KEY_TX = "dayledger_tx_v1";
  const FALLBACK_KEY_META = "dayledger_meta_v1";

  const DEFAULT_EXPENSE_CATEGORIES = [
    { id: "food", name: "Food", icon: "🍔", color: "#ef4444", type: "expense" },
    { id: "transport", name: "Transport", icon: "🚌", color: "#f59e0b", type: "expense" },
    { id: "groceries", name: "Groceries", icon: "🛒", color: "#10b981", type: "expense" },
    { id: "bills", name: "Bills", icon: "💡", color: "#3b82f6", type: "expense" },
    { id: "shopping", name: "Shopping", icon: "🛍️", color: "#ec4899", type: "expense" },
    { id: "health", name: "Health", icon: "💊", color: "#14b8a6", type: "expense" },
    { id: "fun", name: "Fun", icon: "🎬", color: "#8b5cf6", type: "expense" },
    { id: "other", name: "Other", icon: "📦", color: "#64748b", type: "expense" }
  ];

  const DEFAULT_INCOME_CATEGORIES = [
    { id: "salary", name: "Salary", icon: "💼", color: "#16a34a", type: "income" },
    { id: "freelance", name: "Freelance", icon: "💻", color: "#0d9488", type: "income" },
    { id: "gift", name: "Gift", icon: "🎁", color: "#0ea5e9", type: "income" },
    { id: "other_inc", name: "Other", icon: "💰", color: "#84cc16", type: "income" }
  ];

  const EXTRA_COLORS = [
    "#f97316", "#06b6d4", "#6366f1", "#d946ef", "#e11d48", "#059669", "#ca8a04", "#0284c7"
  ];

  const DEFAULT_SETTINGS = {
    currency: "INR",
    monthlyBudget: 25000,
    dailyBudget: 1000,
    theme: "system",
    customCategories: [],
    lastBackup: null
  };

  function toLocalDateStr(date) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function toLocalTimeStr(date) {
    const d = date instanceof Date ? date : new Date(date);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function genId() {
    if (global.crypto && typeof global.crypto.randomUUID === "function") {
      return global.crypto.randomUUID();
    }
    return `tx_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  let dbPromise = null;
  let useFallback = false;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!global.indexedDB) {
        useFallback = true;
        resolve(null);
        return;
      }
      try {
        const req = global.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_TX)) {
            const store = db.createObjectStore(STORE_TX, { keyPath: "id" });
            store.createIndex("date", "date", { unique: false });
            store.createIndex("category", "category", { unique: false });
            store.createIndex("type", "type", { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: "key" });
          }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = () => {
          useFallback = true;
          resolve(null);
        };
        req.onblocked = () => {
          useFallback = true;
          resolve(null);
        };
      } catch (err) {
        useFallback = true;
        resolve(null);
      }
    });
    return dbPromise;
  }

  function readFallbackTx() {
    try {
      const raw = global.localStorage.getItem(FALLBACK_KEY_TX);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function writeFallbackTx(list) {
    global.localStorage.setItem(FALLBACK_KEY_TX, JSON.stringify(list));
  }

  function readFallbackMeta() {
    try {
      const raw = global.localStorage.getItem(FALLBACK_KEY_META);
      return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function writeFallbackMeta(obj) {
    global.localStorage.setItem(FALLBACK_KEY_META, JSON.stringify(obj));
  }

  const DayLedgerDB = {
    DEFAULT_EXPENSE_CATEGORIES,
    DEFAULT_INCOME_CATEGORIES,
    DEFAULT_SETTINGS,
    EXTRA_COLORS,
    toLocalDateStr,
    toLocalTimeStr,

    async init() {
      await openDB();
      return { engine: useFallback ? "localStorage" : "IndexedDB" };
    },

    getEngine() {
      return useFallback ? "localStorage (Fallback)" : "IndexedDB (Offline)";
    },

    async getSettings() {
      const db = await openDB();
      if (!db) return readFallbackMeta();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_META, "readonly");
        const req = tx.objectStore(STORE_META).getAll();
        req.onsuccess = () => {
          const out = { ...DEFAULT_SETTINGS };
          for (const item of req.result || []) {
            out[item.key] = item.value;
          }
          resolve(out);
        };
        req.onerror = () => resolve({ ...DEFAULT_SETTINGS });
      });
    },

    async saveSettings(partial) {
      const current = await this.getSettings();
      const merged = { ...current, ...partial };
      const db = await openDB();
      if (!db) {
        writeFallbackMeta(merged);
        return merged;
      }
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_META, "readwrite");
        const store = tx.objectStore(STORE_META);
        for (const [key, value] of Object.entries(partial)) {
          store.put({ key, value });
        }
        tx.oncomplete = () => resolve(merged);
        tx.onerror = () => reject(tx.error);
      });
    },

    async getAllTransactions() {
      const db = await openDB();
      if (!db) {
        return readFallbackTx().sort(sortTxDesc);
      }
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_TX, "readonly");
        const req = tx.objectStore(STORE_TX).getAll();
        req.onsuccess = () => resolve((req.result || []).sort(sortTxDesc));
        req.onerror = () => resolve([]);
      });
    },

    async addTransaction(data) {
      const now = Date.now();
      const record = {
        id: data.id || genId(),
        type: data.type === "income" ? "income" : "expense",
        amount: Math.max(0, Number(data.amount) || 0),
        category: data.category || "other",
        date: data.date || toLocalDateStr(new Date()),
        time: data.time || toLocalTimeStr(new Date()),
        paymentMethod: data.paymentMethod || "UPI",
        note: (data.note || "").trim(),
        createdAt: data.createdAt || now,
        updatedAt: now
      };
      const db = await openDB();
      if (!db) {
        const list = readFallbackTx();
        list.push(record);
        writeFallbackTx(list);
        return record;
      }
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_TX, "readwrite");
        tx.objectStore(STORE_TX).put(record);
        tx.oncomplete = () => resolve(record);
        tx.onerror = () => reject(tx.error);
      });
    },

    async updateTransaction(id, updates) {
      const all = await this.getAllTransactions();
      const existing = all.find((t) => t.id === id);
      if (!existing) throw new Error("Transaction not found");
      const updated = {
        ...existing,
        ...updates,
        id,
        amount: Math.max(0, Number(updates.amount ?? existing.amount) || 0),
        note: (updates.note ?? existing.note ?? "").trim(),
        updatedAt: Date.now()
      };
      const db = await openDB();
      if (!db) {
        const next = all.map((t) => (t.id === id ? updated : t));
        writeFallbackTx(next);
        return updated;
      }
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_TX, "readwrite");
        tx.objectStore(STORE_TX).put(updated);
        tx.oncomplete = () => resolve(updated);
        tx.onerror = () => reject(tx.error);
      });
    },

    async deleteTransaction(id) {
      const db = await openDB();
      if (!db) {
        const next = readFallbackTx().filter((t) => t.id !== id);
        writeFallbackTx(next);
        return;
      }
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_TX, "readwrite");
        tx.objectStore(STORE_TX).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },

    async bulkPutTransactions(items) {
      const db = await openDB();
      if (!db) {
        const existing = readFallbackTx();
        const map = new Map(existing.map((i) => [i.id, i]));
        for (const item of items) {
          map.set(item.id, item);
        }
        writeFallbackTx(Array.from(map.values()));
        return;
      }
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_TX, "readwrite");
        const store = tx.objectStore(STORE_TX);
        for (const item of items) {
          store.put(item);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },

    async clearAllTransactions() {
      const db = await openDB();
      if (!db) {
        writeFallbackTx([]);
        return;
      }
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_TX, "readwrite");
        tx.objectStore(STORE_TX).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },

    async exportBackup() {
      const [transactions, settings] = await Promise.all([
        this.getAllTransactions(),
        this.getSettings()
      ]);
      const nowIso = new Date().toISOString();
      await this.saveSettings({ lastBackup: nowIso });
      return {
        app: "DayLedger",
        version: 1,
        exportedAt: nowIso,
        settings: { ...settings, lastBackup: nowIso },
        transactions
      };
    },

    async importBackup(payload) {
      if (!payload || !Array.isArray(payload.transactions)) {
        throw new Error("Invalid backup file format.");
      }
      const cleanTx = payload.transactions
        .filter((t) => t && t.amount != null && t.date)
        .map((t) => ({
          id: t.id || genId(),
          type: t.type === "income" ? "income" : "expense",
          amount: Math.max(0, Number(t.amount) || 0),
          category: String(t.category || "other"),
          date: String(t.date),
          time: String(t.time || "12:00"),
          paymentMethod: String(t.paymentMethod || "UPI"),
          note: String(t.note || "").trim(),
          createdAt: Number(t.createdAt) || Date.now(),
          updatedAt: Date.now()
        }));

      await this.bulkPutTransactions(cleanTx);
      if (payload.settings && typeof payload.settings === "object") {
        const allowed = {};
        if (payload.settings.currency) allowed.currency = String(payload.settings.currency);
        if (payload.settings.monthlyBudget != null) allowed.monthlyBudget = Number(payload.settings.monthlyBudget) || 0;
        if (payload.settings.dailyBudget != null) allowed.dailyBudget = Number(payload.settings.dailyBudget) || 0;
        if (Array.isArray(payload.settings.customCategories)) {
          allowed.customCategories = payload.settings.customCategories;
        }
        await this.saveSettings(allowed);
      }
      return cleanTx.length;
    },

    async buildCSV(categoriesMap) {
      const txs = await this.getAllTransactions();
      const header = ["Date", "Time", "Type", "Category", "Amount", "Payment Method", "Note"];
      const rows = [header.join(",")];
      for (const t of txs) {
        const catName = (categoriesMap[t.category] && categoriesMap[t.category].name) || t.category;
        const fields = [
          t.date,
          t.time,
          t.type,
          catName,
          t.amount.toFixed(2),
          t.paymentMethod,
          t.note
        ].map(csvEscape);
        rows.push(fields.join(","));
      }
      return rows.join("\r\n");
    },

    async seedSampleData(referenceDate) {
      const ref = referenceDate ? new Date(referenceDate) : new Date();
      const samples = [];
      const dayTemplates = [
        [
          { type: "income", category: "salary", amount: 42000, paymentMethod: "Bank", note: "Monthly salary", time: "09:30" }
        ],
        [
          { type: "expense", category: "groceries", amount: 640, paymentMethod: "UPI", note: "Vegetables & milk", time: "10:15" },
          { type: "expense", category: "food", amount: 220, paymentMethod: "UPI", note: "Masala dosa & coffee", time: "13:10" }
        ],
        [
          { type: "expense", category: "transport", amount: 180, paymentMethod: "UPI", note: "Metro pass recharge", time: "08:45" },
          { type: "expense", category: "food", amount: 340, paymentMethod: "Card", note: "Team lunch", time: "13:40" }
        ],
        [
          { type: "expense", category: "bills", amount: 1450, paymentMethod: "UPI", note: "Electricity & Wi-Fi", time: "11:00" }
        ],
        [
          { type: "expense", category: "shopping", amount: 1290, paymentMethod: "Card", note: "Running socks & tee", time: "18:20" },
          { type: "expense", category: "food", amount: 190, paymentMethod: "Cash", note: "Evening snacks", time: "19:30" }
        ],
        [
          { type: "expense", category: "health", amount: 480, paymentMethod: "UPI", note: "Pharmacy essentials", time: "16:15" },
          { type: "expense", category: "transport", amount: 145, paymentMethod: "UPI", note: "Auto ride", time: "17:00" }
        ],
        [
          { type: "expense", category: "fun", amount: 620, paymentMethod: "Card", note: "Movie tickets", time: "20:00" },
          { type: "expense", category: "food", amount: 410, paymentMethod: "UPI", note: "Dinner with friends", time: "21:45" }
        ],
        [
          { type: "income", category: "freelance", amount: 6500, paymentMethod: "Bank", note: "UI design milestone", time: "15:20" },
          { type: "expense", category: "groceries", amount: 890, paymentMethod: "UPI", note: "Weekly pantry stock", time: "18:05" }
        ],
        [
          { type: "expense", category: "food", amount: 265, paymentMethod: "UPI", note: "Biryani bowl", time: "13:20" },
          { type: "expense", category: "transport", amount: 320, paymentMethod: "Card", note: "Fuel refill", time: "18:40" }
        ],
        [
          { type: "expense", category: "other", amount: 350, paymentMethod: "Cash", note: "Laundry & stationery", time: "11:30" }
        ]
      ];

      for (let offset = 15; offset >= 0; offset--) {
        const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - offset);
        const dateStr = toLocalDateStr(d);
        if (offset === 14) {
          for (const item of dayTemplates[0]) {
            samples.push({ ...item, id: genId(), date: dateStr, createdAt: Date.now() - offset * 86400000, updatedAt: Date.now() });
          }
          continue;
        }
        const tpl = dayTemplates[(offset % (dayTemplates.length - 1)) + 1];
        for (const item of tpl) {
          samples.push({
            ...item,
            id: genId(),
            amount: Math.round(item.amount * (0.85 + ((offset * 17) % 35) / 100)),
            date: dateStr,
            createdAt: Date.now() - offset * 86400000,
            updatedAt: Date.now()
          });
        }
      }

      await this.bulkPutTransactions(samples);
      return samples.length;
    }
  };

  function sortTxDesc(a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.time !== b.time) return a.time < b.time ? 1 : -1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  }

  function csvEscape(value) {
    const str = String(value ?? "");
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  global.DayLedgerDB = DayLedgerDB;
})(window);
