const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const Database = require('better-sqlite3');
const { createDatabase } = require('./database');

test('creates seeded SQLite records and keeps Day Book cash totals from double-counting sales', () => {
  const database = createDatabase(':memory:');
  try {
    const lists = database.getBusinessLists();
    assert.ok(lists.suppliers.length > 0);
    assert.ok(lists.products.length > 0);

    database.createSale({
      customerName: 'Test customer',
      saleDate: '2026-01-15',
      amountReceived: 100,
      paymentMethodId: lists.paymentMethods[0].id,
      items: [{ type: 'product', itemId: lists.products[0].id, unitPrice: 2000, quantity: 1 }],
    });
    const dayBook = database.getDayBook('2026-01-15');
    const sale = dayBook.transactions.find((transaction) => transaction.type === 'Sale');
    assert.equal(sale.amount, 2000);
    assert.equal(sale.moneyIn, 0);
    assert.equal(dayBook.moneyIn, 100);
    assert.equal(database.getCashView().cashBalance, 100);
  } finally {
    database.close();
  }
});

test('aggregates chart sales by day for the selected calendar month', () => {
  const database = createDatabase(':memory:');
  try {
    const lists = database.getBusinessLists();
    const productId = lists.products[0].id;
    for (const sale of [
      { saleDate: '2026-02-02', unitPrice: 50 },
      { saleDate: '2026-02-20', unitPrice: 100 },
      { saleDate: '2026-01-20', unitPrice: 500 },
    ]) {
      database.createSale({
        customerName: 'Chart customer',
        saleDate: sale.saleDate,
        amountReceived: '',
        items: [{ type: 'product', itemId: productId, unitPrice: sale.unitPrice, quantity: 1 }],
      });
    }

    const february = database.getSalesOverview('2026-02');
    assert.equal(february.daysInMonth, 28);
    assert.equal(february.dailySales.length, 28);
    assert.equal(february.dailySales[0].amount, 0);
    assert.equal(february.dailySales[1].amount, 50);
    assert.equal(february.dailySales[19].amount, 100);
    assert.equal(february.total, 150);
    assert.throws(() => database.getSalesOverview('2026-13'), /valid date/i);
  } finally {
    database.close();
  }
});

