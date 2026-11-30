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

function parseDutyScheduleTime(value, label) {
  const time = requireText(value, label, { max: 8 });
  const match = /^([1-9]|0[1-9]|1[0-2]):([0-5]\d)\s*(AM|PM)$/i.exec(time);
  if (!match) throw new Error(`${label} must use hh:mm AM/PM format.`);

  const hour12 = Number(match[1]);
  const hour24 = (hour12 % 12) + (match[3].toUpperCase() === 'PM' ? 12 : 0);
  return `${String(hour24).padStart(2, '0')}:${match[2]}`;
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
  if (schemaVersion < 3) {
    db.transaction(() => {
      db.prepare(
        "UPDATE payments SET direction = 'in' WHERE paddy_entry_id IS NOT NULL AND direction = 'out'",
      ).run();
      db.pragma('user_version = 3');
    })();
  }
  if (schemaVersion < 4) {
    db.transaction(() => {
      const supplierColumns = new Set(db.pragma('table_info(suppliers)').map((column) => column.name));
      if (!supplierColumns.has('address')) {
        db.exec("ALTER TABLE suppliers ADD COLUMN address TEXT NOT NULL DEFAULT ''");
      }
      if (!supplierColumns.has('email')) {
        db.exec("ALTER TABLE suppliers ADD COLUMN email TEXT NOT NULL DEFAULT ''");
      }
      db.pragma('user_version = 4');
    })();
  }
  if (schemaVersion < 5) {
    db.transaction(() => {
      const employeeColumns = new Set(db.pragma('table_info(employees)').map((column) => column.name));
      if (!employeeColumns.has('address')) {
        db.exec("ALTER TABLE employees ADD COLUMN address TEXT NOT NULL DEFAULT ''");
      }
      if (!employeeColumns.has('email')) {
        db.exec("ALTER TABLE employees ADD COLUMN email TEXT NOT NULL DEFAULT ''");
      }
      if (!employeeColumns.has('monthly_salary')) {
        db.exec('ALTER TABLE employees ADD COLUMN monthly_salary REAL NOT NULL DEFAULT 0 CHECK (monthly_salary >= 0)');
      }
      if (!employeeColumns.has('start_date')) {
        db.exec("ALTER TABLE employees ADD COLUMN start_date TEXT NOT NULL DEFAULT ''");
      }
      const paymentColumns = new Set(db.pragma('table_info(payments)').map((column) => column.name));
      if (!paymentColumns.has('employee_id')) {
        db.exec('ALTER TABLE payments ADD COLUMN employee_id INTEGER REFERENCES employees(id)');
      }
      db.exec("UPDATE employees SET start_date = substr(created_at, 1, 10) WHERE start_date = ''");
      db.pragma('user_version = 5');
    })();
  }
  if (schemaVersion < 7) {
    db.transaction(() => {
      const employeeColumns = new Set(db.pragma('table_info(employees)').map((column) => column.name));
      if (!employeeColumns.has('duty_start_time')) {
        db.exec('ALTER TABLE employees ADD COLUMN duty_start_time TEXT');
      }
      if (!employeeColumns.has('duty_end_time')) {
        db.exec('ALTER TABLE employees ADD COLUMN duty_end_time TEXT');
      }
      db.pragma('user_version = 7');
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
      suppliers: allRows('SELECT id, name, phone, address, email FROM suppliers WHERE company_id = ? AND is_active = 1 ORDER BY name', COMPANY_ID),
      expenseCategories,
      products: allRows('SELECT id, name, unit, unit_price AS unitPrice FROM products WHERE company_id = ? AND is_active = 1 ORDER BY name', COMPANY_ID),
      services: allRows('SELECT id, name, unit, unit_price AS unitPrice FROM services WHERE company_id = ? AND is_active = 1 ORDER BY name', COMPANY_ID),
      paymentMethods: allRows('SELECT id, name, is_cash AS isCash FROM payment_methods WHERE company_id = ? AND is_active = 1 ORDER BY id', COMPANY_ID),
      paddyVarieties: allRows('SELECT id, name FROM paddy_varieties WHERE company_id = ? AND is_active = 1 ORDER BY name', COMPANY_ID),
      purchaseCategories: allRows('SELECT id, name FROM purchase_categories WHERE company_id = ? AND is_active = 1 ORDER BY id', COMPANY_ID),
    };
  }

  function getContacts() {
    return {
      suppliers: allRows(
        'SELECT id, name, phone, address, email FROM suppliers WHERE company_id = ? AND is_active = 1 ORDER BY name',
        COMPANY_ID,
      ),
      customers: allRows(
        'SELECT id, name, phone FROM customers WHERE company_id = ? ORDER BY name',
        COMPANY_ID,
      ),
    };
  }

  function saveContact(payload) {
    const type = requireText(payload?.type, 'Contact type', { max: 20 });
    if (type !== 'supplier' && type !== 'customer') throw new Error('Choose a supplier or customer.');
    const name = requireText(payload?.name, 'Name', { max: 150 });
    const phone = requireText(payload?.phone ?? '', 'Phone number', { optional: true, max: 50 });
    const address = type === 'supplier'
      ? requireText(payload?.address ?? '', 'Address', { optional: true, max: 300 })
      : '';
    const email = type === 'supplier'
      ? requireText(payload?.email ?? '', 'Email address', { optional: true, max: 254 })
      : '';
    const table = type === 'supplier' ? 'suppliers' : 'customers';
    const contactId = payload?.id == null ? null : requireId(payload.id, 'Contact');
    const existingById = contactId === null
      ? null
      : oneRow(`SELECT id FROM ${table} WHERE id = ? AND company_id = ?`, contactId, COMPANY_ID);
    if (contactId !== null && !existingById) throw new Error(`The selected ${type} is not available.`);
    const existingByName = oneRow(
      `SELECT id, ${type === 'supplier' ? 'is_active' : '1 AS is_active'} FROM ${table}
       WHERE company_id = ? AND name = ? COLLATE NOCASE`,
      COMPANY_ID,
      name,
    );
    if (existingByName && existingByName.id !== contactId
      && (existingByName.is_active === 1 || type === 'customer')) {
      throw new Error(`A ${type} with this name already exists.`);
    }

    if (contactId !== null) {
      if (type === 'supplier') {
        execute(
          'UPDATE suppliers SET name = ?, phone = ?, address = ?, email = ?, is_active = 1 WHERE id = ? AND company_id = ?',
          name,
          phone,
          address,
          email,
          contactId,
          COMPANY_ID,
        );
      } else {
        execute('UPDATE customers SET name = ?, phone = ? WHERE id = ? AND company_id = ?', name, phone, contactId, COMPANY_ID);
      }
      return oneRow(
        `SELECT id, name, phone${type === 'supplier' ? ', address, email' : ''} FROM ${table} WHERE id = ?`,
        contactId,
      );
    }

    if (existingByName) {
      execute(
        'UPDATE suppliers SET phone = ?, address = ?, email = ?, is_active = 1 WHERE id = ? AND company_id = ?',
        phone,
        address,
        email,
        existingByName.id,
        COMPANY_ID,
      );
      return oneRow('SELECT id, name, phone, address, email FROM suppliers WHERE id = ?', existingByName.id);
    }
    const result = execute(
      type === 'supplier'
        ? 'INSERT INTO suppliers (company_id, name, phone, address, email) VALUES (?, ?, ?, ?, ?)'
        : 'INSERT INTO customers (company_id, name, phone) VALUES (?, ?, ?)',
      ...(type === 'supplier'
        ? [COMPANY_ID, name, phone, address, email]
        : [COMPANY_ID, name, phone]),
    );
    return oneRow(
      `SELECT id, name, phone${type === 'supplier' ? ', address, email' : ''} FROM ${table} WHERE id = ?`,
      result.lastInsertRowid,
    );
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
      if (listId === 'suppliers') {
        extra.phone = requireText(item.phone ?? '', 'Supplier phone number', { optional: true, max: 50 });
        extra.address = requireText(item.address ?? '', 'Supplier address', { optional: true, max: 300 });
        extra.email = requireText(item.email ?? '', 'Supplier email address', { optional: true, max: 254 });
      }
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
    if (listId === 'paymentMethods' && normalized.filter((item) => item.isCash).length > 1) {
      throw new Error('Choose only one default account.');
    }
    if (listId === 'paymentMethods' && normalized.length === 0) {
      throw new Error('At least one payment method must remain available.');
    }
    if (listId === 'paymentMethods') {
      for (const row of existing) {
        if (seenIds.has(row.id)) continue;
        const hasPayments = oneRow(
          'SELECT id FROM payments WHERE company_id = ? AND payment_method_id = ? LIMIT 1',
          COMPANY_ID,
          row.id,
        );
        if (hasPayments) {
          throw new Error(`"${row.name}" has recorded transactions and cannot be deleted. Rename the account instead.`);
        }
      }
    }

    db.transaction(() => {
      if (listId === 'paymentMethods') {
        execute('UPDATE payment_methods SET is_cash = 0 WHERE company_id = ?', COMPANY_ID);
      }
      const update = listId === 'products'
        ? db.prepare('UPDATE products SET name = ?, unit = ?, unit_price = ?, is_active = 1 WHERE id = ? AND company_id = ?')
        : listId === 'suppliers'
          ? db.prepare('UPDATE suppliers SET name = ?, phone = ?, address = ?, email = ?, is_active = 1 WHERE id = ? AND company_id = ?')
        : listId === 'services'
          ? db.prepare('UPDATE services SET name = ?, unit = ?, unit_price = ?, is_active = 1 WHERE id = ? AND company_id = ?')
          : listId === 'paymentMethods'
            ? db.prepare('UPDATE payment_methods SET name = ?, is_cash = ?, is_active = 1 WHERE id = ? AND company_id = ?')
            : db.prepare(`UPDATE ${table} SET name = ?, is_active = 1 WHERE id = ? AND company_id = ?`);

      const insert = listId === 'products'
        ? db.prepare('INSERT INTO products (company_id, name, unit, unit_price) VALUES (?, ?, ?, ?)')
        : listId === 'suppliers'
          ? db.prepare('INSERT INTO suppliers (company_id, name, phone, address, email) VALUES (?, ?, ?, ?, ?)')
        : listId === 'services'
          ? db.prepare('INSERT INTO services (company_id, name, unit, unit_price) VALUES (?, ?, ?, ?)')
          : listId === 'paymentMethods'
            ? db.prepare('INSERT INTO payment_methods (company_id, name, is_cash) VALUES (?, ?, ?)')
            : db.prepare(`INSERT INTO ${table} (company_id, name) VALUES (?, ?)`);

      for (const item of normalized) {
        if (item.id && allExisting.some((row) => row.id === item.id)) {
          if (listId === 'products' || listId === 'services') {
            update.run(item.name, item.unit, item.unitPrice, item.id, COMPANY_ID);
          } else if (listId === 'suppliers') {
            update.run(item.name, item.phone, item.address, item.email, item.id, COMPANY_ID);
          } else if (listId === 'paymentMethods') {
            update.run(item.name, item.isCash, item.id, COMPANY_ID);
          } else {
            update.run(item.name, item.id, COMPANY_ID);
          }
        } else if (listId === 'products' || listId === 'services') {
          insert.run(COMPANY_ID, item.name, item.unit, item.unitPrice);
        } else if (listId === 'suppliers') {
          insert.run(COMPANY_ID, item.name, item.phone, item.address, item.email);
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
      `SELECT e.id, e.name, e.role, e.phone, e.address, e.email,
              e.start_date AS startDate, e.monthly_salary AS monthlySalary, e.status,
              e.duty_start_time AS dutyStartTime, e.duty_end_time AS dutyEndTime,
              CASE
                WHEN e.status != 'active' OR e.duty_start_time IS NULL OR e.duty_end_time IS NULL THEN 0
                WHEN e.duty_start_time < e.duty_end_time
                  THEN strftime('%H:%M', 'now', 'localtime') >= e.duty_start_time
                    AND strftime('%H:%M', 'now', 'localtime') < e.duty_end_time
                WHEN e.duty_start_time > e.duty_end_time
                  THEN strftime('%H:%M', 'now', 'localtime') >= e.duty_start_time
                    OR strftime('%H:%M', 'now', 'localtime') < e.duty_end_time
                ELSE 0
              END AS isOnDuty
       FROM employees e WHERE e.company_id = ?
       ORDER BY e.name COLLATE NOCASE`,
      COMPANY_ID,
    ).map((employee) => ({ ...employee, isOnDuty: Boolean(employee.isOnDuty) }));
  }

  function addEmployee(employee) {
    const name = requireText(employee?.name, 'Employee name', { max: 150 });
    const role = requireText(employee?.role, 'Role', { max: 150 });
    const phone = requireText(employee?.phone ?? '', 'Phone number', { optional: true, max: 50 });
    const address = requireText(employee?.address ?? '', 'Address', { optional: true, max: 300 });
    const email = requireText(employee?.email ?? '', 'Email address', { optional: true, max: 254 });
    const startDate = requireDate(employee?.startDate, 'Start date');
    const monthlySalary = requireNumber(employee?.monthlySalary, 'Monthly salary');
    const status = employee.status ?? 'active';
    if (status !== 'active' && status !== 'inactive') throw new Error('Employee status is invalid.');
    const result = execute(
      `INSERT INTO employees (company_id, name, role, phone, address, email, start_date, monthly_salary, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      COMPANY_ID, name, role, phone, address, email, startDate, monthlySalary, status,
    );
    const newEmployee = oneRow(
      `SELECT id, name, role, phone, address, email, start_date AS startDate,
              monthly_salary AS monthlySalary, status FROM employees WHERE id = ?`,
      result.lastInsertRowid,
    );
    return { ...newEmployee, dutyStartTime: null, dutyEndTime: null, isOnDuty: false };
  }

  function updateEmployeeDutySchedule(employeeIdValue, startTimeValue, endTimeValue) {
    const employeeId = requireId(employeeIdValue, 'Employee');
    const employee = oneRow(
      'SELECT id FROM employees WHERE id = ? AND company_id = ?',
      employeeId,
      COMPANY_ID,
    );
    if (!employee) throw new Error('Employee was not found.');

    const hasStartTime = startTimeValue !== '' && startTimeValue != null;
    const hasEndTime = endTimeValue !== '' && endTimeValue != null;
    if (hasStartTime !== hasEndTime) throw new Error('Enter both duty start and end times, or leave both blank.');

    let startTime = null;
    let endTime = null;
    if (hasStartTime) {
      startTime = parseDutyScheduleTime(startTimeValue, 'Duty start time');
      endTime = parseDutyScheduleTime(endTimeValue, 'Duty end time');
      if (startTime === endTime) throw new Error('Duty start and end times must be different.');
    }

    execute(
      'UPDATE employees SET duty_start_time = ?, duty_end_time = ? WHERE id = ? AND company_id = ?',
      startTime,
      endTime,
      employeeId,
      COMPANY_ID,
    );
    return listEmployees().find((row) => row.id === employeeId);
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
    const result = execute(
      `INSERT INTO payments
       (company_id, payment_method_id, direction, party_name, payment_date, reference, notes, amount,
        sale_id, purchase_id, paddy_entry_id, expense_id, employee_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      COMPANY_ID, method.id, direction, party, safeDate, safeReference, safeNotes, safeAmount,
      relation.saleId ?? null, relation.purchaseId ?? null, relation.paddyEntryId ?? null,
      relation.expenseId ?? null, relation.employeeId ?? null,
    );
    return { id: result.lastInsertRowid };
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
      const unitPrice = requireNumber(item.unitPrice ?? catalogItem.unit_price, 'Unit cost');
      const lineTotal = Math.round(quantity * unitPrice * 100) / 100;
      return { type: item.type, catalogItem, quantity, unitPrice, lineTotal };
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
          item.catalogItem.name, item.catalogItem.unit, item.quantity, item.unitPrice, item.lineTotal,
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
    const supplierId = purchase.supplierId == null ? null : requireId(purchase.supplierId, 'Supplier');
    const supplierName = requireText(purchase.supplierName ?? '', 'Supplier name', { optional: true, max: 150 });
    const supplier = supplierId
      ? oneRow('SELECT id, name FROM suppliers WHERE id = ? AND company_id = ? AND is_active = 1', supplierId, COMPANY_ID)
      : null;
    if (supplierId && !supplier) throw new Error('The selected supplier is not available.');
    if (supplier && supplierName && supplier.name.toLocaleLowerCase() !== supplierName.toLocaleLowerCase()) {
      throw new Error('Supplier name does not match the selected supplier.');
    }
    if (!supplier && !supplierName) throw new Error('Supplier name is required.');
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
      const resolvedSupplier = supplier ?? (() => {
        let existingSupplier = oneRow(
          'SELECT id, name FROM suppliers WHERE company_id = ? AND name = ? COLLATE NOCASE',
          COMPANY_ID,
          supplierName,
        );
        if (!existingSupplier) {
          execute('INSERT INTO suppliers (company_id, name) VALUES (?, ?)', COMPANY_ID, supplierName);
          existingSupplier = oneRow(
            'SELECT id, name FROM suppliers WHERE company_id = ? AND name = ? COLLATE NOCASE',
            COMPANY_ID,
            supplierName,
          );
        }
        return existingSupplier;
      })();
      const result = execute(
        `INSERT INTO purchases (company_id, supplier_id, category, purchase_date, reference, notes, total)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        COMPANY_ID, resolvedSupplier.id, category, purchaseDate, reference, notes, total,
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
          direction: 'out', partyName: resolvedSupplier.name, amount: amountPaid, paymentMethodId: purchase.paymentMethodId,
          paymentDate: purchaseDate, reference, notes, relation: { purchaseId: result.lastInsertRowid },
        });
      }
      return result.lastInsertRowid;
    });
    return {
      id: create(),
      total,
      amountPaid,
      amountDue: Math.round((total - amountPaid) * 100) / 100,
    };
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
    const amountReceived = requireNumber(entry.amountReceived ?? '', 'Amount received', { allowEmpty: true }) ?? 0;
    if (amountReceived > 0 && !entry.paymentMethodId) throw new Error('Select a payment method for the amount received.');
    if (amountReceived > total) throw new Error('Amount received cannot be greater than the paddy entry total.');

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
      if (amountReceived > 0) {
        createPaymentRecord({
          direction: 'in', partyName: supplier.name, amount: amountReceived, paymentMethodId: entry.paymentMethodId,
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

  function getCashAccounts() {
    return allRows(
      `SELECT m.id, m.name, m.is_cash AS isDefaultAccount,
              COALESCE(SUM(CASE WHEN p.direction = 'in' THEN p.amount ELSE 0 END), 0) AS moneyIn,
              COALESCE(SUM(CASE WHEN p.direction = 'out' THEN p.amount ELSE 0 END), 0) AS moneyOut
       FROM payment_methods m
       LEFT JOIN payments p ON p.payment_method_id = m.id AND p.company_id = m.company_id
       WHERE m.company_id = ? AND m.is_active = 1
       GROUP BY m.id
       ORDER BY m.id`,
      COMPANY_ID,
    ).map((account) => ({
      ...account,
      cashBalance: account.moneyIn - account.moneyOut,
    }));
  }

  function getCashView(accountFilter) {
    const accounts = getCashAccounts();
    const isAllAccounts = accountFilter === 'all';
    let selectedAccountId = null;
    if (!isAllAccounts) {
      selectedAccountId = accountFilter == null
        ? accounts.find((account) => account.isDefaultAccount === 1)?.id ?? accounts[0]?.id ?? null
        : requireId(accountFilter, 'Cash account');
      if (selectedAccountId !== null && !accounts.some((account) => account.id === selectedAccountId)) {
        throw new Error('The selected cash account is not available.');
      }
    }

    const selectedAccount = accounts.find((account) => account.id === selectedAccountId);
    const totals = isAllAccounts
      ? accounts.reduce(
        (result, account) => ({
          moneyIn: result.moneyIn + account.moneyIn,
          moneyOut: result.moneyOut + account.moneyOut,
        }),
        { moneyIn: 0, moneyOut: 0 },
      )
      : selectedAccount
        ? { moneyIn: selectedAccount.moneyIn, moneyOut: selectedAccount.moneyOut }
        : { moneyIn: 0, moneyOut: 0 };
    const transactions = isAllAccounts
      ? allRows(
        `SELECT p.id, p.payment_date AS date, p.party_name AS details, p.reference,
                p.direction, p.amount, m.name AS payment_method
         FROM payments p JOIN payment_methods m ON m.id = p.payment_method_id
         WHERE p.company_id = ?
         ORDER BY p.payment_date DESC, p.id DESC`,
        COMPANY_ID,
      )
      : selectedAccountId === null
        ? []
        : allRows(
          `SELECT p.id, p.payment_date AS date, p.party_name AS details, p.reference,
                  p.direction, p.amount, m.name AS payment_method
           FROM payments p JOIN payment_methods m ON m.id = p.payment_method_id
           WHERE p.company_id = ? AND p.payment_method_id = ?
           ORDER BY p.payment_date DESC, p.id DESC`,
          COMPANY_ID,
          selectedAccountId,
        );
    return {
      accounts,
      selectedAccountId,
      selectedAccountName: isAllAccounts ? 'All accounts' : selectedAccount?.name ?? 'No payment accounts',
      isAllAccounts,
      ...totals,
      cashBalance: totals.moneyIn - totals.moneyOut,
      transactions,
    };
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

  function getEmployeeLedger(employeeIdValue) {
    const employeeId = requireId(employeeIdValue, 'Employee');
    const employee = oneRow(
      `SELECT id, name, role, phone, address, email, start_date AS startDate,
              monthly_salary AS monthlySalary, status
       FROM employees WHERE id = ? AND company_id = ?`,
      employeeId,
      COMPANY_ID,
    );
    if (!employee) throw new Error('Employee was not found.');

    const currentDate = new Date();
    const today = [
      currentDate.getFullYear(),
      String(currentDate.getMonth() + 1).padStart(2, '0'),
      String(currentDate.getDate()).padStart(2, '0'),
    ].join('-');
    const startDate = requireDate(employee.startDate, 'Employee start date');
    const start = new Date(`${startDate}T00:00:00Z`);
    const startDay = start.getUTCDate();
    const salaryEntries = [];
    let year = start.getUTCFullYear();
    let month = start.getUTCMonth();
    while (`${year}-${String(month + 1).padStart(2, '0')}` <= today.slice(0, 7)) {
      const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const salaryDay = Math.min(startDay, daysInMonth);
      const salaryDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(salaryDay).padStart(2, '0')}`;
      if (salaryDate <= today && employee.monthlySalary > 0) {
        salaryEntries.push({
          date: salaryDate,
          type: 'Monthly salary',
          details: `${new Date(Date.UTC(year, month, 1)).toLocaleString('en', { month: 'long', timeZone: 'UTC' })} ${year} salary`,
          reference: '',
          salaryAmount: employee.monthlySalary,
          paymentAmount: 0,
          sort_id: 0,
          source_order: 1,
        });
      }
      month += 1;
      if (month === 12) {
        month = 0;
        year += 1;
      }
    }

    const paymentEntries = allRows(
      `SELECT payment_date AS date, 'Salary payment' AS type, party_name AS details,
              reference, 0 AS salaryAmount, amount AS paymentAmount, id AS sort_id, 2 AS source_order
       FROM payments WHERE company_id = ? AND employee_id = ? AND direction = 'out'`,
      COMPANY_ID,
      employeeId,
    );
    const rows = [...salaryEntries, ...paymentEntries]
      .sort((first, second) => first.date.localeCompare(second.date)
        || first.source_order - second.source_order
        || first.sort_id - second.sort_id);

    let balance = 0;
    const entries = rows.map((row) => {
      balance += row.salaryAmount - row.paymentAmount;
      const { sort_id: _sortId, source_order: _sourceOrder, ...entry } = row;
      return { ...entry, balance };
    });

    return { employee, entries, salaryAccrued: salaryEntries.reduce((sum, entry) => sum + entry.salaryAmount, 0), balance };
  }

  function createEmployeeSalaryPayment(payload) {
    const employeeId = requireId(payload?.employeeId, 'Employee');
    const employee = oneRow(
      'SELECT id, name FROM employees WHERE id = ? AND company_id = ?',
      employeeId,
      COMPANY_ID,
    );
    if (!employee) throw new Error('Employee was not found.');
    return createPaymentRecord({
      direction: 'out',
      partyName: employee.name,
      amount: payload.amount,
      paymentMethodId: payload.paymentMethodId,
      paymentDate: payload.paymentDate,
      reference: payload.reference,
      notes: payload.notes,
      relation: { employeeId },
    });
  }

  function getTransactionRegister(
    registerType,
    supplierIdValue,
    startDateValue,
    endDateValue,
    productIdValue,
    serviceIdValue,
    categoryValue,
  ) {
    const type = requireText(registerType, 'Transaction type', { max: 20 });
    const supportsSupplierFilter = type === 'purchases' || type === 'paddy';
    const supplierId = supplierIdValue == null ? null : requireId(supplierIdValue, 'Supplier');
    const productId = productIdValue == null ? null : requireId(productIdValue, 'Product');
    const serviceId = serviceIdValue == null ? null : requireId(serviceIdValue, 'Service');
    const category = categoryValue == null || categoryValue === ''
      ? null
      : requireText(categoryValue, 'Purchase category', { max: 100 });
    const startDate = startDateValue == null || startDateValue === ''
      ? null
      : requireDate(startDateValue, 'Start date');
    const endDate = endDateValue == null || endDateValue === ''
      ? null
      : requireDate(endDateValue, 'End date');
    if (startDate && endDate && startDate > endDate) {
      throw new Error('Start date must be on or before end date.');
    }
    if (supplierId !== null && !supportsSupplierFilter) {
      throw new Error('Supplier filtering is only available for purchases and paddy entries.');
    }
    if ((productId !== null || serviceId !== null) && type !== 'sales') {
      throw new Error('Product and service filtering is only available for sales.');
    }
    if (category !== null && type !== 'purchases' && type !== 'expenses') {
      throw new Error('Category filtering is only available for purchases and expenses.');
    }
    if (supplierId !== null && !oneRow(
      'SELECT id FROM suppliers WHERE id = ? AND company_id = ? AND is_active = 1',
      supplierId,
      COMPANY_ID,
    )) {
      throw new Error('The selected supplier is not available.');
    }
    if (productId !== null && !oneRow(
      'SELECT id FROM products WHERE id = ? AND company_id = ? AND is_active = 1',
      productId,
      COMPANY_ID,
    )) {
      throw new Error('The selected product is not available.');
    }
    if (serviceId !== null && !oneRow(
      'SELECT id FROM services WHERE id = ? AND company_id = ? AND is_active = 1',
      serviceId,
      COMPANY_ID,
    )) {
      throw new Error('The selected service is not available.');
    }
    const queries = {
      sales: `
        SELECT s.id, s.sale_date AS date,
               COALESCE(NULLIF(s.customer_name, ''), 'Walk-in customer') AS party,
               COALESCE((SELECT group_concat(item_name, ', ') FROM sale_items WHERE sale_id = s.id), 'Sale') AS details,
               s.reference, s.total,
               COALESCE((SELECT SUM(amount) FROM payments WHERE sale_id = s.id AND direction = 'in'), 0) AS paid
        FROM sales s WHERE s.company_id = ?`,
      purchases: `
        SELECT p.id, p.purchase_date AS date, s.name AS party, p.category AS details,
               p.reference, p.total,
               COALESCE((SELECT SUM(amount) FROM payments WHERE purchase_id = p.id AND direction = 'out'), 0) AS paid
        FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
        WHERE p.company_id = ?`,
      paddy: `
        SELECT p.id, p.purchase_date AS date, s.name AS party,
               p.variety || ' · ' || p.quantity || ' ' || p.unit AS details,
               p.reference, p.total,
               COALESCE((SELECT SUM(amount) FROM payments WHERE paddy_entry_id = p.id AND direction = 'in'), 0) AS paid
        FROM paddy_entries p JOIN suppliers s ON s.id = p.supplier_id
        WHERE p.company_id = ?`,
      expenses: `
        SELECT e.id, e.expense_date AS date, c.name AS party, r.name AS details,
               e.reference, e.amount AS total,
               COALESCE((SELECT SUM(amount) FROM payments WHERE expense_id = e.id AND direction = 'out'), 0) AS paid
        FROM expenses e
        JOIN expense_reasons r ON r.id = e.reason_id
        JOIN expense_categories c ON c.id = r.category_id
        WHERE e.company_id = ?`,
    };
    const query = queries[type];
    if (!query) throw new Error('Choose a valid transaction register.');
    const dateColumns = {
      sales: 's.sale_date',
      purchases: 'p.purchase_date',
      paddy: 'p.purchase_date',
      expenses: 'e.expense_date',
    };
    const orderColumns = {
      sales: 's.sale_date DESC, s.id DESC',
      purchases: 'p.purchase_date DESC, p.id DESC',
      paddy: 'p.purchase_date DESC, p.id DESC',
      expenses: 'e.expense_date DESC, e.id DESC',
    };
    const conditions = [];
    const parameters = [COMPANY_ID];
    if (supplierId !== null) {
      conditions.push('p.supplier_id = ?');
      parameters.push(supplierId);
    }
    if (productId !== null) {
      conditions.push('EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id = s.id AND si.product_id = ?)');
      parameters.push(productId);
    }
    if (serviceId !== null) {
      conditions.push('EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id = s.id AND si.service_id = ?)');
      parameters.push(serviceId);
    }
    if (category !== null) {
      conditions.push(type === 'purchases' ? 'p.category = ? COLLATE NOCASE' : 'c.name = ? COLLATE NOCASE');
      parameters.push(category);
    }
    if (startDate) {
      conditions.push(`${dateColumns[type]} >= ?`);
      parameters.push(startDate);
    }
    if (endDate) {
      conditions.push(`${dateColumns[type]} <= ?`);
      parameters.push(endDate);
    }
    const filteredQuery = `${query}${conditions.length ? ` AND ${conditions.join(' AND ')}` : ''}
      ORDER BY ${orderColumns[type]}`;
    return allRows(filteredQuery, ...parameters).map((row) => ({
      ...row,
      balance: Math.round((row.total - row.paid) * 100) / 100,
    }));
  }

  function getSalesOverview(monthValue) {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const month = monthValue == null
      ? currentMonth
      : requireText(monthValue, 'Sales month', { max: 7 });
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Sales month must use the YYYY-MM format.');
    requireDate(`${month}-01`, 'Sales month');

    const [year, monthNumber] = month.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const nextMonth = monthNumber === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(monthNumber + 1).padStart(2, '0')}-01`;
    const dailyRows = allRows(
      `SELECT CAST(substr(sale_date, 9, 2) AS INTEGER) AS day, SUM(total) AS amount
       FROM sales
       WHERE company_id = ? AND sale_date >= ? AND sale_date < ?
       GROUP BY day
       ORDER BY day`,
      COMPANY_ID,
      `${month}-01`,
      nextMonth,
    );
    const amountByDay = new Map(dailyRows.map((row) => [row.day, row.amount]));
    const dailySales = Array.from({ length: daysInMonth }, (_, index) => ({
      day: index + 1,
      amount: amountByDay.get(index + 1) ?? 0,
    }));

    return {
      month,
      daysInMonth,
      dailySales,
      total: dailySales.reduce((sum, item) => sum + item.amount, 0),
    };
  }

  function getSupplierLedger(supplierIdValue) {
    const supplierId = requireId(supplierIdValue, 'Supplier');
    const supplier = oneRow(
      'SELECT id, name, phone, address, email FROM suppliers WHERE id = ? AND company_id = ?',
      supplierId,
      COMPANY_ID,
    );
    if (!supplier) throw new Error('Supplier was not found.');

    const rows = allRows(
      `SELECT date, type, details, reference, payableIncrease, payablePayment,
              receivableIncrease, receivablePayment, sort_id, source_order
       FROM (
         SELECT p.purchase_date AS date, 'Purchase' AS type, p.category AS details, p.reference,
                p.total AS payableIncrease, 0 AS payablePayment, 0 AS receivableIncrease,
                0 AS receivablePayment, p.id AS sort_id, 1 AS source_order
         FROM purchases p
         WHERE p.company_id = ? AND p.supplier_id = ?
         UNION ALL
         SELECT p.purchase_date, 'Paddy crushing', p.variety, p.reference,
                0, 0, p.total, 0, p.id, 2
         FROM paddy_entries p
         WHERE p.company_id = ? AND p.supplier_id = ?
         UNION ALL
         SELECT p.payment_date, 'Payment to supplier', p.party_name, p.reference,
                0, p.amount, 0, 0, p.id, 3
         FROM payments p
         WHERE p.company_id = ? AND p.direction = 'out' AND p.sale_id IS NULL AND p.expense_id IS NULL
           AND (
             p.purchase_id IN (SELECT id FROM purchases WHERE company_id = ? AND supplier_id = ?)
             OR (p.purchase_id IS NULL AND p.paddy_entry_id IS NULL AND p.party_name = ? COLLATE NOCASE)
           )
         UNION ALL
         SELECT s.sale_date, 'Sale to supplier', s.customer_name, s.reference,
                0, 0, s.total, 0, s.id, 4
         FROM sales s
         WHERE s.company_id = ? AND s.customer_name = ? COLLATE NOCASE
         UNION ALL
         SELECT p.payment_date, 'Payment received', p.party_name, p.reference,
                0, 0, 0, p.amount, p.id, 5
         FROM payments p
         WHERE p.company_id = ? AND p.direction = 'in' AND p.expense_id IS NULL
           AND (
             p.sale_id IN (SELECT id FROM sales WHERE company_id = ? AND customer_name = ? COLLATE NOCASE)
             OR p.paddy_entry_id IN (SELECT id FROM paddy_entries WHERE company_id = ? AND supplier_id = ?)
             OR (p.sale_id IS NULL AND p.purchase_id IS NULL AND p.paddy_entry_id IS NULL
                 AND p.party_name = ? COLLATE NOCASE)
           )
       )
       ORDER BY date, source_order, sort_id`,
      COMPANY_ID,
      supplierId,
      COMPANY_ID,
      supplierId,
      COMPANY_ID,
      COMPANY_ID,
      supplierId,
      supplier.name,
      COMPANY_ID,
      supplier.name,
      COMPANY_ID,
      COMPANY_ID,
      supplier.name,
      COMPANY_ID,
      supplierId,
      supplier.name,
    );

    let payableBalance = 0;
    let receivableBalance = 0;
    const entries = rows.map((row) => {
      payableBalance += row.payableIncrease - row.payablePayment;
      receivableBalance += row.receivableIncrease - row.receivablePayment;
      const { sort_id: _sortId, source_order: _sourceOrder, ...entry } = row;
      return { ...entry, payableBalance, receivableBalance };
    });

    return { supplier, entries, payableBalance, receivableBalance };
  }

  function getCustomerLedger(customerIdValue) {
    const customerId = requireId(customerIdValue, 'Customer');
    const customer = oneRow(
      'SELECT id, name, phone FROM customers WHERE id = ? AND company_id = ?',
      customerId,
      COMPANY_ID,
    );
    if (!customer) throw new Error('Customer was not found.');

    const rows = allRows(
      `SELECT date, type, details, reference, saleAmount, paymentAmount, sort_id, source_order
       FROM (
         SELECT s.sale_date AS date, 'Sale' AS type,
                COALESCE((SELECT group_concat(item_name, ', ') FROM sale_items WHERE sale_id = s.id), 'Sale') AS details,
                s.reference, s.total AS saleAmount, 0 AS paymentAmount, s.id AS sort_id, 1 AS source_order
         FROM sales s
         WHERE s.company_id = ? AND (
           s.customer_id = ?
           OR (s.customer_id IS NULL AND s.customer_name = ? COLLATE NOCASE)
         )
         UNION ALL
         SELECT p.payment_date, 'Payment received', p.party_name, p.reference,
                0, p.amount, p.id, 2
         FROM payments p
         WHERE p.company_id = ? AND p.direction = 'in' AND p.expense_id IS NULL
           AND (
             p.sale_id IN (
               SELECT id FROM sales WHERE company_id = ? AND (
                 customer_id = ? OR (customer_id IS NULL AND customer_name = ? COLLATE NOCASE)
               )
             )
             OR (p.sale_id IS NULL AND p.purchase_id IS NULL AND p.paddy_entry_id IS NULL
                 AND p.party_name = ? COLLATE NOCASE)
           )
       )
       ORDER BY date, source_order, sort_id`,
      COMPANY_ID,
      customerId,
      customer.name,
      COMPANY_ID,
      COMPANY_ID,
      customerId,
      customer.name,
      customer.name,
    );

    let receivableBalance = 0;
    const entries = rows.map((row) => {
      receivableBalance += row.saleAmount - row.paymentAmount;
      const { sort_id: _sortId, source_order: _sourceOrder, ...entry } = row;
      return { ...entry, receivableBalance };
    });

    return { customer, entries, receivableBalance };
  }

  function getDashboardSummary(accountFilter) {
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
    const cash = getCashView(accountFilter);
    const month = today.slice(0, 7);
    const seasonCash = cash.isAllAccounts
      ? oneRow(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE -amount END), 0) AS total
         FROM payments WHERE company_id = ? AND substr(payment_date, 1, 7) = ?`,
        COMPANY_ID, month,
      ).total
      : cash.selectedAccountId === null
        ? 0
        : oneRow(
          `SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE -amount END), 0) AS total
           FROM payments WHERE company_id = ? AND payment_method_id = ? AND substr(payment_date, 1, 7) = ?`,
          COMPANY_ID, cash.selectedAccountId, month,
        ).total;
    return {
      totalSales: sales.allTime,
      todaySales: sales.today,
      netCash: cash.cashBalance,
      seasonCash,
      selectedAccountId: cash.selectedAccountId,
      selectedAccountName: cash.selectedAccountName,
      isAllAccounts: cash.isAllAccounts,
    };
  }

  function close() {
    db.close();
  }

  return {
    close,
    getBusinessLists,
    getContacts,
    saveContact,
    saveBusinessList,
    getCompanyProfile,
    updateCompanyProfile,
    listEmployees,
    addEmployee,
    updateEmployeeDutySchedule,
    createSale,
    createPurchase,
    createPaddyEntry,
    createExpense,
    createStandalonePayment,
    getCashView,
    getDayBook,
    getTransactionRegister,
    getSalesOverview,
    getSupplierLedger,
    getCustomerLedger,
    getEmployeeLedger,
    createEmployeeSalaryPayment,
    getDashboardSummary,
  };
}

module.exports = { createDatabase };
