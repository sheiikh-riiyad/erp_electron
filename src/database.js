const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const COMPANY_ID = 1;
const DEFAULT_CATALOGS = {
  suppliers: ['Temporary Supplier 1', 'Temporary Supplier 2', 'Temporary Supplier 3'],
  expenseCategories: [
    { name: 'Inventory & supplies', reasons: ['Packaging materials', 'Cleaning supplies', 'Other inventory'] },
    { name: 'Transport', reasons: ['Fuel', 'Vehicle maintenance', 'Delivery charge', 'Other transport'] },
    { name: 'Utilities', reasons: ['Electricity', 'Water', 'Internet or phone', 'Other utility'] },
    { name: 'Wages & labor', reasons: ['Staff wages', 'Temporary labor', 'Overtime'] },
    { name: 'Maintenance', reasons: ['Equipment repair', 'Building repair', 'Other maintenance'] },
    { name: 'Other', reasons: ['General business expense', 'Other'] },
  ],
  products: [
    { name: 'Sample Rice (25 kg bag)', unit: 'bag', unitPrice: 1800 },
    { name: 'Sample Rice (50 kg bag)', unit: 'bag', unitPrice: 3450 },
    { name: 'Sample Rice Bran', unit: 'kg', unitPrice: 42 },
  ],
  services: [
    { name: 'Sample Paddy Milling', unit: 'maund', unitPrice: 120 },
    { name: 'Sample Local Delivery', unit: 'service', unitPrice: 250 },
    { name: 'Sample Storage', unit: 'day', unitPrice: 50 },
  ],
  paymentMethods: [
    { name: 'Cash', isCash: 1 },
    { name: 'Bank transfer', isCash: 0 },
    { name: 'Mobile banking', isCash: 0 },
    { name: 'Cheque', isCash: 0 },
  ],
  paddyVarieties: ['Temporary Variety A', 'Temporary Variety B', 'Temporary Grade A'],
  purchaseCategories: ['Paddy', 'Rice', 'Packaging', 'Equipment', 'Other'],
};

const listConfig = {
  suppliers: { table: 'suppliers', hasExtra: false },
  expenseCategories: { table: 'expense_categories', hasExtra: false },
  products: { table: 'products', hasExtra: true },
  services: { table: 'services', hasExtra: true },
  paymentMethods: { table: 'payment_methods', hasExtra: true },
};

function requireText(value, label, { optional = false, max = 500 } = {}) {
  if (typeof value !== 'string') {
    if (optional && (value === undefined || value === null)) return '';
    throw new Error(`${label} must be text.`);
  }
  const text = value.trim();
  if (!optional && !text) throw new Error(`${label} is required.`);
  if (text.length > max) throw new Error(`${label} must be ${max} characters or fewer.`);
  return text;
}

function requireNumber(value, label, { min = 0, allowEmpty = false } = {}) {
  if (allowEmpty && (value === '' || value === null || value === undefined)) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min) {
    throw new Error(`${label} must be a number greater than or equal to ${min}.`);
  }
  return number;
}

function requireDate(value, label) {
  const date = requireText(value, label, { max: 10 });
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    throw new Error(`${label} must be a valid date.`);
  }
  return date;
}

function requireId(value, label) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`${label} is invalid.`);
  return id;
}