test('returns transaction registers with payment and remaining-balance totals', () => {
  const database = createDatabase(':memory:');
  try {
    const lists = database.getBusinessLists();
    const supplier = lists.suppliers[0];
    const paymentMethodId = lists.paymentMethods[0].id;
    database.createSale({
      customerName: 'Register customer',
      saleDate: '2026-03-01',
      amountReceived: 40,
      paymentMethodId,
      items: [{ type: 'product', itemId: lists.products[0].id, unitPrice: 100, quantity: 1 }],
    });
    database.createSale({
      customerName: 'Date-filtered customer',
      saleDate: '2026-03-10',
      amountReceived: '',
      items: [{ type: 'product', itemId: lists.products[0].id, unitPrice: 200, quantity: 1 }],
    });
    database.createSale({
      customerName: 'Register service customer',
      saleDate: '2026-03-01',
      amountReceived: '',
      items: [{ type: 'service', itemId: lists.services[0].id, unitPrice: 150, quantity: 1 }],
    });
    database.createPurchase({
      supplierId: supplier.id,
      supplierName: supplier.name,
      category: lists.expenseCategories[0].name,
      purchaseDate: '2026-03-02',
      amountPaid: 25,
      paymentMethodId,
      items: [{ productName: 'Register purchase item', unitCost: 100, quantity: 1, attachments: [] }],
    });
    const otherSupplier = lists.suppliers[1];
    database.createPurchase({
      supplierId: otherSupplier.id,
      supplierName: otherSupplier.name,
      category: lists.expenseCategories[1].name,
      purchaseDate: '2026-03-02',
      amountPaid: 0,
      items: [{ productName: 'Other supplier purchase', unitCost: 200, quantity: 1, attachments: [] }],
    });
    database.createPaddyEntry({
      supplierId: supplier.id,
      purchaseDate: '2026-03-03',
      variety: 'Register paddy',
      quantity: 10,
      unit: 'kg',
      rate: 10,
      amountReceived: 20,
      paymentMethodId,
      packages: [{ category: 'Bag', quantity: 1 }],
    });
    const expenseReasonId = lists.expenseCategories[0].reasons[0].id;
    database.createExpense({
      reasonId: expenseReasonId,
      expenseDate: '2026-03-04',
      amount: 30,
      paymentMethodId,
    });
    database.createExpense({
      reasonId: lists.expenseCategories[1].reasons[0].id,
      expenseDate: '2026-03-05',
      amount: 45,
      paymentMethodId,
    });

    const sales = database.getTransactionRegister('sales');
    assert.equal(sales.length, 3);
    const rangedSales = database.getTransactionRegister('sales', undefined, '2026-03-02', '2026-03-31');
    assert.equal(rangedSales.length, 1);
    assert.equal(rangedSales[0].party, 'Date-filtered customer');
    assert.equal(database.getTransactionRegister('sales', undefined, undefined, undefined, lists.products[0].id).length, 2);
    assert.equal(database.getTransactionRegister('sales', undefined, undefined, undefined, undefined, lists.services[0].id).length, 1);
    assert.equal(database.getTransactionRegister('sales', undefined, undefined, undefined, lists.products[0].id, lists.services[0].id).length, 0);
    assert.throws(
      () => database.getTransactionRegister('sales', undefined, '2026-03-31', '2026-03-01'),
      /start date must be on or before end date/i,
    );
    const purchases = database.getTransactionRegister('purchases');
    assert.equal(purchases.length, 2);
    const categoryPurchases = database.getTransactionRegister(
      'purchases',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      lists.expenseCategories[0].name,
    );
    assert.equal(categoryPurchases.length, 1);
    assert.equal(categoryPurchases[0].party, supplier.name);
    const supplierPurchases = database.getTransactionRegister('purchases', supplier.id);
    assert.equal(supplierPurchases.length, 1);
    assert.equal(supplierPurchases[0].party, supplier.name);
    assert.equal(supplierPurchases[0].paid, 25);
    assert.equal(supplierPurchases[0].balance, 75);
    const paddy = database.getTransactionRegister('paddy');
    assert.match(paddy[0].details, /Register paddy/);
    assert.equal(paddy[0].paid, 20);
    assert.equal(paddy[0].balance, 80);
    const expenses = database.getTransactionRegister('expenses');
    assert.equal(expenses.length, 2);
    const categoryExpenses = database.getTransactionRegister(
      'expenses',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      lists.expenseCategories[0].name,
    );
    assert.equal(categoryExpenses.length, 1);
    assert.equal(categoryExpenses[0].party, lists.expenseCategories[0].name);
    assert.equal(categoryExpenses[0].details, lists.expenseCategories[0].reasons[0].name);
    assert.equal(categoryExpenses[0].total, 30);
    assert.equal(categoryExpenses[0].balance, 0);
    assert.throws(() => database.getTransactionRegister('unknown'), /valid transaction register/i);
    assert.throws(() => database.getTransactionRegister('sales', supplier.id), /only available for purchases and paddy/i);
  } finally {
    database.close();
  }
});

test('adds a usable default reason when a new expense category is created', () => {
  const database = createDatabase(':memory:');
  try {
    const lists = database.getBusinessLists();
    database.saveBusinessList({
      listId: 'expenseCategories',
      items: [...lists.expenseCategories.map(({ id, name }) => ({ id, name })), { name: 'New category' }],
    });
    const created = database.getBusinessLists().expenseCategories.find((category) => category.name === 'New category');
    assert.equal(created.reasons[0].name, 'General');
  } finally {
    database.close();
  }
});

