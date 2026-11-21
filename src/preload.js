const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('erp', Object.freeze({
  getBusinessLists: invoke('erp:lists:get'),
  saveBusinessList: invoke('erp:lists:save'),
  getCompanyProfile: invoke('erp:company:get'),
  updateCompanyProfile: invoke('erp:company:update'),
  listEmployees: invoke('erp:employees:list'),
  addEmployee: invoke('erp:employees:add'),
  createSale: invoke('erp:sales:create'),
  createPurchase: invoke('erp:purchases:create'),
  createPaddyEntry: invoke('erp:paddy:create'),
  createExpense: invoke('erp:expenses:create'),
  createPayment: invoke('erp:payments:create'),
  getCashView: invoke('erp:cash:get'),
  getDayBook: invoke('erp:day-book:get'),
  getDashboardSummary: invoke('erp:dashboard:get'),
}));
