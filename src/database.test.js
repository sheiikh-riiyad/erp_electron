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
      items: [{ type: 'product', itemId: lists.products[0].id, quantity: 1 }],
    });
    const dayBook = database.getDayBook('2026-01-15');
    const sale = dayBook.transactions.find((transaction) => transaction.type === 'Sale');
    assert.equal(sale.amount, lists.products[0].unitPrice);
    assert.equal(sale.moneyIn, 0);
    assert.equal(dayBook.moneyIn, 100);
    assert.equal(database.getCashView().cashBalance, 100);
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
    assert.equal(migrated.pragma('user_version', { simple: true }), 2);
    migrated.close();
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