test('accrues employee monthly salary from start date and records salary payments in cash and ledger', () => {
  const database = createDatabase(':memory:');
  try {
    const methods = database.getBusinessLists().paymentMethods;
    const cash = methods.find((method) => method.name === 'Cash');
    const today = new Date();
    const startDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0'),
    ].join('-');
    const employee = database.addEmployee({
      name: 'Monthly salary employee',
      role: 'Operator',
      phone: '0123456789',
      address: 'Mill Road',
      email: 'employee@example.test',
      startDate,
      monthlySalary: 1200,
      status: 'active',
    });

    assert.equal(employee.address, 'Mill Road');
    assert.equal(employee.email, 'employee@example.test');
    assert.equal(employee.monthlySalary, 1200);
    assert.throws(() => database.getEmployeeLedger(999999), /Employee was not found/);
    assert.throws(
      () => database.createEmployeeSalaryPayment({ employeeId: 999999 }),
      /Employee was not found/,
    );
    const initialLedger = database.getEmployeeLedger(employee.id);
    assert.equal(initialLedger.salaryAccrued, 1200);
    assert.equal(initialLedger.balance, 1200);

    database.createEmployeeSalaryPayment({
      employeeId: employee.id,
      amount: 500,
      paymentMethodId: cash.id,
      paymentDate: startDate,
      reference: 'SAL-001',
      notes: '',
    });
    const ledger = database.getEmployeeLedger(employee.id);
    assert.equal(ledger.entries.length, 2);
    assert.equal(ledger.entries[1].type, 'Salary payment');
    assert.equal(ledger.balance, 700);
    assert.equal(database.getCashView(cash.id).moneyOut, 500);
  } finally {
    database.close();
  }
});

test('clamps monthly salary accrual to the last day of shorter months', () => {
  const database = createDatabase(':memory:');
  try {
    const year = new Date().getFullYear() - 1;
    const employee = database.addEmployee({
      name: 'Month-end employee',
      role: 'Operator',
      startDate: `${year}-01-31`,
      monthlySalary: 900,
      status: 'active',
    });

    const ledger = database.getEmployeeLedger(employee.id);
    const februaryDay = new Date(Date.UTC(year, 2, 0)).getUTCDate();
    assert.ok(ledger.entries.some((entry) => entry.date === `${year}-02-${februaryDay}`));
    assert.ok(ledger.entries.some((entry) => entry.date === `${year}-03-31`));
  } finally {
    database.close();
  }
});

