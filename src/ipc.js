const { BrowserWindow } = require('electron');
const { activateLicense, getLicenseStatus } = require('./license');
const CHANNELS = {
  getBusinessLists: 'erp:lists:get',
  getContacts: 'erp:contacts:get',
  saveContact: 'erp:contacts:save',
  saveBusinessList: 'erp:lists:save',
  getCompanyProfile: 'erp:company:get',
  updateCompanyProfile: 'erp:company:update',
  listEmployees: 'erp:employees:list',
  addEmployee: 'erp:employees:add',
  updateEmployeeDutySchedule: 'erp:employees:duty-schedule:update',
  getEmployeeLedger: 'erp:employees:ledger',
  createEmployeeSalaryPayment: 'erp:employees:salary-payment',
  updateTransaction: 'erp:transactions:update',
  deleteTransaction: 'erp:transactions:delete',
  createSale: 'erp:sales:create',
  createPurchase: 'erp:purchases:create',
  createPaddyEntry: 'erp:paddy:create',
  createExpense: 'erp:expenses:create',
  createPayment: 'erp:payments:create',
  getCashView: 'erp:cash:get',
  getDayBook: 'erp:day-book:get',
  getTransactionRegister: 'erp:transactions:register',
  getTransactionDetails: 'erp:transactions:details',
  getSalesOverview: 'erp:sales:overview',
  getSupplierLedger: 'erp:suppliers:ledger',
  getCustomerLedger: 'erp:customers:ledger',
  getDashboardSummary: 'erp:dashboard:get',
  checkForUpdateAfterLogin: 'erp:updates:check-after-login',
  getLicenseStatus: 'erp:license:get-status',
  activateLicense: 'erp:license:activate',
};

const { checkForUpdateAfterLogin } = require('./updater');

function isTrustedSender(event) {
  const frameUrl = event.senderFrame?.url;
  if (!frameUrl) return false;

  try {
    const url = new URL(frameUrl);
    const isDevelopmentFrontend = url.protocol === 'http:' && url.hostname === 'localhost' && url.port === '3000';
    const isBundledFrontend = url.protocol === 'erp:' && url.hostname === 'app';
    return isDevelopmentFrontend || isBundledFrontend;
  } catch {
    return false;
  }
}

function registerIpcHandlers(ipcMain, database) {
  const handlers = {
    [CHANNELS.getBusinessLists]: () => database.getBusinessLists(),
    [CHANNELS.getContacts]: () => database.getContacts(),
    [CHANNELS.saveContact]: (_event, payload) => database.saveContact(payload),
    [CHANNELS.saveBusinessList]: (_event, payload) => database.saveBusinessList(payload),
    [CHANNELS.getCompanyProfile]: () => database.getCompanyProfile(),
    [CHANNELS.updateCompanyProfile]: (_event, payload) => database.updateCompanyProfile(payload),
    [CHANNELS.listEmployees]: () => database.listEmployees(),
    [CHANNELS.addEmployee]: (_event, payload) => database.addEmployee(payload),
    [CHANNELS.updateEmployeeDutySchedule]: (_event, payload) => (
      database.updateEmployeeDutySchedule(payload?.employeeId, payload?.startTime, payload?.endTime)
    ),
    [CHANNELS.getEmployeeLedger]: (_event, employeeId) => database.getEmployeeLedger(employeeId),
    [CHANNELS.createEmployeeSalaryPayment]: (_event, payload) => database.createEmployeeSalaryPayment(payload),
    [CHANNELS.updateTransaction]: (_event, type, id, payload) => database.updateTransaction(type, id, payload),
    [CHANNELS.deleteTransaction]: (_event, type, id) => database.deleteTransaction(type, id),
    [CHANNELS.createSale]: (_event, payload) => database.createSale(payload),
    [CHANNELS.createPurchase]: (_event, payload) => database.createPurchase(payload),
    [CHANNELS.createPaddyEntry]: (_event, payload) => database.createPaddyEntry(payload),
    [CHANNELS.createExpense]: (_event, payload) => database.createExpense(payload),
    [CHANNELS.createPayment]: (_event, payload) => database.createStandalonePayment(payload),
    [CHANNELS.getCashView]: (_event, accountFilter) => database.getCashView(accountFilter),
    [CHANNELS.getDayBook]: (_event, date) => database.getDayBook(date),
    [CHANNELS.getTransactionRegister]: (_event, registerType, supplierId, startDate, endDate, productId, serviceId, category) => (
      database.getTransactionRegister(registerType, supplierId, startDate, endDate, productId, serviceId, category)
    ),
    [CHANNELS.getTransactionDetails]: (_event, type, id) => database.getTransactionDetails(type, id),
    [CHANNELS.getSalesOverview]: (_event, month) => database.getSalesOverview(month),
    [CHANNELS.getSupplierLedger]: (_event, supplierId) => database.getSupplierLedger(supplierId),
    [CHANNELS.getCustomerLedger]: (_event, customerId) => database.getCustomerLedger(customerId),
    [CHANNELS.getDashboardSummary]: (_event, accountFilter) => database.getDashboardSummary(accountFilter),
    [CHANNELS.checkForUpdateAfterLogin]: (event) => (
      checkForUpdateAfterLogin(BrowserWindow.fromWebContents(event.sender))
    ),
    [CHANNELS.getLicenseStatus]: () => getLicenseStatus(database),
    [CHANNELS.activateLicense]: (_event, licenseCode) => activateLicense(database, licenseCode),
  };

  const licenseSetupChannels = new Set([CHANNELS.getLicenseStatus, CHANNELS.activateLicense]);

  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, ...args) => {
      if (!isTrustedSender(event)) {
        throw new Error('Database access was denied for this page.');
      }
      if (!licenseSetupChannels.has(channel) && typeof database.getLicenseState === 'function'
        && !getLicenseStatus(database).active) {
        throw new Error('Activate a valid license to use the workspace.');
      }
      return handler(event, ...args);
    });
  }

  return () => {
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
  };
}

module.exports = { CHANNELS, isTrustedSender, registerIpcHandlers };
