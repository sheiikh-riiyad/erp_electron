const CHANNELS = {
  getBusinessLists: 'erp:lists:get',
  saveBusinessList: 'erp:lists:save',
  getCompanyProfile: 'erp:company:get',
  updateCompanyProfile: 'erp:company:update',
  listEmployees: 'erp:employees:list',
  addEmployee: 'erp:employees:add',
  createSale: 'erp:sales:create',
  createPurchase: 'erp:purchases:create',
  createPaddyEntry: 'erp:paddy:create',
  createExpense: 'erp:expenses:create',
  createPayment: 'erp:payments:create',
  getCashView: 'erp:cash:get',
  getDayBook: 'erp:day-book:get',
  getDashboardSummary: 'erp:dashboard:get',
};

function isTrustedSender(event) {
  const frameUrl = event.senderFrame?.url;
  if (!frameUrl) return false;

  try {
    const url = new URL(frameUrl);
    return url.protocol === 'http:' && url.hostname === 'localhost' && url.port === '3000';
  } catch {
    return false;
  }
}

function registerIpcHandlers(ipcMain, database) {
  const handlers = {
    [CHANNELS.getBusinessLists]: () => database.getBusinessLists(),
    [CHANNELS.saveBusinessList]: (_event, payload) => database.saveBusinessList(payload),
    [CHANNELS.getCompanyProfile]: () => database.getCompanyProfile(),
    [CHANNELS.updateCompanyProfile]: (_event, payload) => database.updateCompanyProfile(payload),
    [CHANNELS.listEmployees]: () => database.listEmployees(),
    [CHANNELS.addEmployee]: (_event, payload) => database.addEmployee(payload),
    [CHANNELS.createSale]: (_event, payload) => database.createSale(payload),
    [CHANNELS.createPurchase]: (_event, payload) => database.createPurchase(payload),
    [CHANNELS.createPaddyEntry]: (_event, payload) => database.createPaddyEntry(payload),
    [CHANNELS.createExpense]: (_event, payload) => database.createExpense(payload),
    [CHANNELS.createPayment]: (_event, payload) => database.createStandalonePayment(payload),
    [CHANNELS.getCashView]: () => database.getCashView(),
    [CHANNELS.getDayBook]: (_event, date) => database.getDayBook(date),
    [CHANNELS.getDashboardSummary]: () => database.getDashboardSummary(),
  };

  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, ...args) => {
      if (!isTrustedSender(event)) {
        throw new Error('Database access was denied for this page.');
      }
      return handler(event, ...args);
    });
  }

  return () => {
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
  };
}

module.exports = { CHANNELS, isTrustedSender, registerIpcHandlers };