test('saves daily employee duty schedules and calculates status from the current local time', () => {
  const database = createDatabase(':memory:');
  try {
    const today = new Date();
    const startDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0'),
    ].join('-');
    const formatDutyTime = (date) => {
      const hour = date.getHours();
      return `${String(hour % 12 || 12).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
    };
    const scheduleStart = new Date(today);
    scheduleStart.setMinutes(scheduleStart.getMinutes() - 5);
    const scheduleEnd = new Date(today);
    scheduleEnd.setMinutes(scheduleEnd.getMinutes() + 5);
    const employee = database.addEmployee({
      name: 'Scheduled duty employee',
      role: 'Operator',
      startDate,
      monthlySalary: 0,
      status: 'active',
    });

    assert.equal(database.listEmployees()[0].isOnDuty, false);
    const onDuty = database.updateEmployeeDutySchedule(
      employee.id,
      formatDutyTime(scheduleStart),
      formatDutyTime(scheduleEnd),
    );
    assert.equal(onDuty.isOnDuty, true);
    assert.equal(onDuty.dutyStartTime, `${String(scheduleStart.getHours()).padStart(2, '0')}:${String(scheduleStart.getMinutes()).padStart(2, '0')}`);
    assert.equal(onDuty.dutyEndTime, `${String(scheduleEnd.getHours()).padStart(2, '0')}:${String(scheduleEnd.getMinutes()).padStart(2, '0')}`);

    assert.throws(
      () => database.updateEmployeeDutySchedule(employee.id, '09:00 AM', ''),
      /Enter both duty start and end times/,
    );
    assert.throws(
      () => database.updateEmployeeDutySchedule(employee.id, '99:99 PM', '05:00 PM'),
      /Duty start time must use hh:mm AM\/PM format/,
    );
    assert.throws(
      () => database.updateEmployeeDutySchedule(employee.id, '09:00 AM', '09:00 AM'),
      /must be different/,
    );

    const cleared = database.updateEmployeeDutySchedule(employee.id, '', '');
    assert.equal(cleared.isOnDuty, false);
    assert.equal(cleared.dutyStartTime, null);
    assert.equal(cleared.dutyEndTime, null);
    assert.throws(
      () => database.updateEmployeeDutySchedule(999999, '', ''),
      /Employee was not found/,
    );
  } finally {
    database.close();
  }
});

test('adds supplier and customer contacts and shows customer sales and receipts in a ledger', () => {
  const database = createDatabase(':memory:');
  try {
    const lists = database.getBusinessLists();
    const supplier = database.saveContact({
      type: 'supplier',
      name: 'Added supplier',
      phone: '0123456789',
      address: '12 Rice Mill Road',
      email: 'supplier@example.test',
    });
    const customer = database.saveContact({ type: 'customer', name: 'Added customer', phone: '0198765432' });
    assert.ok(database.getContacts().suppliers.some((contact) => contact.id === supplier.id));
    assert.ok(database.getContacts().customers.some((contact) => contact.id === customer.id));
    assert.throws(
      () => database.saveContact({ type: 'customer', name: customer.name }),
      /customer with this name already exists/i,
    );
    assert.equal(database.getContacts().suppliers.find((contact) => contact.id === supplier.id).address, '12 Rice Mill Road');
    assert.equal(database.getContacts().suppliers.find((contact) => contact.id === supplier.id).email, 'supplier@example.test');
    database.saveContact({
      id: supplier.id,
      type: 'supplier',
      name: 'Updated supplier',
      phone: supplier.phone,
      address: 'Updated address',
      email: supplier.email,
    });
    assert.equal(database.getContacts().suppliers.find((contact) => contact.id === supplier.id).address, 'Updated address');

    database.createSale({
      customerName: customer.name,
      saleDate: '2026-04-02',
      amountReceived: 30,
      paymentMethodId: lists.paymentMethods[0].id,
      items: [{ type: 'product', itemId: lists.products[0].id, unitPrice: 100, quantity: 1 }],
    });
    database.createStandalonePayment({
      direction: 'received',
      partyName: customer.name,
      amount: 20,
      paymentMethodId: lists.paymentMethods[0].id,
      paymentDate: '2026-04-03',
    });

    const ledger = database.getCustomerLedger(customer.id);
    assert.equal(ledger.customer.phone, '0198765432');
    assert.equal(ledger.entries.length, 3);
    assert.equal(ledger.receivableBalance, 50);
    assert.throws(() => database.getCustomerLedger(99999), /customer was not found/i);
  } finally {
    database.close();
  }
});

test('saves free-text suppliers and returns the outstanding purchase due', () => {
  const database = createDatabase(':memory:');
  try {
    const lists = database.getBusinessLists();
    const purchase = database.createPurchase({
      supplierName: 'New supplier',
      category: lists.expenseCategories[0].name,
      purchaseDate: '2026-01-16',
      amountPaid: 50,
      paymentMethodId: lists.paymentMethods[0].id,
      items: [{
        productName: 'Test purchase item',
        unitCost: 100,
        quantity: 2,
        description: '',
        attachments: [],
      }],
    });

    assert.equal(purchase.total, 200);
    assert.equal(purchase.amountPaid, 50);
    assert.equal(purchase.amountDue, 150);
    assert.ok(database.getBusinessLists().suppliers.some((supplier) => supplier.name === 'New supplier'));
  } finally {
    database.close();
  }
});

test('archives removed suppliers while preserving their purchase ledger history', () => {
  const database = createDatabase(':memory:');
  try {
    const lists = database.getBusinessLists();
    const supplier = lists.suppliers[0];
    database.createPurchase({
      supplierId: supplier.id,
      supplierName: supplier.name,
      category: lists.expenseCategories[0].name,
      purchaseDate: '2026-01-16',
      amountPaid: 0,
      items: [{
        productName: 'Archived supplier item',
        unitCost: 25,
        quantity: 2,
        description: '',
        attachments: [],
      }],
    });

    database.saveBusinessList({
      listId: 'suppliers',
      items: lists.suppliers.slice(1).map(({ id, name, phone }) => ({ id, name, phone })),
    });

    assert.ok(!database.getBusinessLists().suppliers.some((item) => item.id === supplier.id));
    const ledger = database.getSupplierLedger(supplier.id);
    assert.equal(ledger.entries[0].type, 'Purchase');
    assert.equal(ledger.payableBalance, 50);
  } finally {
    database.close();
  }
});

test('prevents deleting payment methods that have transaction history', () => {
  const database = createDatabase(':memory:');
  try {
    const methods = database.getBusinessLists().paymentMethods;
    const cash = methods.find((method) => method.name === 'Cash');
    const bank = methods.find((method) => method.name === 'Bank transfer');
    database.createStandalonePayment({
      direction: 'received',
      partyName: 'Test customer',
      amount: 25,
      paymentMethodId: cash.id,
      paymentDate: '2026-01-16',
    });

    assert.throws(
      () => database.saveBusinessList({
        listId: 'paymentMethods',
        items: methods.filter((method) => method.id !== cash.id).map((method) => ({
          id: method.id,
          name: method.name,
          isCash: method.id === bank.id,
        })),
      }),
      /recorded transactions and cannot be deleted/i,
    );
    assert.ok(database.getBusinessLists().paymentMethods.some((method) => method.id === cash.id));
    assert.equal(database.getCashView(cash.id).cashBalance, 25);
  } finally {
    database.close();
  }
});

test('tracks supplier payables and receivables separately across imports, purchases, sales, and payments', () => {
  const database = createDatabase(':memory:');
  try {
    const lists = database.getBusinessLists();
    const supplier = lists.suppliers[0];
    const paymentMethodId = lists.paymentMethods[0].id;
    database.saveBusinessList({
      listId: 'suppliers',
      items: lists.suppliers.map((item) => ({
        id: item.id,
        name: item.name,
        phone: item.id === supplier.id ? '0123456789' : item.phone,
      })),
    });

    database.createPurchase({
      supplierId: supplier.id,
      supplierName: supplier.name,
      category: lists.expenseCategories[0].name,
      purchaseDate: '2026-01-10',
      amountPaid: 25,
      paymentMethodId,
      items: [{
        productName: 'Ledger purchase item',
        unitCost: 100,
        quantity: 2,
        description: '',
        attachments: [],
      }],
    });
    database.createPaddyEntry({
      supplierId: supplier.id,
      purchaseDate: '2026-01-10',
      variety: 'Ledger paddy',
      quantity: 10,
      unit: 'kg',
      rate: 20,
      amountReceived: 50,
      paymentMethodId,
      packages: [{ category: 'Bag', quantity: 1 }],
    });
    database.createSale({
      customerName: supplier.name,
      saleDate: '2026-01-10',
      amountReceived: 30,
      paymentMethodId,
      items: [{ type: 'product', itemId: lists.products[0].id, unitPrice: 300, quantity: 1 }],
    });
    database.createStandalonePayment({
      direction: 'paid',
      partyName: supplier.name,
      amount: 10,
      paymentMethodId,
      paymentDate: '2026-01-10',
    });
    database.createStandalonePayment({
      direction: 'received',
      partyName: supplier.name,
      amount: 20,
      paymentMethodId,
      paymentDate: '2026-01-10',
    });

    const ledger = database.getSupplierLedger(supplier.id);
    assert.equal(ledger.supplier.phone, '0123456789');
    assert.equal(ledger.payableBalance, 165);
    assert.equal(ledger.receivableBalance, 400);
    assert.equal(ledger.entries.filter((entry) => entry.type === 'Purchase').length, 1);
    assert.equal(ledger.entries.filter((entry) => entry.type === 'Paddy crushing').length, 1);
    assert.equal(ledger.entries.filter((entry) => entry.type === 'Sale to supplier').length, 1);
    const lastEntry = ledger.entries[ledger.entries.length - 1];
    assert.equal(lastEntry.payableBalance, 165);
    assert.equal(lastEntry.receivableBalance, 400);
    const cash = database.getCashView(paymentMethodId);
    assert.equal(cash.moneyIn, 100);
    assert.equal(cash.moneyOut, 35);
  } finally {
    database.close();
  }
});

test('tracks each payment method as an independent account and filters balances', () => {
  const database = createDatabase(':memory:');
  try {
    const methods = database.getBusinessLists().paymentMethods;
    const cash = methods.find((method) => method.name === 'Cash');
    const bank = methods.find((method) => method.name === 'Bank transfer');
    const today = new Date();
    const paymentDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0'),
    ].join('-');

    database.createStandalonePayment({
      direction: 'received',
      partyName: 'Cash customer',
      amount: 100,
      paymentMethodId: cash.id,
      paymentDate,
    });
    database.createStandalonePayment({
      direction: 'received',
      partyName: 'Bank customer',
      amount: 40,
      paymentMethodId: bank.id,
      paymentDate,
    });
    database.createStandalonePayment({
      direction: 'paid',
      partyName: 'Bank supplier',
      amount: 10,
      paymentMethodId: bank.id,
      paymentDate,
    });

    assert.equal(database.getCashView().selectedAccountId, cash.id);
    assert.equal(database.getCashView().cashBalance, 100);
    assert.equal(database.getCashView(bank.id).cashBalance, 30);
    assert.equal(database.getCashView('all').cashBalance, 130);
    const dashboard = database.getDashboardSummary(bank.id);
    assert.equal(dashboard.netCash, 30);
    assert.equal(dashboard.seasonCash, 30);
  } finally {
    database.close();
  }
});

test('upgrades a version-one database that is missing catalog tables', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-sqlite-test-'));
  const databasePath = path.join(directory, 'erp.sqlite');
  const legacy = new Database(databasePath);
  legacy.exec(fs.readFileSync(path.join(__dirname, 'database', 'schema.sql'), 'utf8'));
  legacy.pragma('foreign_keys = OFF');
  legacy.exec('DROP TABLE paddy_varieties; DROP TABLE purchase_categories;');
  legacy.pragma('user_version = 1');
  legacy.close();

  try {
    const database = createDatabase(databasePath);
    assert.ok(database.getBusinessLists().paddyVarieties.length > 0);
    database.close();
    const migrated = new Database(databasePath);
    assert.equal(migrated.pragma('user_version', { simple: true }), 7);
    const employeeColumns = new Set(migrated.pragma('table_info(employees)').map((column) => column.name));
    assert.ok(employeeColumns.has('duty_start_time'));
    assert.ok(employeeColumns.has('duty_end_time'));
    migrated.close();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('migrates existing paddy-import payments to supplier receipts', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-paddy-migration-test-'));
  const databasePath = path.join(directory, 'erp.sqlite');
  const database = createDatabase(databasePath);
  const lists = database.getBusinessLists();
  const supplier = lists.suppliers[0];
  const cash = lists.paymentMethods.find((method) => method.name === 'Cash');
  const paddy = database.createPaddyEntry({
    supplierId: supplier.id,
    purchaseDate: '2026-01-16',
    variety: 'Migration test paddy',
    quantity: 10,
    unit: 'kg',
    rate: 20,
    amountReceived: 40,
    paymentMethodId: cash.id,
    packages: [{ category: 'Bag', quantity: 1 }],
  });
  database.close();

  try {
    const legacy = new Database(databasePath);
    legacy.prepare("UPDATE payments SET direction = 'out' WHERE paddy_entry_id = ?").run(paddy.id);
    legacy.pragma('user_version = 2');
    legacy.close();

    const migrated = createDatabase(databasePath);
    try {
      assert.equal(migrated.getCashView(cash.id).cashBalance, 40);
      const ledger = migrated.getSupplierLedger(supplier.id);
      assert.equal(ledger.payableBalance, 0);
      assert.equal(ledger.receivableBalance, 160);
    } finally {
      migrated.close();
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects calendar-invalid ISO dates', () => {
  const database = createDatabase(':memory:');
  try {
    assert.throws(() => database.getDayBook('2026-02-31'), /valid date/i);
  } finally {
    database.close();
  }
});