function createDatabase(databasePath) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new Database(databasePath);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');

  const schemaVersion = db.pragma('user_version', { simple: true });
  if (schemaVersion < 1) {
    const schema = fs.readFileSync(path.join(__dirname, 'database', 'schema.sql'), 'utf8');
    db.transaction(() => {
      db.exec(schema);
      db.pragma('user_version = 1');
    })();
  }
  if (schemaVersion < 2) {
    db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS purchase_categories (
          id INTEGER PRIMARY KEY,
          company_id INTEGER NOT NULL REFERENCES companies(id),
          name TEXT NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          UNIQUE (company_id, name)
        );
        CREATE TABLE IF NOT EXISTS paddy_varieties (
          id INTEGER PRIMARY KEY,
          company_id INTEGER NOT NULL REFERENCES companies(id),
          name TEXT NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          UNIQUE (company_id, name)
        );
      `);
      db.pragma('user_version = 2');
    })();
  }

  seedDatabase(db);
  return createRepository(db);
}

function seedDatabase(db) {
  const seed = db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO companies (id, name) VALUES (?, ?)').run(COMPANY_ID, 'Your Company Name');
    db.prepare('INSERT OR IGNORE INTO company_profiles (company_id) VALUES (?)').run(COMPANY_ID);

    const addNamedItems = (table, items, extraColumns = [], extraValues = () => []) => {
      const placeholders = ['?', '?', ...extraColumns.map(() => '?')].join(', ');
      const columns = ['company_id', 'name', ...extraColumns].join(', ');
      const statement = db.prepare(`INSERT OR IGNORE INTO ${table} (${columns}) VALUES (${placeholders})`);
      for (const item of items) {
        const name = typeof item === 'string' ? item : item.name;
        statement.run(COMPANY_ID, name, ...extraValues(item));
      }
    };

    addNamedItems('suppliers', DEFAULT_CATALOGS.suppliers);
    addNamedItems('products', DEFAULT_CATALOGS.products, ['unit', 'unit_price'], (item) => [item.unit, item.unitPrice]);
    addNamedItems('services', DEFAULT_CATALOGS.services, ['unit', 'unit_price'], (item) => [item.unit, item.unitPrice]);
    addNamedItems('payment_methods', DEFAULT_CATALOGS.paymentMethods, ['is_cash'], (item) => [item.isCash]);
    addNamedItems('expense_categories', DEFAULT_CATALOGS.expenseCategories);
    addNamedItems('paddy_varieties', DEFAULT_CATALOGS.paddyVarieties);
    addNamedItems('purchase_categories', DEFAULT_CATALOGS.purchaseCategories);

    const reasonStatement = db.prepare(
      'INSERT OR IGNORE INTO expense_reasons (category_id, name) VALUES (?, ?)',
    );
    const categoryStatement = db.prepare(
      'SELECT id FROM expense_categories WHERE company_id = ? AND name = ?',
    );
    for (const category of DEFAULT_CATALOGS.expenseCategories) {
      const row = categoryStatement.get(COMPANY_ID, category.name);
      for (const reason of category.reasons) reasonStatement.run(row.id, reason);
    }
  });
  seed();
}

function createRepository(db) {
  const allRows = (sql, ...args) => db.prepare(sql).all(...args);
  const oneRow = (sql, ...args) => db.prepare(sql).get(...args);
  const execute = (sql, ...args) => db.prepare(sql).run(...args);

  function getBusinessLists() {
    const expenses = allRows(
      `SELECT c.id, c.name, r.id AS reason_id, r.name AS reason_name
       FROM expense_categories c
       LEFT JOIN expense_reasons r ON r.category_id = c.id AND r.is_active = 1
       WHERE c.company_id = ? AND c.is_active = 1
       ORDER BY c.id, r.id`,
      COMPANY_ID,
    );
    const expenseCategories = [];
    for (const row of expenses) {
      let category = expenseCategories.find((item) => item.id === row.id);
      if (!category) {
        category = { id: row.id, name: row.name, reasons: [] };
        expenseCategories.push(category);
      }
      if (row.reason_id) category.reasons.push({ id: row.reason_id, name: row.reason_name });
    }

    return {
      suppliers: allRows('SELECT id, name, phone FROM suppliers WHERE company_id = ? AND is_active = 1 ORDER BY name', COMPANY_ID),
      expenseCategories,
      products: allRows('SELECT id, name, unit, unit_price AS unitPrice FROM products WHERE company_id = ? AND is_active = 1 ORDER BY name', COMPANY_ID),
      services: allRows('SELECT id, name, unit, unit_price AS unitPrice FROM services WHERE company_id = ? AND is_active = 1 ORDER BY name', COMPANY_ID),
      paymentMethods: allRows('SELECT id, name, is_cash AS isCash FROM payment_methods WHERE company_id = ? AND is_active = 1 ORDER BY id', COMPANY_ID),
      paddyVarieties: allRows('SELECT id, name FROM paddy_varieties WHERE company_id = ? AND is_active = 1 ORDER BY name', COMPANY_ID),
      purchaseCategories: allRows('SELECT id, name FROM purchase_categories WHERE company_id = ? AND is_active = 1 ORDER BY id', COMPANY_ID),
    };
  }

  function saveBusinessList(payload) {
    const listId = requireText(payload?.listId, 'List', { max: 40 });
    const config = listConfig[listId];
    if (!config) throw new Error('This business list cannot be changed.');
    if (!Array.isArray(payload.items)) throw new Error('List items must be an array.');

    const { table } = config;
    const allExisting = allRows(`SELECT id, name, is_active FROM ${table} WHERE company_id = ? ORDER BY id`, COMPANY_ID);
    const existing = allExisting.filter((row) => row.is_active === 1);
    const existingIds = new Set(allExisting.map((row) => row.id));
    const normalized = payload.items.map((item) => {
      const name = requireText(item?.name, 'Item name', { max: 150 });
      const matchingInactive = item?.id == null
        ? allExisting.find((row) => row.is_active === 0 && row.name.toLocaleLowerCase() === name.toLocaleLowerCase())
        : null;
      const id = item?.id == null
        ? matchingInactive?.id ?? null
        : requireId(item.id, 'Item');
      if (id && !existingIds.has(id)) throw new Error('A selected list item is no longer available.');
      const extra = {};
      if (listId === 'products' || listId === 'services') {
        extra.unit = requireText(item.unit ?? (listId === 'services' ? 'service' : 'unit'), 'Unit', { max: 40 });
        extra.unitPrice = requireNumber(item.unitPrice ?? 0, 'Unit price');
      }
      if (listId === 'paymentMethods') {
        extra.isCash = item.isCash === true || item.isCash === 1 ? 1 : 0;
      }
      return { id, name, ...extra };
    });

    const seen = new Set();
    const seenIds = new Set();
    for (const item of normalized) {
      const key = item.name.toLocaleLowerCase();
      if (seen.has(key)) throw new Error('List items must have unique names.');
      seen.add(key);
      if (item.id && seenIds.has(item.id)) throw new Error('List items must be unique.');
      if (item.id) seenIds.add(item.id);
    }

    db.transaction(() => {
      const update = listId === 'products'
        ? db.prepare('UPDATE products SET name = ?, unit = ?, unit_price = ?, is_active = 1 WHERE id = ? AND company_id = ?')
        : listId === 'services'
          ? db.prepare('UPDATE services SET name = ?, unit = ?, unit_price = ?, is_active = 1 WHERE id = ? AND company_id = ?')
          : listId === 'paymentMethods'
            ? db.prepare('UPDATE payment_methods SET name = ?, is_cash = ?, is_active = 1 WHERE id = ? AND company_id = ?')
            : db.prepare(`UPDATE ${table} SET name = ?, is_active = 1 WHERE id = ? AND company_id = ?`);

      const insert = listId === 'products'
        ? db.prepare('INSERT INTO products (company_id, name, unit, unit_price) VALUES (?, ?, ?, ?)')
        : listId === 'services'
          ? db.prepare('INSERT INTO services (company_id, name, unit, unit_price) VALUES (?, ?, ?, ?)')
          : listId === 'paymentMethods'
            ? db.prepare('INSERT INTO payment_methods (company_id, name, is_cash) VALUES (?, ?, ?)')
            : db.prepare(`INSERT INTO ${table} (company_id, name) VALUES (?, ?)`);

      for (const item of normalized) {
        if (item.id && allExisting.some((row) => row.id === item.id)) {
          if (listId === 'products' || listId === 'services') {
            update.run(item.name, item.unit, item.unitPrice, item.id, COMPANY_ID);
          } else if (listId === 'paymentMethods') {
            update.run(item.name, item.isCash, item.id, COMPANY_ID);
          } else {
            update.run(item.name, item.id, COMPANY_ID);
          }
        } else if (listId === 'products' || listId === 'services') {
          insert.run(COMPANY_ID, item.name, item.unit, item.unitPrice);
        } else if (listId === 'paymentMethods') {
          insert.run(COMPANY_ID, item.name, item.isCash);
        } else {
          insert.run(COMPANY_ID, item.name);
        }
      }

      if (listId === 'expenseCategories') {
        const categoryRows = allRows(
          'SELECT id FROM expense_categories WHERE company_id = ? AND is_active = 1',
          COMPANY_ID,
        );
        const addDefaultReason = db.prepare(
          'INSERT INTO expense_reasons (category_id, name) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM expense_reasons WHERE category_id = ? AND is_active = 1)',
        );
        for (const category of categoryRows) addDefaultReason.run(category.id, 'General', category.id);
      }

      const keptIds = normalized.filter((item) => item.id).map((item) => item.id);
      for (const row of existing) {
        if (!keptIds.includes(row.id) && !normalized.some((item) => item.name.toLocaleLowerCase() === row.name.toLocaleLowerCase())) {
          execute(`UPDATE ${table} SET is_active = 0 WHERE id = ? AND company_id = ?`, row.id, COMPANY_ID);
        }
      }
    })();

    return getBusinessLists();
  }

  function getCompanyProfile() {
    return oneRow(
      `SELECT c.name, p.address, p.phone, p.email, p.logo_data_url AS logoDataUrl
       FROM companies c JOIN company_profiles p ON p.company_id = c.id WHERE c.id = ?`,
      COMPANY_ID,
    );
  }

  function updateCompanyProfile(profile) {
    const name = requireText(profile?.name, 'Company name', { max: 150 });
    const address = requireText(profile.address ?? '', 'Address', { optional: true, max: 1000 });
    const phone = requireText(profile.phone ?? '', 'Contact number', { optional: true, max: 50 });
    const email = requireText(profile.email ?? '', 'Email address', { optional: true, max: 254 });
    const logoDataUrl = requireText(profile.logoDataUrl ?? '', 'Company logo', { optional: true, max: 7_000_000 });
    if (logoDataUrl && !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(logoDataUrl)) {
      throw new Error('Company logo must be a PNG, JPEG, WebP, or GIF image.');
    }

    db.transaction(() => {
      execute('UPDATE companies SET name = ? WHERE id = ?', name, COMPANY_ID);
      execute(
        `UPDATE company_profiles SET address = ?, phone = ?, email = ?, logo_data_url = ?, updated_at = CURRENT_TIMESTAMP
         WHERE company_id = ?`,
        address, phone, email, logoDataUrl, COMPANY_ID,
      );
    })();
    return getCompanyProfile();
  }

  function listEmployees() {
    return allRows(
      `SELECT id, name, role, phone, status FROM employees WHERE company_id = ?
       ORDER BY name COLLATE NOCASE`,
      COMPANY_ID,
    );
  }

  function addEmployee(employee) {
    const name = requireText(employee?.name, 'Employee name', { max: 150 });
    const role = requireText(employee?.role, 'Role', { max: 150 });
    const phone = requireText(employee?.phone ?? '', 'Phone number', { optional: true, max: 50 });
    const status = employee.status ?? 'active';
    if (status !== 'active' && status !== 'inactive') throw new Error('Employee status is invalid.');
    const result = execute(
      'INSERT INTO employees (company_id, name, role, phone, status) VALUES (?, ?, ?, ?, ?)',
      COMPANY_ID, name, role, phone, status,
    );
    return oneRow('SELECT id, name, role, phone, status FROM employees WHERE id = ?', result.lastInsertRowid);
  }

  function getValidPaymentMethod(id) {
    const paymentMethodId = requireId(id, 'Payment method');
    const method = oneRow(
      'SELECT id, name, is_cash FROM payment_methods WHERE id = ? AND company_id = ? AND is_active = 1',
      paymentMethodId, COMPANY_ID,
    );
    if (!method) throw new Error('The selected payment method is not available.');
    return method;
  }

  function createPaymentRecord({ direction, partyName = '', amount, paymentMethodId, paymentDate, reference = '', notes = '', relation = {} }) {
    if (direction !== 'in' && direction !== 'out') throw new Error('Payment direction is invalid.');
    const method = getValidPaymentMethod(paymentMethodId);
    const safeAmount = requireNumber(amount, 'Amount', { min: 0.01 });
    const safeDate = requireDate(paymentDate, 'Payment date');
    const party = requireText(partyName, 'Party name', { optional: true, max: 150 });
    const safeReference = requireText(reference, 'Reference number', { optional: true, max: 150 });
    const safeNotes = requireText(notes, 'Notes', { optional: true, max: 2000 });
    execute(
      `INSERT INTO payments
       (company_id, payment_method_id, direction, party_name, payment_date, reference, notes, amount,
        sale_id, purchase_id, paddy_entry_id, expense_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      COMPANY_ID, method.id, direction, party, safeDate, safeReference, safeNotes, safeAmount,
      relation.saleId ?? null, relation.purchaseId ?? null, relation.paddyEntryId ?? null, relation.expenseId ?? null,
    );
    return method;
  }

  function createSale(sale) {
    if (!Array.isArray(sale?.items) || sale.items.length === 0) throw new Error('Add at least one sale item.');
    const customerName = requireText(sale.customerName ?? '', 'Customer name', { optional: true, max: 150 });
    const saleDate = requireDate(sale.saleDate, 'Sale date');
    const reference = requireText(sale.reference ?? '', 'Reference number', { optional: true, max: 150 });
    const notes = requireText(sale.notes ?? '', 'Notes', { optional: true, max: 2000 });
    const items = sale.items.map((item) => {
      if (item.type !== 'product' && item.type !== 'service') throw new Error('Select a product or service for each sale item.');
      const itemId = requireId(item.itemId, 'Sale item');
      const table = item.type === 'product' ? 'products' : 'services';
      const catalogItem = oneRow(
        `SELECT id, name, unit, unit_price FROM ${table} WHERE id = ? AND company_id = ? AND is_active = 1`,
        itemId, COMPANY_ID,
      );
      if (!catalogItem) throw new Error('A selected sale item is no longer available.');
      const quantity = requireNumber(item.quantity, 'Quantity', { min: 0.000001 });
      const lineTotal = Math.round(quantity * catalogItem.unit_price * 100) / 100;
      return { type: item.type, catalogItem, quantity, lineTotal };
    });
    const total = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
    const amountReceived = requireNumber(sale.amountReceived ?? '', 'Amount received', { allowEmpty: true }) ?? 0;
    const paymentMethodId = amountReceived > 0 ? sale.paymentMethodId : null;
    if (amountReceived > 0 && !paymentMethodId) throw new Error('Select a payment method for the amount received.');
    if (amountReceived > total) throw new Error('Amount received cannot be greater than the sale total.');

    const create = db.transaction(() => {
      let customerId = null;
      if (customerName) {
        execute('INSERT OR IGNORE INTO customers (company_id, name) VALUES (?, ?)', COMPANY_ID, customerName);
        customerId = oneRow('SELECT id FROM customers WHERE company_id = ? AND name = ?', COMPANY_ID, customerName).id;
      }
      const result = execute(
        `INSERT INTO sales (company_id, customer_id, customer_name, sale_date, reference, notes, total)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        COMPANY_ID, customerId, customerName, saleDate, reference, notes, total,
      );
      for (const item of items) {
        execute(
          `INSERT INTO sale_items
           (sale_id, item_type, product_id, service_id, item_name, unit, quantity, unit_price, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          result.lastInsertRowid, item.type,
          item.type === 'product' ? item.catalogItem.id : null,
          item.type === 'service' ? item.catalogItem.id : null,
          item.catalogItem.name, item.catalogItem.unit, item.quantity, item.catalogItem.unit_price, item.lineTotal,
        );
      }
      if (amountReceived > 0) {
        createPaymentRecord({
          direction: 'in', partyName: customerName, amount: amountReceived, paymentMethodId,
          paymentDate: saleDate, reference, notes, relation: { saleId: result.lastInsertRowid },
        });
      }
      return result.lastInsertRowid;
    });
    return { id: create(), total };
  }

  function createPurchase(purchase) {
    if (!Array.isArray(purchase?.items) || purchase.items.length === 0) throw new Error('Add at least one purchase product.');
    const supplierId = requireId(purchase.supplierId, 'Supplier');
    const supplier = oneRow('SELECT id, name FROM suppliers WHERE id = ? AND company_id = ? AND is_active = 1', supplierId, COMPANY_ID);
    if (!supplier) throw new Error('The selected supplier is not available.');
    const category = requireText(purchase.category, 'Purchase category', { max: 100 });
    const purchaseDate = requireDate(purchase.purchaseDate, 'Purchase date');
    const reference = requireText(purchase.reference ?? '', 'Reference number', { optional: true, max: 150 });
    const notes = requireText(purchase.notes ?? '', 'Notes', { optional: true, max: 2000 });
    const items = purchase.items.map((item) => {
      const productName = requireText(item.productName, 'Product name', { max: 150 });
      const quantity = requireNumber(item.quantity, 'Quantity', { min: 0.000001 });
      const unitCost = requireNumber(item.unitCost, 'Unit cost');
      const description = requireText(item.description ?? '', 'Description', { optional: true, max: 1000 });
      const lineTotal = Math.round(quantity * unitCost * 100) / 100;
      return { productName, quantity, unitCost, description, lineTotal };
    });
    const total = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
    const amountPaid = requireNumber(purchase.amountPaid ?? '', 'Amount paid', { allowEmpty: true }) ?? 0;
    if (amountPaid > 0 && !purchase.paymentMethodId) throw new Error('Select a payment method for the amount paid.');
    if (amountPaid > total) throw new Error('Amount paid cannot be greater than the purchase total.');

    const attachmentLimit = 10 * 1024 * 1024;
    const create = db.transaction(() => {
      const result = execute(
        `INSERT INTO purchases (company_id, supplier_id, category, purchase_date, reference, notes, total)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        COMPANY_ID, supplierId, category, purchaseDate, reference, notes, total,
      );
      for (const [index, item] of items.entries()) {
        execute(
          `INSERT OR IGNORE INTO products (company_id, name) VALUES (?, ?)`,
          COMPANY_ID, item.productName,
        );
        const product = oneRow('SELECT id FROM products WHERE company_id = ? AND name = ?', COMPANY_ID, item.productName);
        const itemResult = execute(
          `INSERT INTO purchase_items (purchase_id, product_id, product_name, description, quantity, unit_cost, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          result.lastInsertRowid, product.id, item.productName, item.description, item.quantity, item.unitCost, item.lineTotal,
        );
        const attachments = purchase.items[index].attachments ?? [];
        if (!Array.isArray(attachments)) throw new Error('Product media must be a list of files.');
        for (const attachment of attachments) {
          const fileName = requireText(attachment.name, 'Attachment name', { max: 255 });
          const mimeType = requireText(attachment.mimeType, 'Attachment type', { max: 100 });
          const allowedType = mimeType.startsWith('image/') || mimeType.startsWith('video/') || mimeType === 'application/pdf';
          if (!allowedType) throw new Error('Attachments must be images, videos, or PDF files.');
          if (typeof attachment.dataBase64 !== 'string' || attachment.dataBase64.length > Math.ceil(attachmentLimit * 4 / 3) + 8) {
            throw new Error('Each attachment must be 10 MB or smaller.');
          }
          const data = Buffer.from(attachment.dataBase64, 'base64');
          if (!data.length || data.length > attachmentLimit) throw new Error('Each attachment must be 10 MB or smaller.');
          execute(
            'INSERT INTO purchase_attachments (purchase_item_id, file_name, mime_type, data) VALUES (?, ?, ?, ?)',
            itemResult.lastInsertRowid, fileName, mimeType, data,
          );
        }
      }
      if (amountPaid > 0) {
        createPaymentRecord({
          direction: 'out', partyName: supplier.name, amount: amountPaid, paymentMethodId: purchase.paymentMethodId,
          paymentDate: purchaseDate, reference, notes, relation: { purchaseId: result.lastInsertRowid },
        });
      }
      return result.lastInsertRowid;
    });
    return { id: create(), total };
  }

  function createPaddyEntry(entry) {
    const supplierId = requireId(entry.supplierId, 'Supplier');
    const supplier = oneRow('SELECT id, name FROM suppliers WHERE id = ? AND company_id = ? AND is_active = 1', supplierId, COMPANY_ID);
    if (!supplier) throw new Error('The selected supplier is not available.');
    const purchaseDate = requireDate(entry.purchaseDate, 'Purchase date');
    const reference = requireText(entry.reference ?? '', 'Reference number', { optional: true, max: 150 });
    const variety = requireText(entry.variety, 'Variety or grade', { max: 150 });
    const quantity = requireNumber(entry.quantity, 'Quantity', { min: 0.000001 });
    const unit = requireText(entry.unit, 'Unit', { max: 40 });
    const rate = requireNumber(entry.rate, 'Rate per unit');
    const total = Math.round(quantity * rate * 100) / 100;
    const notes = requireText(entry.notes ?? '', 'Notes', { optional: true, max: 2000 });
    if (!Array.isArray(entry.packages) || entry.packages.length === 0) throw new Error('Add at least one package category.');
    const packages = entry.packages.map((item) => ({
      category: requireText(item.category, 'Package category', { max: 50 }),
      quantity: requireNumber(item.quantity, 'Package quantity', { min: 0.000001 }),
    }));
    const amountPaid = requireNumber(entry.amountPaid ?? '', 'Amount paid', { allowEmpty: true }) ?? 0;
    if (amountPaid > 0 && !entry.paymentMethodId) throw new Error('Select a payment method for the amount paid.');
    if (amountPaid > total) throw new Error('Amount paid cannot be greater than the paddy entry total.');

    const create = db.transaction(() => {
      const result = execute(
        `INSERT INTO paddy_entries
         (company_id, supplier_id, purchase_date, reference, variety, quantity, unit, rate, total, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        COMPANY_ID, supplierId, purchaseDate, reference, variety, quantity, unit, rate, total, notes,
      );
      for (const item of packages) {
        execute(
          'INSERT INTO paddy_entry_packages (paddy_entry_id, category, quantity) VALUES (?, ?, ?)',
          result.lastInsertRowid, item.category, item.quantity,
        );
      }
      if (amountPaid > 0) {
        createPaymentRecord({
          direction: 'out', partyName: supplier.name, amount: amountPaid, paymentMethodId: entry.paymentMethodId,
          paymentDate: purchaseDate, reference, notes, relation: { paddyEntryId: result.lastInsertRowid },
        });
      }
      return result.lastInsertRowid;
    });
    return { id: create(), total };
  }

  function createExpense(expense) {
    const reasonId = requireId(expense.reasonId, 'Expense reason');
    const reason = oneRow(
      `SELECT r.id, r.name, c.name AS category_name FROM expense_reasons r
       JOIN expense_categories c ON c.id = r.category_id
       WHERE r.id = ? AND r.is_active = 1 AND c.company_id = ? AND c.is_active = 1`,
      reasonId, COMPANY_ID,
    );
    if (!reason) throw new Error('The selected expense reason is not available.');
    const expenseDate = requireDate(expense.expenseDate, 'Expense date');
    const amount = requireNumber(expense.amount, 'Cost', { min: 0.01 });
    const reference = requireText(expense.reference ?? '', 'Reference number', { optional: true, max: 150 });
    const notes = requireText(expense.notes ?? '', 'Notes', { optional: true, max: 2000 });

    const create = db.transaction(() => {
      const result = execute(
        `INSERT INTO expenses (company_id, reason_id, expense_date, reference, notes, amount)
         VALUES (?, ?, ?, ?, ?, ?)`,
        COMPANY_ID, reasonId, expenseDate, reference, notes, amount,
      );
      createPaymentRecord({
        direction: 'out', partyName: reason.name, amount, paymentMethodId: expense.paymentMethodId,
        paymentDate: expenseDate, reference, notes, relation: { expenseId: result.lastInsertRowid },
      });
      return result.lastInsertRowid;
    });
    return { id: create(), total: amount };
  }

  function createStandalonePayment(payment) {
    const direction = payment.direction === 'received' ? 'in' : payment.direction === 'paid' ? 'out' : null;
    if (!direction) throw new Error('Select money received or money paid.');
    const partyName = requireText(payment.partyName, 'Customer or supplier name', { max: 150 });
    const result = execute(
      `INSERT INTO payments
       (company_id, payment_method_id, direction, party_name, payment_date, reference, notes, amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      COMPANY_ID,
      getValidPaymentMethod(payment.paymentMethodId).id,
      direction,
      partyName,
      requireDate(payment.paymentDate, 'Payment date'),
      requireText(payment.reference ?? '', 'Reference number', { optional: true, max: 150 }),
      requireText(payment.notes ?? '', 'Notes', { optional: true, max: 2000 }),
      requireNumber(payment.amount, 'Amount', { min: 0.01 }),
    );
    return { id: result.lastInsertRowid };
  }

  function getCashView() {
    const summary = oneRow(
      `SELECT
         COALESCE(SUM(CASE WHEN p.direction = 'in' THEN p.amount ELSE 0 END), 0) AS moneyIn,
         COALESCE(SUM(CASE WHEN p.direction = 'out' THEN p.amount ELSE 0 END), 0) AS moneyOut
       FROM payments p JOIN payment_methods m ON m.id = p.payment_method_id
       WHERE p.company_id = ? AND m.is_cash = 1`,
      COMPANY_ID,
    );
    const transactions = allRows(
      `SELECT p.id, p.payment_date AS date, p.party_name AS details, p.reference,
              p.direction, p.amount, m.name AS payment_method
       FROM payments p JOIN payment_methods m ON m.id = p.payment_method_id
       WHERE p.company_id = ? AND m.is_cash = 1
       ORDER BY p.payment_date DESC, p.id DESC`,
      COMPANY_ID,
    );
    return { ...summary, cashBalance: summary.moneyIn - summary.moneyOut, transactions };
  }

  function getDayBook(dateValue) {
    const date = requireDate(dateValue, 'Day Book date');
    const transactions = allRows(
      `SELECT type, details, date, amount, money_in AS moneyIn, money_out AS moneyOut, reference FROM (
         SELECT 'Paddy entry' AS type, s.name || ' · ' || p.variety AS details, p.purchase_date AS date,
                p.total AS amount, 0 AS money_in, 0 AS money_out, p.reference AS reference, p.id AS sort_id
         FROM paddy_entries p JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.company_id = ? AND p.purchase_date = ?
         UNION ALL
         SELECT 'Sale', COALESCE(NULLIF(s.customer_name, ''), 'Sale'), s.sale_date,
                s.total, 0, 0, s.reference, s.id
         FROM sales s WHERE s.company_id = ? AND s.sale_date = ?
         UNION ALL
         SELECT 'Purchase', su.name || ' · ' || p.category, p.purchase_date,
                p.total, 0, 0, p.reference, p.id
         FROM purchases p JOIN suppliers su ON su.id = p.supplier_id
         WHERE p.company_id = ? AND p.purchase_date = ?
         UNION ALL
         SELECT 'Expense', r.name, e.expense_date, e.amount, 0, 0, e.reference, e.id
         FROM expenses e JOIN expense_reasons r ON r.id = e.reason_id
         WHERE e.company_id = ? AND e.expense_date = ?
         UNION ALL
         SELECT CASE WHEN p.direction = 'in' THEN 'Cash in' ELSE 'Cash out' END,
                COALESCE(NULLIF(p.party_name, ''), m.name), p.payment_date,
                p.amount, CASE WHEN p.direction = 'in' THEN p.amount ELSE 0 END,
                CASE WHEN p.direction = 'out' THEN p.amount ELSE 0 END,
                p.reference, p.id
         FROM payments p JOIN payment_methods m ON m.id = p.payment_method_id
         WHERE p.company_id = ? AND p.payment_date = ?
       ) ORDER BY date DESC, sort_id DESC`,
      COMPANY_ID, date, COMPANY_ID, date, COMPANY_ID, date, COMPANY_ID, date, COMPANY_ID, date,
    );
    const totals = transactions.reduce(
      (result, transaction) => ({
        moneyIn: result.moneyIn + transaction.moneyIn,
        moneyOut: result.moneyOut + transaction.moneyOut,
      }),
      { moneyIn: 0, moneyOut: 0 },
    );
    return { date, transactions, ...totals };
  }

  function getDashboardSummary() {
    const currentDate = new Date();
    const today = [
      currentDate.getFullYear(),
      String(currentDate.getMonth() + 1).padStart(2, '0'),
      String(currentDate.getDate()).padStart(2, '0'),
    ].join('-');
    const sales = oneRow(
      `SELECT COALESCE(SUM(total), 0) AS allTime,
              COALESCE(SUM(CASE WHEN sale_date = ? THEN total ELSE 0 END), 0) AS today
       FROM sales WHERE company_id = ?`,
      today, COMPANY_ID,
    );
    const cash = getCashView();
    const month = today.slice(0, 7);
    const seasonCash = oneRow(
      `SELECT COALESCE(SUM(CASE WHEN p.direction = 'in' THEN p.amount ELSE -p.amount END), 0) AS total
       FROM payments p JOIN payment_methods m ON m.id = p.payment_method_id
       WHERE p.company_id = ? AND m.is_cash = 1 AND substr(p.payment_date, 1, 7) = ?`,
      COMPANY_ID, month,
    ).total;
    return {
      totalSales: sales.allTime,
      todaySales: sales.today,
      netCash: cash.cashBalance,
      seasonCash,
    };
  }

  function close() {
    db.close();
  }

  return {
    close,
    getBusinessLists,
    saveBusinessList,
    getCompanyProfile,
    updateCompanyProfile,
    listEmployees,
    addEmployee,
    createSale,
    createPurchase,
    createPaddyEntry,
    createExpense,
    createStandalonePayment,
    getCashView,
    getDayBook,
    getDashboardSummary,
  };
}

module.exports = { createDatabase };
