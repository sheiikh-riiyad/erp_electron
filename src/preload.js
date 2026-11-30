const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('erp', Object.freeze({
  getBusinessLists: invoke('erp:lists:get'),
  getContacts: invoke('erp:contacts:get'),
  saveContact: invoke('erp:contacts:save'),
  saveBusinessList: invoke('erp:lists:save'),
  getCompanyProfile: invoke('erp:company:get'),
  updateCompanyProfile: invoke('erp:company:update'),
  listEmployees: invoke('erp:employees:list'),
  addEmployee: invoke('erp:employees:add'),
  updateEmployeeDutySchedule: invoke('erp:employees:duty-schedule:update'),
  getEmployeeLedger: invoke('erp:employees:ledger'),
  createEmployeeSalaryPayment: invoke('erp:employees:salary-payment'),
  createSale: invoke('erp:sales:create'),
  createPurchase: invoke('erp:purchases:create'),
  createPaddyEntry: invoke('erp:paddy:create'),
  createExpense: invoke('erp:expenses:create'),
  createPayment: invoke('erp:payments:create'),
  getCashView: invoke('erp:cash:get'),
  getDayBook: invoke('erp:day-book:get'),
  getTransactionRegister: invoke('erp:transactions:register'),
  getSalesOverview: invoke('erp:sales:overview'),
  getSupplierLedger: invoke('erp:suppliers:ledger'),
  getCustomerLedger: invoke('erp:customers:ledger'),
  getDashboardSummary: invoke('erp:dashboard:get'),
}));
